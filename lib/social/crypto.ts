import "server-only"

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto"
import { SocialAgentError } from "./errors"

const VERSION = "v1"

function encryptionKey() {
  const secret = process.env.THREADS_TOKEN_ENCRYPTION_KEY || process.env.BETTER_AUTH_SECRET
  if (!secret || secret.length < 16) throw new SocialAgentError("threads_invalid_configuration")
  return createHash("sha256").update(secret).digest()
}

export function encryptSocialToken(token: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(":")
}

export function decryptSocialToken(payload: string) {
  const [version, iv, tag, ciphertext] = payload.split(":")
  if (version !== VERSION || !iv || !tag || !ciphertext) throw new SocialAgentError("threads_invalid_configuration")
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"))
  decipher.setAuthTag(Buffer.from(tag, "base64url"))
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8")
}
