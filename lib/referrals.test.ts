import { describe, expect, it } from "vitest"
import {
  REFERRAL_SIGNUP_TOKEN_GRANT,
  referralPlanRewardForProduct,
  selectFirstTouchReferral,
  signupReferralRewards,
} from "./referrals"

describe("referral policy", () => {
  it("keeps the first valid referral code and ignores malformed replacements", () => {
    const first = "A".repeat(22)
    const second = "B".repeat(22)

    expect(selectFirstTouchReferral(null, first)).toBe(first)
    expect(selectFirstTouchReferral(first, second)).toBe(first)
    expect(selectFirstTouchReferral(null, "short")).toBeNull()
  })

  it("builds auditable +10/+10 signup grants and mirrors only the first paid plan grant", () => {
    expect(REFERRAL_SIGNUP_TOKEN_GRANT).toBe(10)
    expect(signupReferralRewards("ref-1", "inviter-1", "invitee-1")).toEqual([
      {
        delta: 10,
        externalReference: "referral:signup:inviter:ref-1",
        reason: "referral:signup:inviter",
        userId: "inviter-1",
      },
      {
        delta: 10,
        externalReference: "referral:signup:invitee:ref-1",
        reason: "referral:signup:invitee",
        userId: "invitee-1",
      },
    ])

    expect(referralPlanRewardForProduct("plan-pro", false)).toBe(50)
    expect(referralPlanRewardForProduct("plan-high", false)).toBe(150)
    expect(referralPlanRewardForProduct("tokens-10", false)).toBeNull()
    expect(referralPlanRewardForProduct("tokens-50", false)).toBeNull()
    expect(referralPlanRewardForProduct("tokens-100", false)).toBeNull()
    expect(referralPlanRewardForProduct("plan-high", true)).toBeNull()
  })
})
