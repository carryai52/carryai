import { describe, expect, it } from "vitest"
import { parseCurrentMatchQuery } from "./sports-query-parser"

describe("parseCurrentMatchQuery", () => {
  it("keeps the current message teams and recognizes Russian esports shorthand", () => {
    expect(parseCurrentMatchQuery("кто выиграет BIG или AURORA?")).toMatchObject({
      teams: ["BIG", "AURORA"],
      sport: "unknown",
    })
    expect(parseCurrentMatchQuery("матч по кс BIG и Aurora")).toMatchObject({
      teams: ["BIG", "Aurora"],
      sport: "cs2",
    })
    expect(parseCurrentMatchQuery("кто выиграет сегодня и почему?")).toBeNull()
    expect(parseCurrentMatchQuery("Кто выиграет «NFL Preseason»: Patriots — Colts 14 авг. 2026")).toMatchObject({
      teams: ["Patriots", "Colts"],
      sport: "american_football",
      tournamentHint: "NFL Preseason",
      dateHint: "14 авг. 2026",
    })
    expect(parseCurrentMatchQuery("BIG/Aurora")).toMatchObject({ teams: ["BIG", "Aurora"] })
  })
})
