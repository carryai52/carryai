import { NextRequest, NextResponse } from "next/server"
import { requireAdminUser } from "@/lib/admin-auth"
import { connectThreadsAccount } from "@/lib/social/threads-account"

const STATE_COOKIE = "aicarry_threads_oauth_state"

function adminRedirect(request: NextRequest, status: string) {
  const url = new URL("/admin/social-agent", request.url)
  url.searchParams.set("threads", status)
  return NextResponse.redirect(url)
}

function clearState(response: NextResponse) {
  response.cookies.set(STATE_COOKIE, "", { maxAge: 0, path: "/api/social/threads/oauth" })
  return response
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")
  const state = request.nextUrl.searchParams.get("state")
  const expectedState = request.cookies.get(STATE_COOKIE)?.value

  if (!code || !state || !expectedState || state !== expectedState) {
    return clearState(adminRedirect(request, "connect_failed"))
  }

  try {
    const admin = await requireAdminUser()
    await connectThreadsAccount({ code, connectedByUserId: admin.id })
    return clearState(adminRedirect(request, "connected"))
  } catch {
    return clearState(adminRedirect(request, "connect_failed"))
  }
}
