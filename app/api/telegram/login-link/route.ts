import { and, desc, eq, gt } from "drizzle-orm"
import { cookies } from "next/headers"
import { db } from "@/lib/db"
import { phoneVerification } from "@/lib/db/schema"
import { normalizePhone } from "@/lib/telegram"
import { capturePendingReferral, REFERRAL_COOKIE_NAME } from "@/lib/referrals"

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { phone?: unknown } | null
  if (!body || typeof body.phone !== "string") {
    return Response.json({ error: "phone_required" }, { status: 400 })
  }

  const phone = normalizePhone(body.phone)
  const [pending] = await db
    .select({ id: phoneVerification.id, loginToken: phoneVerification.loginToken })
    .from(phoneVerification)
    .where(
      and(
        eq(phoneVerification.phone, phone),
        eq(phoneVerification.verified, false),
        gt(phoneVerification.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(phoneVerification.id))
    .limit(1)

  if (!pending?.loginToken) {
    return Response.json({ error: "pending_login_not_found" }, { status: 404 })
  }

  const referralCode = (await cookies()).get(REFERRAL_COOKIE_NAME)?.value
  if (referralCode) {
    await capturePendingReferral({ code: referralCode, verificationId: pending.id })
  }

  return Response.json({ startToken: pending.loginToken })
}
