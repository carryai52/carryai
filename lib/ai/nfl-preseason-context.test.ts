import { describe, expect, it } from "vitest"
import { finalFrozenForecastGeneration, frozenReasoningEvidence, renderFrozenForecastFallback } from "./final-frozen-forecast"
import { calculateNflPreseasonForecast } from "./nfl-forecast-service"
import { collectNflPreseasonContext, nflPreseasonContextTtlMs } from "./nfl-preseason-context"

const base = {
  home: "New England Patriots",
  away: "New York Giants",
  startTime: "2032-08-20T00:00:00Z",
  homeTeam: { id: "ne", name: "New England Patriots" },
  awayTeam: { id: "nyg", name: "New York Giants" },
  history: [
    { id: "ne-history", kickoffAt: "2032-08-02T00:00:00Z", homeTeamId: "ne", awayTeamId: "other", homeGoals: 24, awayGoals: 14, provider: "TheSportsDB", status: "finished" },
    { id: "nyg-history", kickoffAt: "2032-08-03T00:00:00Z", homeTeamId: "other", awayTeamId: "nyg", homeGoals: 21, awayGoals: 14, provider: "TheSportsDB", status: "finished" },
  ],
}

function research(excerpt: string, url = "https://www.nfl.com/news/preseason-update") {
  return async () => ({
    summary: `## NFL\nSOURCE: NFL.com\nURL: ${url}\nEXCERPT: ${excerpt}`,
    sources: [{ title: "NFL.com", url }],
  })
}

function researchMany(sources: Array<{ title: string; url: string; excerpt: string }>) {
  return async () => ({
    summary: sources.map((source) => `SOURCE: ${source.title}\nURL: ${source.url}\nEXCERPT: ${source.excerpt}`).join("\n\n"),
    sources: sources.map(({ title, url }) => ({ title, url })),
  })
}

describe("NFL preseason internal context", () => {
  it("refreshes context every five minutes near kickoff", () => {
    const now = Date.parse("2032-08-19T23:30:00Z")
    expect(nflPreseasonContextTtlMs("2032-08-20T00:00:00Z", now)).toBe(5 * 60_000)
  })

  it("works without an external JSON feed", async () => {
    const context = await collectNflPreseasonContext({ eventId: "no-feed-2032", ...base }, { research: async () => null })
    const forecast = calculateNflPreseasonForecast({ eventId: "no-feed-2032", ...base, context, contextFacts: context.facts })

    expect(context.externalFeedUsed).toBe(false)
    expect(forecast.formulaVersion).toBe("AiCarry NFL Preseason Model v2")
  })

  it("does not invent a quarterback advantage when quarterback information is absent", async () => {
    const context = await collectNflPreseasonContext({ eventId: "no-qb-2032", ...base }, {
      research: research("New England Patriots and New York Giants meet in preseason this week."),
    })
    const forecast = calculateNflPreseasonForecast({ eventId: "no-qb-2032", ...base, context, contextFacts: context.facts })

    expect(forecast.features.qbAvailabilityDiff).toBe("unavailable")
    expect(forecast.features.qbProjectedPlayingTimeDiff).toBe("unavailable")
  })

  it("uses a confirmed quarterback absence in the corresponding server feature", async () => {
    const context = await collectNflPreseasonContext({ eventId: "qb-out-2032", ...base }, {
      research: research("New England Patriots quarterback Drake Maye will not play in the preseason opener."),
    })
    const forecast = calculateNflPreseasonForecast({ eventId: "qb-out-2032", ...base, context, contextFacts: context.facts })

    expect(context.facts.some((fact) => fact.type === "qb_situation" && fact.confirmed)).toBe(true)
    expect(forecast.features.qbAvailabilityDiff).toBeLessThan(0)
  })

  it("keeps an unconfirmed quarterback rumor out of probability inputs", async () => {
    const baseForecast = calculateNflPreseasonForecast({ eventId: "rumor-base-2032", ...base })
    const context = await collectNflPreseasonContext({ eventId: "rumor-context-2032", ...base }, {
      research: research(
        "Rumor: New England Patriots quarterback Drake Maye will not play in the preseason opener.",
        "https://rumors.example/patriots",
      ),
    })
    const rumorForecast = calculateNflPreseasonForecast({ eventId: "rumor-context-2032", ...base, context, contextFacts: context.facts })

    expect(context.facts.some((fact) => fact.confirmed)).toBe(false)
    expect(rumorForecast.features.qbAvailabilityDiff).toBe("unavailable")
    expect(rumorForecast.probabilities[base.home]).toBe(baseForecast.probabilities[base.home])
  })

  it("does not treat a team-named third-party domain as an official NFL source", async () => {
    const context = await collectNflPreseasonContext({ eventId: "team-domain-2032", ...base }, {
      research: research(
        "New England Patriots quarterback Drake Maye will not play in the preseason opener.",
        "https://patriots-news.example/preseason",
      ),
    })

    expect(context.facts.some((fact) => fact.type === "qb_situation" && fact.confirmed)).toBe(false)
  })

  it("assigns a quarterback claim to its named team rather than both game participants", async () => {
    const context = await collectNflPreseasonContext({ eventId: "subject-team-2032", ...base }, {
      research: research("New England Patriots vs New York Giants: Patriots quarterback Drake Maye will not play."),
    })

    expect(context.facts.filter((fact) => fact.type === "qb_situation").map((fact) => fact.team)).toEqual([base.home])
  })

  it("keeps conflicting medium-reliability quarterback claims out of probability inputs", async () => {
    const context = await collectNflPreseasonContext({ eventId: "conflict-2032", ...base }, {
      research: researchMany([
        {
          title: "ESPN preseason report",
          url: "https://www.espn.com/nfl/story/_/id/123",
          excerpt: "New England Patriots quarterback Drake Maye will start in the preseason opener.",
        },
        {
          title: "CBS preseason report",
          url: "https://www.cbssports.com/nfl/news/123",
          excerpt: "New England Patriots quarterback Drake Maye will not play in the preseason opener.",
        },
      ]),
    })

    expect(context.facts.filter((fact) => fact.type === "qb_situation").every((fact) => !fact.confirmed)).toBe(true)
  })

  it("treats external JSON context as optional additional evidence", async () => {
    const context = await collectNflPreseasonContext({
      eventId: "external-optional-2032",
      ...base,
      externalContext: {
        source: "optional JSON feed",
        home: { quarterbacks: { qb1: { status: "confirmed", projectedSnaps: 24 } } },
      },
    }, { research: async () => null })

    expect(context.externalFeedUsed).toBe(true)
    expect(context.home?.quarterbacks?.qb1).toMatchObject({ status: "confirmed", projectedSnaps: 24 })
    expect(context.coverage).toBeGreaterThan(0)
  })

  it("uses confirmed preseason form and rest facts rather than counting unused context", async () => {
    const context = await collectNflPreseasonContext({ eventId: "form-rest-2032", ...base }, {
      research: research("New England Patriots won their preseason opener and have 7 days of rest before this game."),
    })
    const forecast = calculateNflPreseasonForecast({ eventId: "form-rest-2032", ...base, context, contextFacts: context.facts, contextCoverage: context.coverage })

    expect(context.home?.preseasonForm).toBe(0.5)
    expect(context.home?.restDays).toBe(7)
    expect(forecast.features.preseasonForm.home).toBe(0.5)
    expect(forecast.features.restDays.home).toBe(7)
  })

  it("gives FULL the confirmed NFL evidence while keeping the forecast immutable", async () => {
    const context = await collectNflPreseasonContext({ eventId: "full-evidence-2032", ...base }, {
      research: research("New England Patriots quarterback Drake Maye will not play in the preseason opener."),
    })
    const forecast = calculateNflPreseasonForecast({ eventId: "full-evidence-2032", ...base, context, contextFacts: context.facts })
    const generationInput = {
      locale: "en",
      mode: "full",
      exactEvent: { eventId: forecast.eventId, sport: "American Football", sportKey: "americanfootball_nfl_preseason", isUpcoming: true },
      forecast,
    } as const
    const evidence = frozenReasoningEvidence(generationInput)
    const [quarterbackFact] = evidence.contextualFacts
    const modelSignals = evidence.modelSignals.filter((signal) => signal.kind !== "edge").slice(0, 3)
    expect(quarterbackFact?.text).toContain("Drake Maye will not play")
    expect(modelSignals).toHaveLength(3)

    const generated = await finalFrozenForecastGeneration(generationInput, {
      generateReasoning: async ({ prompt }) => {
        expect(prompt).toContain("Drake Maye will not play")
        return {
          sections: [{
            title: "Availability",
            blocks: [
              ...modelSignals.map((signal) => ({
                type: "model" as const,
                signalIds: [signal.id],
                factIds: [],
                text: `The ${signal.kind.replaceAll("-", " ")} signal gives New England a more favorable setup, adding a distinct reason for the preference.`,
              })),
              {
                type: "context" as const,
                signalIds: [],
                factIds: [quarterbackFact!.id],
                text: "New England Patriots confirmed their quarterback is unavailable, which makes their position less convincing.",
              },
            ],
          }],
        }
      },
    })
    expect(generated.fallbackRendererUsed).toBe(false)
    expect(generated.answer).toContain(`**${base.home} ${forecast.probabilities[base.home]}% — ${base.away} ${forecast.probabilities[base.away]}%**`)
  })

  it("uses identical frozen probabilities for Instant and Full", () => {
    const forecast = calculateNflPreseasonForecast({ eventId: "same-snapshot-2032", ...base })
    const event = { eventId: forecast.eventId, sport: "American Football", sportKey: "americanfootball_nfl_preseason", isUpcoming: true }
    const instant = renderFrozenForecastFallback({ locale: "en", mode: "instant", exactEvent: event, forecast })
    const full = renderFrozenForecastFallback({ locale: "en", mode: "full", exactEvent: event, forecast })
    const probabilityLine = `**${base.home} ${forecast.probabilities[base.home]}% — ${base.away} ${forecast.probabilities[base.away]}%**`

    expect(instant).toContain(probabilityLine)
    expect(full).toContain(probabilityLine)
  })
})
