import { describe, expect, it } from "vitest"
import { theSportsDbCricketOutcome } from "./the-sports-db-result"

describe("theSportsDbCricketOutcome", () => {
  it("uses an authoritative Test draw rather than equal numeric totals", () => {
    expect(theSportsDbCricketOutcome({
      strHomeTeam: "Australia",
      strAwayTeam: "India",
      intHomeScore: "500",
      intAwayScore: "420",
      strResult: "Match Drawn",
    })).toBe("draw")
  })

  it("recognizes the named winner", () => {
    expect(theSportsDbCricketOutcome({
      strHomeTeam: "Australia",
      strAwayTeam: "India",
      strResult: "India won by 5 wickets",
    })).toBe("away")
  })

  it("rejects no-result and score-only records", () => {
    expect(theSportsDbCricketOutcome({ strResult: "No result" })).toBeNull()
    expect(theSportsDbCricketOutcome({ intHomeScore: 100, intAwayScore: 90 })).toBeNull()
  })
})
