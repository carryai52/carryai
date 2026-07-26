import { NextRequest, NextResponse } from "next/server"
import { requireAdminUser } from "@/lib/admin-auth"
import { SocialAgentError } from "@/lib/social/errors"
import { connectThreadsAccount } from "@/lib/social/threads-account"

const STATE_COOKIE = "aicarry_threads_oauth_state"

type ThreadsConnectStatus = "connected" | "connect_failed"

function adminRedirect(request: NextRequest, status: ThreadsConnectStatus, errorCode?: string) {
  const url = new URL("/admin/social-agent", request.url)
  url.searchParams.set("threads", status)
  if (errorCode) url.searchParams.set("threads_error", errorCode)
  return NextResponse.redirect(url)
}

function clearState(response: NextResponse) {
  response.cookies.set(STATE_COOKIE, "", { maxAge: 0, path: "/api/social/threads/oauth" })
  return response
}

function safeErrorCode(error: unknown) {
  if (error instanceof SocialAgentError) return error.code
  if (error instanceof Error && (error.message === "unauthorized" || error.message === "forbidden")) return error.message
  return "threads_connect_failed"
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")
  const state = request.nextUrl.searchParams.get("state")
  const expectedState = request.cookies.get(STATE_COOKIE)?.value

  if (!code || !state || !expectedState || state !== expectedState) {
    return clearState(adminRedirect(request, "connect_failed", "threads_state_mismatch"))
  }

  try {
    const admin = await requireAdminUser()
    await connectThreadsAccount({ code, connectedByUserId: admin.id })
    return clearState(adminRedirect(request, "connected"))
  } catch (error) {
    const errorCode = safeErrorCode(error)
    console.error("[threads-oauth-callback]", errorCode)
    return clearState(adminRedirect(request, "connect_failed", errorCode))
  }
}
