import { describe, expect, it } from "vitest"
import { buildTelegramLoginUrl, isTelegramWebhookAuthorized, parseTelegramLoginToken } from "./telegram-login"

describe("Telegram login links", () => {
  const token = "abcDEF0123456789_-token"

  it("round-trips a per-login token through the deep link", () => {
    const url = buildTelegramLoginUrl("@carryaibot", token)
    expect(url).toBe(`https://t.me/carryaibot?start=login_${token}`)
    expect(parseTelegramLoginToken(`/start login_${token}`)).toBe(token)
  })

  it("rejects malformed and generic payloads", () => {
    expect(parseTelegramLoginToken("/start login")).toBeNull()
    expect(parseTelegramLoginToken("/start login_short")).toBeNull()
  })

  it("rejects a webhook with the wrong configured secret", () => {
    expect(isTelegramWebhookAuthorized(undefined, null)).toBe(false)
    expect(isTelegramWebhookAuthorized("expected", "wrong")).toBe(false)
    expect(isTelegramWebhookAuthorized("expected", "expected")).toBe(true)
  })
})
