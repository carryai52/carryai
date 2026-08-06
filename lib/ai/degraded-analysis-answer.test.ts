import { describe, expect, it } from "vitest"
import { buildDegradedAnalysisAnswer, buildDegradedMatchSummaryData } from "./degraded-analysis-answer"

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

    expect(answer).toContain("Я считаю")
    expect(answer).toContain("победит New York Mets")
    expect(answer).toContain("оцениваю их так")
    expect(answer).toContain("Я предсказываю")
    expect(answer).not.toContain("По моей модели")
    expect(answer).toContain("New York Mets")
    expect(answer).toContain("Los Angeles Dodgers")
    expect(answer).toMatch(/\d+%/u)
    for (const hedge of ["небольшой перевес", "чуть впереди", "слегка"]) {
      expect(answer?.toLocaleLowerCase("ru")).not.toContain(hedge)
    }
    expect(answer).not.toMatch(/API|Odds|fallback|токен|полный расч[её]т|провайдер/iu)
  })

  it("keeps a clear home pick instead of the old 53/47 neutral split", () => {
    const answer = buildDegradedAnalysisAnswer("ru", {
      id: "fixture-football",
      sport: "Football",
      tournament: "Bundesliga",
      startTime: "2026-08-28T18:30:00Z",
      home: "Bayern Munich",
      away: "VfB Stuttgart",
    }, [])

    expect(answer).toContain("Bayern Munich — 56%")
    expect(answer).toContain("VfB Stuttgart — 44%")
    expect(answer).not.toContain("53%")
  })

  it("uses concrete research highlights instead of service boilerplate", () => {
    const answer = buildDegradedAnalysisAnswer("ru", mlbEvent, [], {
      sourceCount: 3,
      highlights: ["Caitlin Clark is confirmed available for the game.", "Indiana won six of its last eight games."],
    })

    expect(answer).toContain("Caitlin Clark is confirmed available")
    expect(answer).toContain("Indiana won six of its last eight games")
    expect(answer).not.toContain("Я сверил свежие публикации")
    expect(answer).not.toContain("Ключевой риск")
    expect(answer).not.toContain("в доступных результатах")
  })

  it("builds a match summary for the fallback card", () => {
    const summary = buildDegradedMatchSummaryData("ru", mlbEvent, teamContexts)

    expect(summary).toMatchObject({
      eventId: "fixture-mlb",
      tournament: "MLB",
      home: { name: "New York Mets", probability: 63 },
      away: { name: "Los Angeles Dodgers", probability: 37 },
    })
  })
})
