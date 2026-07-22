import { and, desc, eq, gt, isNotNull } from "drizzle-orm"
import { headers } from "next/headers"
import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { phoneVerification, user } from "@/lib/db/schema"
import { normalizePhone } from "@/lib/telegram"
import { telegramProfileName } from "@/lib/telegram-profile"
import { shouldSyncTelegramName } from "@/lib/profile-settings"
import { completeReferralSignupInTransaction, REFERRAL_COOKIE_NAME } from "@/lib/referrals"

/** Promote a Telegram chat binding only after Better Auth verified the OTP. */
export async function POST() {
  const session = await auth.api.getSession({ headers: await headers() })
  const phone = session?.user.phoneNumber
  if (!session?.user || !phone) {
    return Response.json({ error: "unauthorized" }, { status: 401 })
  }

  const normalized = normalizePhone(phone)
  const [verification] = await db
    .select({
      id: phoneVerification.id,
      telegramChatId: phoneVerification.telegramChatId,
      telegramUsername: phoneVerification.telegramUsername,
      telegramFirstName: phoneVerification.telegramFirstName,
      telegramLastName: phoneVerification.telegramLastName,
    })
    .from(phoneVerification)
    .where(
      and(
        eq(phoneVerification.phone, normalized),
        gt(phoneVerification.expiresAt, new Date()),
        isNotNull(phoneVerification.telegramChatId),
      ),
    )
    .orderBy(desc(phoneVerification.id))
    .limit(1)

  if (!verification?.telegramChatId) {
    return Response.json({ promoted: false })
  }

  const telegramProfile = {
    telegramUsername: verification.telegramUsername,
    telegramFirstName: verification.telegramFirstName,
    telegramLastName: verification.telegramLastName,
  }
  const profileName = telegramProfileName(telegramProfile)

  await db.transaction(async (tx) => {
    const [currentProfile] = await tx
      .select({ profileCustomizedAt: user.profileCustomizedAt })
      .from(user)
      .where(eq(user.id, session.user.id))
      .limit(1)
    await tx
      .update(phoneVerification)
      .set({ verified: true })
      .where(eq(phoneVerification.id, verification.id))
    await completeReferralSignupInTransaction(tx, session.user.id, verification.id)
    await tx
      .update(user)
      .set({
        telegramChatId: verification.telegramChatId,
        ...telegramProfile,
        ...(profileName && shouldSyncTelegramName(currentProfile?.profileCustomizedAt) ? { name: profileName } : {}),
      })
      .where(eq(user.id, session.user.id))
  })

  const response = NextResponse.json({ promoted: true })
  response.cookies.delete(REFERRAL_COOKIE_NAME)
  return response
}
