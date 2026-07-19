import { describe, expect, it } from "vitest"
import { formatTimeZoneOffset, readTimeZonePreference, resolvePreferredTimeZone, saveTimeZonePreference } from "./preferences"

describe("timezone preference", () => {
  it("uses the browser timezone in auto mode and keeps a valid explicit timezone", () => {
    expect(resolvePreferredTimeZone("auto", "Asia/Qyzylorda")).toBe("Asia/Qyzylorda")
    expect(resolvePreferredTimeZone("Europe/Moscow", "Asia/Qyzylorda")).toBe("Europe/Moscow")
    expect(resolvePreferredTimeZone("not/a-zone", "Asia/Qyzylorda")).toBe("Asia/Qyzylorda")
  })

  it("persists and restores a valid selection through the storage seam", () => {
    let saved = ""
    saveTimeZonePreference("UTC", { setItem: (_key, value) => { saved = value } })
    expect(saved).toBe("UTC")
    expect(readTimeZonePreference({ getItem: () => saved })).toBe("UTC")
    expect(readTimeZonePreference({ getItem: () => "invalid/timezone" })).toBe("auto")
  })

  it("formats current UTC offsets and accounts for daylight saving time", () => {
    const cases = [
      ["Asia/Qyzylorda", "2026-01-20T12:00:00Z", "UTC+05:00"],
      ["Asia/Qyzylorda", "2026-07-20T12:00:00Z", "UTC+05:00"],
      ["America/New_York", "2026-01-20T12:00:00Z", "UTC-05:00"],
      ["America/New_York", "2026-07-20T12:00:00Z", "UTC-04:00"],
    ] as const

    for (const [timeZone, at, expected] of cases) {
      expect(formatTimeZoneOffset(timeZone, new Date(at))).toBe(expected)
    }
  })
})
