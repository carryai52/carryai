import { describe, expect, it } from "vitest"
import {
  parseProfileUpdate,
  shouldSyncTelegramName,
} from "./profile-settings"
import { CURRENT_LEGAL_VERSION, hasCurrentLegalConsent, parseLegalConsent } from "./legal-consent"

function jpegDataUrl(bytes: number[] = [
  0xff, 0xd8,
  0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x01, 0x00, 0x01, 0x03,
  0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
  0xff, 0xd9,
]) {
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`
}

describe("legal consent", () => {
  it("accepts only the current, persisted legal version", () => {
    expect(hasCurrentLegalConsent(new Date(), CURRENT_LEGAL_VERSION)).toBe(true)
    expect(hasCurrentLegalConsent(new Date(), "older-version")).toBe(false)
    expect(hasCurrentLegalConsent(null, CURRENT_LEGAL_VERSION)).toBe(false)
  })

  it("requires an explicit acceptance of the current version", () => {
    expect(parseLegalConsent({ accepted: true, version: CURRENT_LEGAL_VERSION })).toEqual({
      accepted: true,
      version: CURRENT_LEGAL_VERSION,
    })
    expect(() => parseLegalConsent({ accepted: false, version: CURRENT_LEGAL_VERSION })).toThrow("invalid_legal_consent")
    expect(() => parseLegalConsent({ accepted: true, version: "stale" })).toThrow("invalid_legal_consent")
    expect(() => parseLegalConsent({ accepted: true, version: CURRENT_LEGAL_VERSION, userId: "other" })).toThrow("invalid_legal_consent")
  })
})

describe("profile update validation", () => {
  it("normalizes a safe display nickname", () => {
    expect(parseProfileUpdate({ displayName: "  Carry   Fan  " })).toEqual({ displayName: "Carry Fan" })
  })

  it("rejects invalid or empty updates", () => {
    expect(() => parseProfileUpdate({ displayName: "x" })).toThrow("invalid_display_name")
    expect(() => parseProfileUpdate({ displayName: "name\nspoof" })).toThrow("invalid_display_name")
    expect(() => parseProfileUpdate({})).toThrow("empty_update")
  })

  it("accepts a small raster avatar and supports removal", () => {
    expect(parseProfileUpdate({ image: jpegDataUrl() })).toEqual({ image: jpegDataUrl() })
    expect(parseProfileUpdate({ image: null })).toEqual({ image: null })
  })

  it("rejects active or oversized avatar payloads", () => {
    expect(() => parseProfileUpdate({ image: "data:image/svg+xml;base64,PHN2Zz4=" })).toThrow("invalid_image")
    const oversized = jpegDataUrl([0xff, 0xd8, 0xff, ...new Array(256 * 1024 + 1).fill(0), 0xff, 0xd9])
    expect(() => parseProfileUpdate({ image: oversized })).toThrow("image_too_large")
  })
})

describe("Telegram profile synchronization", () => {
  it("never overwrites a nickname explicitly chosen by the user", () => {
    expect(shouldSyncTelegramName(null)).toBe(true)
    expect(shouldSyncTelegramName(new Date())).toBe(false)
  })
})
