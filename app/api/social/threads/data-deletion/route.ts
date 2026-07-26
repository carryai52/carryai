import { randomUUID } from "crypto"
import { NextResponse } from "next/server"
import { disconnectThreadsAccountByProviderUserId } from "@/lib/social/threads-account"
import { parseMetaSignedRequest } from "@/lib/social/meta-signed-request"

export async function GET() {
  return NextResponse.json({ ok: true })
}

export async function POST(request: Request) {
  const formData = await request.formData().catch(() => null)
  const payload = parseMetaSignedRequest(formData?.get("signed_request")?.toString())
  if (payload?.user_id) {
    await disconnectThreadsAccountByProviderUserId(payload.user_id)
  }

  return NextResponse.json({
    url: "https://aicarry.online/support",
    confirmation_code: payload?.user_id ? `threads-delete-${payload.user_id}` : `threads-delete-${randomUUID()}`,
  })
}
