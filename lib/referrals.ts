import { randomBytes, randomUUID } from "node:crypto"
import { and, count, eq, gt, inArray, isNull, sql } from "drizzle-orm"
import { db } from "./db"
import { phoneVerification, referral, tokenLedger, user } from "./db/schema"
import { BILLING_PRODUCTS, type PaidProductId } from "./billing/products"

export const REFERRAL_COOKIE_NAME = "aicarry_ref"
export const REFERRAL_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
export const REFERRAL_SIGNUP_TOKEN_GRANT = 10

const REFERRAL_CODE_PATTERN = /^[A-Za-z0-9_-]{20,64}$/
const SIGNUP_INVITER_REASON = "referral:signup:inviter"
const SIGNUP_INVITEE_REASON = "referral:signup:invitee"
const PLAN_INVITER_REASON = "referral:plan:inviter"

export type ReferralTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

export interface ReferralSummary {
  code: string
  registeredCount: number
  paidCount: number
  tokensEarned: number
}

export function selectFirstTouchReferral(existingCode: string | null, incomingCode: string): string | null {
  if (existingCode && REFERRAL_CODE_PATTERN.test(existingCode)) return existingCode
  return REFERRAL_CODE_PATTERN.test(incomingCode) ? incomingCode : null
}

export function referralPlanRewardForProduct(productId: PaidProductId, alreadyRewarded: boolean): number | null {
  if (alreadyRewarded) return null
  const product = BILLING_PRODUCTS[productId]
  return product.kind === "plan" ? product.tokenGrant : null
}

export function signupReferralRewards(referralId: string, inviterUserId: string, inviteeUserId: string) {
  return [
    {
      delta: REFERRAL_SIGNUP_TOKEN_GRANT,
      externalReference: "referral:signup:inviter:" + referralId,
      reason: SIGNUP_INVITER_REASON,
      userId: inviterUserId,
    },
    {
      delta: REFERRAL_SIGNUP_TOKEN_GRANT,
      externalReference: "referral:signup:invitee:" + referralId,
      reason: SIGNUP_INVITEE_REASON,
      userId: inviteeUserId,
    },
  ] as const
}

export async function ensureReferralCode(userId: string): Promise<string> {
  const [existing] = await db
    .select({ referralCode: user.referralCode })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
  if (!existing) throw new Error("referral_user_missing")
  if (existing.referralCode) return existing.referralCode

  const referralCode = randomBytes(16).toString("base64url")
  const [claimed] = await db
    .update(user)
    .set({ referralCode, updatedAt: new Date() })
    .where(and(eq(user.id, userId), isNull(user.referralCode)))
    .returning({ referralCode: user.referralCode })
  if (claimed?.referralCode) return claimed.referralCode

  const [concurrent] = await db
    .select({ referralCode: user.referralCode })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
  if (!concurrent?.referralCode) throw new Error("referral_code_creation_failed")
  return concurrent.referralCode
}

export async function hasActiveReferralCode(code: string): Promise<boolean> {
  if (!REFERRAL_CODE_PATTERN.test(code)) return false
  const [owner] = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.referralCode, code), eq(user.phoneNumberVerified, true)))
    .limit(1)
  return Boolean(owner)
}

export async function capturePendingReferral(input: {
  code: string
  verificationId: number
  now?: Date
}): Promise<boolean> {
  if (!REFERRAL_CODE_PATTERN.test(input.code)) return false

  const [owner] = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.referralCode, input.code), eq(user.phoneNumberVerified, true)))
    .limit(1)
  if (!owner) return false

  const [captured] = await db
    .update(phoneVerification)
    .set({ referrerUserId: owner.id })
    .where(
      and(
        eq(phoneVerification.id, input.verificationId),
        eq(phoneVerification.verified, false),
        isNull(phoneVerification.referrerUserId),
        gt(phoneVerification.expiresAt, input.now ?? new Date()),
      ),
    )
    .returning({ id: phoneVerification.id })

  return Boolean(captured)
}

async function grantLedgerTokens(
  tx: ReferralTransaction,
  input: {
    billingOrderId: string | null
    delta: number
    externalReference: string
    now: Date
    reason: string
    userId: string
  },
): Promise<void> {
  const ledgerId = randomUUID()
  const [claimed] = await tx
    .insert(tokenLedger)
    .values({
      id: ledgerId,
      userId: input.userId,
      billingOrderId: input.billingOrderId,
      delta: input.delta,
      balanceAfter: 0,
      reason: input.reason,
      externalReference: input.externalReference,
      createdAt: input.now,
    })
    .onConflictDoNothing({ target: tokenLedger.externalReference })
    .returning({ id: tokenLedger.id })

  if (!claimed) throw new Error("referral_reward_conflict")

  const [updated] = await tx
    .update(user)
    .set({
      tokens: sql`${user.tokens} + ${input.delta}`,
      updatedAt: input.now,
    })
    .where(eq(user.id, input.userId))
    .returning({ tokens: user.tokens })
  if (!updated) throw new Error("referral_reward_user_missing")

  await tx.update(tokenLedger).set({ balanceAfter: updated.tokens }).where(eq(tokenLedger.id, ledgerId))
}

export async function completeReferralSignup(
  inviteeUserId: string,
  verificationId: number,
  now = new Date(),
): Promise<{ rewarded: boolean }> {
  return db.transaction((tx) => completeReferralSignupInTransaction(tx, inviteeUserId, verificationId, now))
}

export async function completeReferralSignupInTransaction(
  tx: ReferralTransaction,
  inviteeUserId: string,
  verificationId: number,
  now = new Date(),
): Promise<{ rewarded: boolean }> {
    const [verification] = await tx
      .select({
        phone: phoneVerification.phone,
        referrerUserId: phoneVerification.referrerUserId,
      })
      .from(phoneVerification)
      .where(eq(phoneVerification.id, verificationId))
      .limit(1)

    const idsToLock = Array.from(new Set([inviteeUserId, verification?.referrerUserId].filter((id): id is string => Boolean(id)))).sort()
    const lockedUsers = idsToLock.length
      ? await tx
          .select({
            id: user.id,
            phoneNumber: user.phoneNumber,
            phoneNumberVerified: user.phoneNumberVerified,
            referralSignupProcessedAt: user.referralSignupProcessedAt,
          })
          .from(user)
          .where(inArray(user.id, idsToLock))
          .orderBy(user.id)
          .for("update")
      : []

    const invitee = lockedUsers.find((candidate) => candidate.id === inviteeUserId)
    if (!invitee) throw new Error("referral_invitee_missing")
    if (invitee.referralSignupProcessedAt) return { rewarded: false }

    const finishWithoutReward = async () => {
      await tx
        .update(user)
        .set({ referralSignupProcessedAt: now, updatedAt: now })
        .where(and(eq(user.id, inviteeUserId), isNull(user.referralSignupProcessedAt)))
      return { rewarded: false }
    }

    const normalizedInviteePhone = invitee.phoneNumber?.replace(/[^0-9]/g, "") ?? null
    const inviter = verification?.referrerUserId
      ? lockedUsers.find((candidate) => candidate.id === verification.referrerUserId)
      : null
    if (
      !verification ||
      !invitee.phoneNumberVerified ||
      !normalizedInviteePhone ||
      verification.phone !== normalizedInviteePhone ||
      !inviter ||
      inviter.id === inviteeUserId
    ) {
      return finishWithoutReward()
    }

    const referralId = randomUUID()
    const [created] = await tx
      .insert(referral)
      .values({
        id: referralId,
        inviterUserId: inviter.id,
        inviteeUserId,
        sourceVerificationId: verificationId,
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: referral.id })
    if (!created) return finishWithoutReward()

    for (const reward of signupReferralRewards(referralId, inviter.id, inviteeUserId)) {
      await grantLedgerTokens(tx, {
        billingOrderId: null,
        ...reward,
        now,
      })
    }
    await tx
      .update(user)
      .set({ referralSignupProcessedAt: now, updatedAt: now })
      .where(and(eq(user.id, inviteeUserId), isNull(user.referralSignupProcessedAt)))

    return { rewarded: true }
}

export async function rewardFirstPlanReferralPurchase(
  tx: ReferralTransaction,
  input: {
    billingOrderId: string
    buyerUserId: string
    now: Date
    productId: PaidProductId
  },
): Promise<{ rewardedTokens: number }> {
  const productReward = referralPlanRewardForProduct(input.productId, false)
  if (productReward === null) return { rewardedTokens: 0 }

  const [referralRow] = await tx
    .select({
      firstPlanBillingOrderId: referral.firstPlanBillingOrderId,
      id: referral.id,
      inviterUserId: referral.inviterUserId,
    })
    .from(referral)
    .where(eq(referral.inviteeUserId, input.buyerUserId))
    .for("update")
    .limit(1)

  const reward = referralPlanRewardForProduct(input.productId, Boolean(referralRow?.firstPlanBillingOrderId))
  if (!referralRow || reward === null || referralRow.inviterUserId === input.buyerUserId) {
    return { rewardedTokens: 0 }
  }

  const [inviter] = await tx
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, referralRow.inviterUserId))
    .for("update")
    .limit(1)
  if (!inviter) throw new Error("referral_inviter_missing")

  const [claimedReferral] = await tx
    .update(referral)
    .set({
      firstPlanBillingOrderId: input.billingOrderId,
      planRewardTokens: reward,
      planRewardedAt: input.now,
    })
    .where(and(eq(referral.id, referralRow.id), isNull(referral.firstPlanBillingOrderId)))
    .returning({ id: referral.id })
  if (!claimedReferral) return { rewardedTokens: 0 }

  await grantLedgerTokens(tx, {
    billingOrderId: input.billingOrderId,
    delta: reward,
    externalReference: `referral:first-plan:inviter:${referralRow.id}`,
    now: input.now,
    reason: PLAN_INVITER_REASON,
    userId: inviter.id,
  })

  return { rewardedTokens: reward }
}

export async function getReferralSummary(userId: string): Promise<ReferralSummary> {
  const code = await ensureReferralCode(userId)
  const [[counts], [earned]] = await Promise.all([
    db
      .select({
        paidCount: sql<number>`count(${referral.firstPlanBillingOrderId})::int`,
        registeredCount: count(referral.id),
      })
      .from(referral)
      .where(eq(referral.inviterUserId, userId)),
    db
      .select({
        tokensEarned: sql<number>`coalesce(sum(${tokenLedger.delta}), 0)::int`,
      })
      .from(tokenLedger)
      .where(and(eq(tokenLedger.userId, userId), inArray(tokenLedger.reason, [SIGNUP_INVITER_REASON, PLAN_INVITER_REASON]))),
  ])

  return {
    code,
    registeredCount: Number(counts?.registeredCount ?? 0),
    paidCount: Number(counts?.paidCount ?? 0),
    tokensEarned: Number(earned?.tokensEarned ?? 0),
  }
}
