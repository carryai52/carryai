import { describe, expect, it } from "vitest"
import { buildDegradedAnalysisAnswer } from "./degraded-analysis-answer"

const mlbEvent = {
  id: "fixture-mlb",
  sport: "Baseball",
  tournament: "MLB",
  startTime: "2026-07-26T17:41:00Z",
  localStart: { dateTime: "2026-07-26 22:41", timeZone: "Asia/Qyzylorda" },
  home: "New York Mets",
  away: "Los Angeles Dodgers",
}

const teamContexts = [
  {
    teamName: "New York Mets",
    evidence: {
      recentEvents: [
        { strHomeTeam: "New York Mets", strAwayTeam: "A", intHomeScore: "5", intAwayScore: "4" },
        { strHomeTeam: "B", strAwayTeam: "New York Mets", intHomeScore: "2", intAwayScore: "3" },
        { strHomeTeam: "New York Mets", strAwayTeam: "C", intHomeScore: "1", intAwayScore: "6" },
      ],
    },
  },
  {
    teamName: "Los Angeles Dodgers",
    evidence: {
      recentEvents: [
        { strHomeTeam: "Los Angeles Dodgers", strAwayTeam: "A", intHomeScore: "4", intAwayScore: "5" },
        { strHomeTeam: "B", strAwayTeam: "Los Angeles Dodgers", intHomeScore: "7", intAwayScore: "2" },
        { strHomeTeam: "Los Angeles Dodgers", strAwayTeam: "C", intHomeScore: "3", intAwayScore: "2" },
      ],
    },
  },
]

describe("degraded analysis answer", () => {
  it("answers as Carry with a decisive pick and no internal provider wording", () => {
    const answer = buildDegradedAnalysisAnswer("ru", mlbEvent, teamContexts)

    expect(answer).toContain("Вердикт Carry")
    expect(answer).toContain("победа New York Mets")
    expect(answer).toContain("New York Mets")
    expect(answer).toContain("Los Angeles Dodgers")
    expect(answer).toMatch(/\d+%/u)
    for (const hedge of ["небольшой перевес", "чуть впереди", "слегка"]) {
      expect(answer?.toLocaleLowerCase("ru")).not.toContain(hedge)
    }
    expect(answer).not.toMatch(/API|Odds|fallback|токен|полный расч[её]т|провайдер/iu)
  })
})
