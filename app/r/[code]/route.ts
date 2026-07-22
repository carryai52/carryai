import { auth } from "@/lib/auth"
import {
  hasActiveReferralCode,
  REFERRAL_COOKIE_MAX_AGE_SECONDS,
  REFERRAL_COOKIE_NAME,
  selectFirstTouchReferral,
} from "@/lib/referrals"
import { NextRequest, NextResponse } from "next/server"

export const dynamic = "force-dynamic"

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (session?.user) return NextResponse.redirect(new URL("/", request.url))

  const { code } = await context.params
  const currentCode = request.cookies.get(REFERRAL_COOKIE_NAME)?.value ?? null
  const selectedCode = selectFirstTouchReferral(currentCode, code)
  const response = NextResponse.redirect(new URL("/sign-in?mode=signup", request.url))
  response.headers.set("Cache-Control", "no-store")

  if (selectedCode === code && (await hasActiveReferralCode(code))) {
    response.cookies.set({
      name: REFERRAL_COOKIE_NAME,
      value: code,
      httpOnly: true,
      maxAge: REFERRAL_COOKIE_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    })
  }

  return response
}
