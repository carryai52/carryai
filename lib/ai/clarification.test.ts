import { describe, expect, it } from "vitest"
import { resolveClarificationAction } from "./clarification"

describe("clarification actions", () => {
  it("sends concrete answers", () => {
    expect(resolveClarificationAction({ kind: "send", label: "Dota 2", value: "Dota 2" })).toEqual({
      kind: "send",
      text: "Dota 2",
    })
  })

  it("sends the localized label instead of an English internal value", () => {
    expect(resolveClarificationAction({ kind: "send", label: "Футбол", value: "football" })).toEqual({
      kind: "send",
      text: "Футбол",
    })
  })

  it("opens the composer for manual actions instead of sending their label", () => {
    expect(
      resolveClarificationAction({
        label: "Указать команды",
        kind: "input",
        placeholder: "Напишите: NAVI vs Team Spirit",
      }),
    ).toEqual({ kind: "input", placeholder: "Напишите: NAVI vs Team Spirit" })
  })
})
