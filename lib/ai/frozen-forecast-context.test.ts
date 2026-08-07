import { describe, expect, it } from "vitest"
import { confirmedTeamContextFacts } from "./frozen-forecast-context"

describe("confirmed frozen forecast context", () => {
  it("uses completed scores but never turns null or empty values into 0:0", () => {
    const facts = confirmedTeamContextFacts([
      {
        teamName: "Indiana Fever",
        evidence: {
          recentEvents: [
            { strHomeTeam: "Indiana Fever", strAwayTeam: "Chicago Sky", intHomeScore: null, intAwayScore: "" },
            { strHomeTeam: "Indiana Fever", strAwayTeam: "New York Liberty", intHomeScore: "91", intAwayScore: 84 },
          ],
        },
      },
    ], "ru")

    expect(facts).toEqual([
      "В подтверждённой истории Indiana Fever: Indiana Fever — New York Liberty 91:84",
    ])
    expect(facts.join(" ")).not.toContain("0:0")
  })
})
