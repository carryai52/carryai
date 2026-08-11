import { describe, expect, it } from "vitest"
import { buildFollowUpsData } from "./chat-presentation"
import { isEsportsSeriesScoreFollowUp, renderEsportsSeriesScoreFollowUp } from "./esports-follow-up"
import { signMatchSummary, verifyMatchSummary, verifyUpcomingMatchSummary } from "./match-summary-integrity"

describe("esports series-score follow-up", () => {
  it("answers a confirmed BO1 from the frozen match probabilities", () => {
    const answer = renderEsportsSeriesScoreFollowUp({
      locale: "ru",
      event: { home: "BIG", away: "Aurora Gaming", bestOf: 1 },
      probabilities: { BIG: 54, "Aurora Gaming": 46 },
    })

    expect(answer).toMatch(/BIG[^\n]{0,20}1:0/iu)
    expect(answer).toContain("54%")
    expect(answer).not.toMatch(/нет данных|не смог|api|provider|fallback/iu)
    expect(isEsportsSeriesScoreFollowUp("Оцени наиболее вероятный счёт серии BIG — Aurora Gaming.", {
      eventId: "1624080",
      sportKey: "esports_cs2",
      home: { name: "BIG", probability: 54 },
      away: { name: "Aurora Gaming", probability: 46 },
    })).toBe(true)
  })

  it("uses the deciding-map score for a close BO3", () => {
    const answer = renderEsportsSeriesScoreFollowUp({
      locale: "ru",
      event: { home: "BIG", away: "Aurora Gaming", bestOf: 3 },
      probabilities: { BIG: 54, "Aurora Gaming": 46 },
    })

    expect(answer).toMatch(/BIG[^\n]{0,20}2:1/iu)
  })

  it("authenticates immutable continuation data and hides an unconfirmed series format", () => {
    const unsigned = {
      eventId: "1624080",
      sport: "Esports",
      sportKey: "esports_cs2",
      tournament: "Esports World Cup · Group A",
      startTime: "2026-08-12T14:00:00.000Z",
      bestOf: 1,
      home: { name: "BIG", probability: 54 },
      away: { name: "Aurora Gaming", probability: 46 },
    }
    const signed = signMatchSummary(unsigned, "test-secret")
    expect(verifyMatchSummary(signed, "test-secret")).toEqual(signed)
    expect(verifyMatchSummary({ ...signed, home: { ...signed.home, probability: 75 } }, "test-secret")).toBeNull()
    expect(verifyUpcomingMatchSummary(signed, { secret: "test-secret", now: Date.parse("2026-08-13T00:00:00Z") })).toBeNull()
    const invalidKickoff = signMatchSummary({ ...unsigned, startTime: "not-a-date" }, "test-secret")
    expect(verifyUpcomingMatchSummary(invalidKickoff, { secret: "test-secret" })).toBeNull()

    const withoutFormat = buildFollowUpsData({ ...unsigned, bestOf: undefined }, "ru")
    expect(withoutFormat.items.map((item) => item.id)).not.toContain("series")
  })
})
