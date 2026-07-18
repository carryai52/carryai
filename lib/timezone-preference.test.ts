import { describe, expect, it } from "vitest"
import { readTimeZonePreference, resolvePreferredTimeZone, saveTimeZonePreference } from "./preferences"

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
})
