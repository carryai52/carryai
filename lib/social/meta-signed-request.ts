import "server-only"

import { createHmac, timingSafeEqual } from "crypto"
import { z } from "zod"

const payloadSchema = z.object({ user_id: z.string().optional().nullable() }).passthrough()

function base64UrlDecode(input: string) {
  const normalized = input.replace(/-/gu, "+").replace(/_/gu, "/")
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4)
  return Buffer.from(padded, "base64")
}

export function parseMetaSignedRequest(signedRequest: string | null | undefined) {
  if (!signedRequest) return null
  const [encodedSignature, encodedPayload] = signedRequest.split(".")
  const appSecret = process.env.THREADS_APP_SECRET?.trim()
  if (!encodedSignature || !encodedPayload || !appSecret) return null

  let signature: Buffer
  let payload: Buffer
  try {
    signature = base64UrlDecode(encodedSignature)
    payload = base64UrlDecode(encodedPayload)
  } catch {
    return null
  }

  const expected = createHmac("sha256", appSecret).update(encodedPayload).digest()
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null

  try {
    const parsed = payloadSchema.safeParse(JSON.parse(payload.toString("utf8")))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
