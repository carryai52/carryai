import { describe, expect, it } from "vitest"
import {
  calculateAiCarryForecast,
  FIXTURE_IDENTITY_EVIDENCE_SOURCE,
  forecastEvidenceReferencesAreGrounded,
  type ForecastFactor,
} from "./forecast-engine"

const factors: ForecastFactor[] = [
  {
    key: "longTermStrength",
    home: 0.7,
    away: 0.3,
    quality: 0.9,
    note: "verified season strength",
    evidenceRefs: [{ source: "API-Football", detail: "recentResults[0].score=2:0", evidencePath: "recentResults[0].score" }],
  },
  {
    key: "recentForm",
    home: 0.6,
    away: 0.4,
    quality: 0.8,
    note: "last eight matches",
    evidenceRefs: [{ source: "API-Football", detail: "recentResults[1].score=1:1", evidencePath: "recentResults[1].score" }],
  },
  {
    key: "availability",
    home: 0.4,
    away: 0.5,
    quality: 0.6,
    note: "confirmed squad news",
    evidenceRefs: [{
      source: "https://federation.example/squad",
      detail: "official squad announcement",
      evidencePath: "webResearch",
    }],
  },
]

describe("AiCarry independent forecast engine", () => {
  it("produces reproducible probabilities that sum to 100 without accepting bookmaker inputs", () => {
    const first = calculateAiCarryForecast({ eventId: "fixture-1", format: "football_1x2", home: "Argentina", away: "Spain", factors })
    const second = calculateAiCarryForecast({ eventId: "fixture-1", format: "football_1x2", home: "Argentina", away: "Spain", factors })

    expect(first).toEqual(second)
    expect(Object.values(first.probabilities).reduce((sum, value) => sum + value, 0)).toBe(100)
    expect(first.formulaVersion).toBe("AiCarry Independent Model v1")
    expect(first.marketUsed).toBe(false)
    expect(first.contributions.map((item) => item.key)).not.toContain("odds")
  })

  it("shrinks toward a neutral prior and lowers confidence when evidence is sparse", () => {
    const sparse = calculateAiCarryForecast({
      eventId: "fixture-2",
      format: "two_way",
      home: "A",
      away: "B",
      factors: [{
        key: "recentForm",
        home: 1,
        away: 0,
        quality: 0.1,
        note: "one weak sample",
        evidenceRefs: [{
          source: "PandaScore",
          detail: "recentMatches[0].name=Alpha vs Beta",
          evidencePath: "recentMatches[0].name",
        }],
      }],
    })

    expect(sparse.probabilities.A).toBeLessThan(60)
    expect(sparse.confidence).toBe("low")
    expect(sparse.coverage).toBeLessThan(0.1)
  })

  it("makes every factor contribution transparent", () => {
    const result = calculateAiCarryForecast({ eventId: "fixture-3", format: "two_way", home: "A", away: "B", factors })

    expect(result.contributions).toHaveLength(factors.length)
    expect(result.contributions.every((item) => typeof item.weightedEdge === "number" && item.note.length > 0)).toBe(true)
  })

  it.each([
    "Bookmaker odds imply a home edge",
    "bookmakerConsensus gives the hosts an edge",
    "marketData favours the hosts",
    "Pinnacle home price 1.85 favours the hosts",
    "Bet365 2.10 makes the hosts favourites",
    "William Hill moneyline makes France favourite at 1.85",
    "Caesars overround is low",
    "The betting market makes the hosts favourites",
    "Коэффициенты букмекеров дают хозяевам преимущество",
    "Las cuotas del mercado favorecen al local",
  ])("rejects bookmaker or market language in factor notes: %s", (note) => {
    expect(() => calculateAiCarryForecast({
      eventId: "fixture-market",
      format: "two_way",
      home: "A",
      away: "B",
      factors: [{
        key: "recentForm",
        home: 0.6,
        away: 0.4,
        quality: 0.8,
        note,
        evidenceRefs: [{ source: "API-Football", detail: "five completed fixtures" }],
      }],
    })).toThrow("forecast_factor_market_evidence_forbidden")
  })

  it("rejects missing or generic evidence references", () => {
    expect(() => calculateAiCarryForecast({
      eventId: "fixture-no-refs",
      format: "two_way",
      home: "A",
      away: "B",
      factors: [{
        key: "recentForm",
        home: 0.6,
        away: 0.4,
        quality: 0.8,
        note: "five completed matches",
        evidenceRefs: [],
      }],
    })).toThrow("forecast_factor_evidence_refs_required")

    expect(() => calculateAiCarryForecast({
      eventId: "fixture-generic-ref",
      format: "two_way",
      home: "A",
      away: "B",
      factors: [{
        key: "recentForm",
        home: 0.6,
        away: 0.4,
        quality: 0.8,
        note: "five completed matches",
        evidenceRefs: [{ source: "data", detail: "five completed matches" }],
      }],
    })).toThrow("forecast_factor_evidence_source_required")

    expect(() => calculateAiCarryForecast({
      eventId: "fixture-no-path",
      format: "two_way",
      home: "A",
      away: "B",
      factors: [{
        key: "recentForm",
        home: 0.6,
        away: 0.4,
        quality: 0.8,
        note: "five completed matches",
        evidenceRefs: [{ source: "API-Football", detail: "recent score 2:0" }],
      }],
    })).toThrow("forecast_factor_evidence_path_required")
  })

  it("rejects market language hidden in an evidence reference", () => {
    expect(() => calculateAiCarryForecast({
      eventId: "fixture-market-ref",
      format: "two_way",
      home: "A",
      away: "B",
      factors: [{
        key: "recentForm",
        home: 0.6,
        away: 0.4,
        quality: 0.8,
        note: "five completed matches",
        evidenceRefs: [{ source: "API-Football", detail: "bookmaker market consensus" }],
      }],
    })).toThrow("forecast_factor_market_evidence_forbidden")
  })

  it("requires every factor source reference to exist in prior evidence", () => {
    const result = calculateAiCarryForecast({
      eventId: "fixture-grounded",
      format: "football_1x2",
      home: "Argentina",
      away: "Spain",
      factors,
    })
    const groundedEvidence = [
      {
        toolName: "searchFootballMatches",
        output: { source: "API-Football", recentResults: [{ score: "2:0" }, { score: "1:1" }] },
      },
      {
        webResearch: "The official squad announcement confirmed the roster.",
        sources: [{ url: "https://federation.example/squad" }],
      },
    ]

    expect(forecastEvidenceReferencesAreGrounded(result, groundedEvidence)).toBe(true)
    expect(forecastEvidenceReferencesAreGrounded(result, [
      { toolName: "searchFootballMatches", output: { source: "API-Football" } },
    ])).toBe(false)
  })

  it("does not accept a participant or arbitrary payload scalar as a source reference", () => {
    const result = calculateAiCarryForecast({
      eventId: "fixture-fake-source",
      format: "two_way",
      home: "France",
      away: "Spain",
      factors: [{
        key: "recentForm",
        home: 0.6,
        away: 0.4,
        quality: 0.8,
        note: "five completed matches",
        evidenceRefs: [{
          source: "France",
          detail: "recent score 2:0",
          evidencePath: "recentResults[0].score",
        }],
      }],
    })

    expect(forecastEvidenceReferencesAreGrounded(result, [{
      toolName: "searchFootballMatches",
      output: { source: "API-Football", home: "France" },
    }])).toBe(false)
  })

  it.each(["API-Football", "PandaScore"])(
    "grounds factor refs from structured %s output without web research",
    (source) => {
      const result = calculateAiCarryForecast({
        eventId: "fixture-structured-source",
        format: "two_way",
        home: "Alpha",
        away: "Beta",
        factors: [{
          key: "recentForm",
          home: 0.6,
          away: 0.4,
          quality: 0.8,
          note: "five completed matches",
          evidenceRefs: [{
            source,
            detail: source === "PandaScore"
            ? "recentMatches[0].results[0].score=2"
            : "recentResults[0].score=2:0",
            evidencePath: source === "PandaScore"
              ? "recentMatches[0].results[0].score"
              : "recentResults[0].score",
          }],
        }],
      })

      expect(forecastEvidenceReferencesAreGrounded(result, [{
        toolName: source === "PandaScore" ? "getEsportsTeamStats" : "searchFootballMatches",
        output: source === "PandaScore"
          ? { source, recentMatches: [{ results: [{ score: 2 }] }] }
          : { source, recentResults: [{ score: "2:0" }] },
      }])).toBe(true)
    },
  )

  it("allows the price-free fixture registry only as exact identity context", () => {
    const result = calculateAiCarryForecast({
      eventId: "cross-sport-upcoming",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "context",
        home: 1,
        away: 0,
        quality: 1,
        note: "exact scheduled fixture identity",
        evidenceRefs: [{
          source: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
          detail: "events[0].id=cross-sport-upcoming",
          evidencePath: "events[0].id",
        }, {
          source: "https://official.example/venue",
          detail: "official venue announcement",
          evidencePath: "webResearch",
        }],
      }],
    })

    expect(forecastEvidenceReferencesAreGrounded(result, [{
      toolName: "searchUpcomingEvents",
      output: {
        forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
        events: [{ id: "cross-sport-upcoming" }],
      },
    }, {
      webResearch: "The official venue announcement confirms the arena.",
      sources: [{ url: "https://official.example/venue" }],
    }])).toBe(true)
    expect(result.contributions[0]).toMatchObject({ home: 0.5, away: 0.5, quality: 0.2, weightedEdge: 0 })
    expect(result.probabilities).toEqual({ Alpha: 50, Beta: 50 })
  })

  it("rejects attempts to treat fixture identity as form or strength evidence", () => {
    expect(() => calculateAiCarryForecast({
      eventId: "cross-sport-upcoming",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "recentForm",
        home: 0.8,
        away: 0.2,
        quality: 0.9,
        note: "claimed recent performance",
        evidenceRefs: [{
          source: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
          detail: "events[0].id=cross-sport-upcoming",
          evidencePath: "events[0].id",
        }],
      }],
    })).toThrow("forecast_fixture_identity_ref_scope_invalid")

    expect(() => calculateAiCarryForecast({
      eventId: "cross-sport-upcoming",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "context",
        home: 0.5,
        away: 0.5,
        quality: 0.2,
        note: "exact scheduled fixture identity",
        evidenceRefs: [{
          source: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
          detail: "some unspecified scheduled event",
          evidencePath: "events[0].id",
        }],
      }],
    })).toThrow("forecast_fixture_identity_ref_detail_invalid")
  })

  it("does not let a schedule-only resolver ground strength, form or efficiency", () => {
    const context = calculateAiCarryForecast({
      eventId: "501",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "context",
        home: 0.55,
        away: 0.45,
        quality: 0.4,
        note: "verified home and away designation",
        evidenceRefs: [{
          source: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
          detail: "matches[0].fixtureId=501",
          evidencePath: "matches[0].fixtureId",
        }],
      }],
    })
    const strength = calculateAiCarryForecast({
      eventId: "fixture-schedule-only",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "longTermStrength",
        home: 0.7,
        away: 0.3,
        quality: 0.8,
        note: "claimed season strength",
        evidenceRefs: [{
          source: "API-Football",
          detail: "recentResults[0].score=2:0",
          evidencePath: "recentResults[0].score",
        }],
      }],
    })
    const scheduleEvidence = [{
      toolName: "getFootballDailySchedule",
      output: {
        source: "API-Football",
        forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
        matches: [{ fixtureId: 501 }],
      },
    }]

    expect(forecastEvidenceReferencesAreGrounded(context, scheduleEvidence)).toBe(true)
    expect(forecastEvidenceReferencesAreGrounded(strength, scheduleEvidence)).toBe(false)
  })

  it("does not ground a claimed form fact against an empty provider section", () => {
    const result = calculateAiCarryForecast({
      eventId: "fixture-empty-form",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "recentForm",
        home: 0.8,
        away: 0.2,
        quality: 0.8,
        note: "claimed recent score",
        evidenceRefs: [{
          source: "API-Football",
          detail: "recentResults[0].score=2:0",
          evidencePath: "recentResults[0].score",
        }],
      }],
    })

    expect(forecastEvidenceReferencesAreGrounded(result, [{
      toolName: "searchFootballMatches",
      output: { source: "API-Football", recentResults: [] },
    }])).toBe(false)
  })

  it.each([
    ["recentResults[0].homeId", "recentResults[0].homeId=10"],
    ["recentResults[0].startTime", "recentResults[0].startTime=2099-08-10T18:00:00Z"],
    ["recentResults[0].score", "won 10 consecutive matches; recentResults[0].score=2:0"],
  ])("rejects semantically invalid or embellished form evidence at %s", (evidencePath, detail) => {
    const result = calculateAiCarryForecast({
      eventId: "fixture-semantic-path",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "recentForm",
        home: 0.99,
        away: 0.01,
        quality: 1,
        note: "claimed dominant form",
        evidenceRefs: [{ source: "API-Football", detail, evidencePath }],
      }],
    })
    const evidence = [{
      toolName: "searchFootballMatches",
      output: {
        source: "API-Football",
        recentResults: [{ homeId: 10, startTime: "2099-08-10T18:00:00Z", score: "2:0" }],
      },
    }]

    expect(forecastEvidenceReferencesAreGrounded(result, evidence)).toBe(false)
  })

  it("grounds context from the root-array esports resolver path", () => {
    const result = calculateAiCarryForecast({
      eventId: "esports-fixture",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "context",
        home: 0.5,
        away: 0.5,
        quality: 0.2,
        note: "verified scheduled start",
        evidenceRefs: [{
          source: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
          detail: "[0].id=esports-fixture",
          evidencePath: "[0].id",
        }],
      }],
    })

    expect(forecastEvidenceReferencesAreGrounded(result, [{
      toolName: "searchEsportsMatches",
      output: [{
        source: "PandaScore",
        forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
        id: "esports-fixture",
        startTime: "2099-08-10T18:00:00Z",
      }],
    }])).toBe(true)
  })

  it("does not treat provider availability metadata as player availability evidence", () => {
    const result = calculateAiCarryForecast({
      eventId: "fixture-provider-metadata",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "availability",
        home: 0.8,
        away: 0.2,
        quality: 0.8,
        note: "claimed player availability",
        evidenceRefs: [{
          source: "API-Football",
          detail: "availability.injuries=available",
          evidencePath: "availability.injuries",
        }],
      }],
    })

    expect(forecastEvidenceReferencesAreGrounded(result, [{
      toolName: "getFootballMatchContext",
      output: { source: "API-Football", availability: { injuries: "available" } },
    }])).toBe(false)
  })

  it("does not treat a web participant-name phrase as sporting factor evidence", () => {
    const result = calculateAiCarryForecast({
      eventId: "fixture-web-identity",
      format: "two_way",
      home: "France",
      away: "Spain",
      factors: [{
        key: "recentForm",
        home: 0.9,
        away: 0.1,
        quality: 0.9,
        note: "claimed recent form",
        evidenceRefs: [{
          source: "https://official.example/france",
          detail: "France national football team",
          evidencePath: "webResearch",
        }],
      }],
    })

    expect(forecastEvidenceReferencesAreGrounded(result, [{
      webResearch: "France national football team will play next week.",
      sources: [{ url: "https://official.example/france" }],
    }])).toBe(false)
  })

  it("caps an extreme model score derived from a single valid scalar", () => {
    const result = calculateAiCarryForecast({
      eventId: "fixture-single-scalar",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "recentForm",
        home: 0.99,
        away: 0.01,
        quality: 1,
        note: "claimed extreme edge",
        evidenceRefs: [{
          source: "API-Football",
          detail: "recentResults[0].score=1:0",
          evidencePath: "recentResults[0].score",
        }],
      }],
    })

    expect(result.contributions[0].home - result.contributions[0].away).toBeCloseTo(0.2)
    expect(result.contributions[0].quality).toBe(0.4)
    expect(result.probabilities.Alpha).toBeLessThan(55)
  })

  it("does not let a web home-team identity phrase create context edge", () => {
    const result = calculateAiCarryForecast({
      eventId: "fixture-web-home",
      format: "two_way",
      home: "France",
      away: "Spain",
      factors: [{
        key: "context",
        home: 0.99,
        away: 0.01,
        quality: 1,
        note: "claimed home edge",
        evidenceRefs: [{
          source: "https://official.example/fixture",
          detail: "France is the home team",
          evidencePath: "webResearch",
        }],
      }],
    })

    expect(forecastEvidenceReferencesAreGrounded(result, [{
      webResearch: "France is the home team for this match.",
      sources: [{ url: "https://official.example/fixture" }],
    }])).toBe(false)
  })

  it("accepts normalized TheSportsDB score leaves for recent evidence", () => {
    const result = calculateAiCarryForecast({
      eventId: "fixture-sportsdb-form",
      format: "two_way",
      home: "Alpha",
      away: "Beta",
      factors: [{
        key: "recentForm",
        home: 0.6,
        away: 0.4,
        quality: 0.4,
        note: "recent score",
        evidenceRefs: [{
          source: "TheSportsDB",
          detail: "recentEvents[0].intHomeScore=2",
          evidencePath: "recentEvents[0].intHomeScore",
        }],
      }],
    })

    expect(forecastEvidenceReferencesAreGrounded(result, [{
      toolName: "searchAnyTeam",
      output: { source: "TheSportsDB", recentEvents: [{ intHomeScore: 2, intAwayScore: 1 }] },
    }])).toBe(true)
  })
})
