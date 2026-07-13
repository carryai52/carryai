import { describe, expect, it } from "vitest"
import { createRequestContext, formatEventTime } from "./request-context"

describe("AI request context", () => {
  it("uses the browser language and IANA timezone", () => {
    const context = createRequestContext(
      { locale: "ru", timeZone: "Asia/Qyzylorda" },
      new Date("2026-07-13T22:30:00Z"),
    )

    expect(context).toMatchObject({
      locale: "ru",
      timeZone: "Asia/Qyzylorda",
      localDate: "2026-07-14",
      localTime: "03:30",
    })
  })

  it("converts provider UTC timestamps to the user's local time", () => {
    expect(
      formatEventTime("2026-07-13T17:00:00Z", {
        locale: "ru",
        timeZone: "Asia/Qyzylorda",
      }),
    ).toMatchObject({ localDate: "2026-07-13", localTime: "22:00", timeZone: "Asia/Qyzylorda" })
  })

  it("falls back safely for an invalid timezone", () => {
    expect(createRequestContext({ locale: "en", timeZone: "not/a-zone" }).timeZone).toBe("UTC")
  })
})
