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
      "В подтверждённой истории Indiana Fever: дома против New York Liberty, 91:84.",
    ])
    expect(facts.join(" ")).not.toContain("0:0")
  })

  it("keeps up to five dated completed matches per side for a full analysis", () => {
    const makeEvents = (team: string, opponent: string) => Array.from({ length: 6 }, (_, index) => ({
      idEvent: `${team}-${index}`,
      dateEvent: `2031-08-0${index + 1}`,
      strHomeTeam: index % 2 === 0 ? team : opponent,
      strAwayTeam: index % 2 === 0 ? opponent : team,
      intHomeScore: 90 + index,
      intAwayScore: 80 + index,
    }))
    const facts = confirmedTeamContextFacts([
      { teamName: "Indiana Fever", evidence: { recentEvents: makeEvents("Indiana Fever", "Chicago Sky") } },
      { teamName: "Las Vegas Aces", evidence: { recentEvents: makeEvents("Las Vegas Aces", "Phoenix Mercury") } },
    ], "ru", { maximum: 10, matchesPerTeam: 5 })

    expect(facts).toHaveLength(10)
    expect(facts[0]).toContain("2031-08-06")
    expect(facts[0]).toContain("Indiana Fever")
    expect(facts.some((fact) => fact.includes("дома"))).toBe(true)
    expect(facts.some((fact) => fact.includes("в гостях"))).toBe(true)
    expect(facts.join(" ")).not.toContain("2031-08-01")
  })
})
