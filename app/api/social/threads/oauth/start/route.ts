import { randomBytes } from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { requireAdminUser } from "@/lib/admin-auth"
import { buildThreadsAuthorizationUrl } from "@/lib/social/threads-client"

const STATE_COOKIE = "aicarry_threads_oauth_state"

function adminRedirect(request: NextRequest, status: string) {
  const url = new URL("/admin/social-agent", request.url)
  url.searchParams.set("threads", status)
  return NextResponse.redirect(url)
}

export async function GET(request: NextRequest) {
  try {
    await requireAdminUser()
    const state = randomBytes(24).toString("base64url")
    const response = NextResponse.redirect(buildThreadsAuthorizationUrl(state))
    response.cookies.set(STATE_COOKIE, state, {
      httpOnly: true,
      maxAge: 10 * 60,
      path: "/api/social/threads/oauth",
      sameSite: "lax",
      secure: process.env.NODE_ENV !== "development",
    })
    return response
  } catch {
    return adminRedirect(request, "connect_failed")
  }
}
