import { describe, expect, it } from "vitest"
import { createFeaturedMatchSource, type FeaturedScheduleProvider } from "./featured-match-source"

const fixedNow = new Date("2026-07-16T10:00:00Z")

function unusedFallback(): FeaturedScheduleProvider {
  return {
    kind: "sportsdb",
    name: "TheSportsDB",
    completeByDesign: false,
    listEvents: async () => [],
    listSports: async () => [],
  }
}

describe("featured match source", () => {
  it("normalizes every active price-free competition and reports complete coverage", async () => {
    let requestedWindow: Readonly<{ from: string; to: string }> | undefined
    const primary: FeaturedScheduleProvider = {
      kind: "odds",
      name: "The Odds API",
      completeByDesign: true,
      listSports: async (window) => {
        requestedWindow = window
        return [
          { active: true, group: "Soccer", has_outrights: false, key: "soccer_world_cup", title: "FIFA World Cup" },
          { active: true, group: "Basketball", has_outrights: false, key: "basketball_nba", title: "NBA" },
          { active: true, group: "Golf", has_outrights: true, key: "golf_masters", title: "The Masters" },
          { active: false, group: "Baseball", has_outrights: false, key: "baseball_mlb", title: "MLB" },
        ]
      },
      listEvents: async (sport) => sport.key === "soccer_world_cup"
        ? [{ id: "football-final", commence_time: "2026-07-20T18:00:00Z", home_team: "Argentina", away_team: "Spain", sport_title: "FIFA World Cup" }]
        : [{ id: "nba-game", commence_time: "2026-07-18T18:00:00Z", home_team: "Los Angeles Lakers", away_team: "Boston Celtics", sport_title: "NBA" }],
    }
    const source = createFeaturedMatchSource({ primary, fallback: unusedFallback() })

    const result = await source.load(fixedNow)

    expect(requestedWindow).toEqual({
      from: "2026-07-10T10:00:00Z",
      to: "2026-08-15T10:00:00Z",
    })
    expect(result.candidates.map((candidate) => candidate.id).sort()).toEqual(["football-final", "nba-game"])
    expect(result.coverage).toMatchObject({
      source: "The Odds API",
      complete: true,
      selectionScope: "complete_schedule",
      fallback: false,
      deadlineReached: false,
      competitionsDiscovered: 2,
      competitionsQueried: 2,
      competitionsLoaded: 2,
      failedCompetitions: [],
      eventsNormalized: 2,
      windowDays: 30,
    })
  })

  it("does not feature a sport whose statistical model has no approved data", async () => {
    const primary: FeaturedScheduleProvider = {
      kind: "odds",
      name: "The Odds API",
      completeByDesign: true,
      listSports: async () => [
        { active: true, group: "Basketball", has_outrights: false, key: "basketball_wnba", title: "WNBA" },
        { active: true, group: "MMA", has_outrights: false, key: "mma_ufc", title: "UFC" },
      ],
      listEvents: async (sport) => [{
        id: sport.key,
        commence_time: "2026-07-18T18:00:00Z",
        home_team: "Home",
        away_team: "Away",
      }],
    }
    const result = await createFeaturedMatchSource({ primary, fallback: unusedFallback() }).load(fixedNow)

    expect(result.candidates.map((candidate) => candidate.id)).toEqual(["basketball_wnba"])
    expect(result.coverage.competitionsDiscovered).toBe(1)
  })

  it("shares an in-flight load and reuses the cached result until its TTL expires", async () => {
    let clock = 1_000
    let listSportsCalls = 0
    let releaseSports: ((sports: unknown[]) => void) | undefined
    const firstSports = new Promise<unknown[]>((resolve) => { releaseSports = resolve })
    const primary: FeaturedScheduleProvider = {
      kind: "odds",
      name: "The Odds API",
      completeByDesign: true,
      listSports: async () => {
        listSportsCalls += 1
        if (listSportsCalls === 1) return firstSports
        return [{ active: true, group: "Basketball", has_outrights: false, key: "basketball_nba", title: "NBA" }]
      },
      listEvents: async () => [{
        id: "nba-game",
        commence_time: "2026-07-18T18:00:00Z",
        home_team: "Los Angeles Lakers",
        away_team: "Boston Celtics",
      }],
    }
    const source = createFeaturedMatchSource(
      { primary, fallback: unusedFallback(), clock: () => clock },
      { cacheTtlMs: 5_000 },
    )

    const firstLoad = source.load(fixedNow)
    const joinedLoad = source.load(fixedNow)
    await Promise.resolve()
    expect(listSportsCalls).toBe(1)
    releaseSports?.([{ active: true, group: "Basketball", has_outrights: false, key: "basketball_nba", title: "NBA" }])

    const [firstResult, joinedResult] = await Promise.all([firstLoad, joinedLoad])
    expect(joinedResult).toBe(firstResult)
    expect(await source.load(fixedNow)).toBe(firstResult)
    expect(listSportsCalls).toBe(1)

    clock += 5_001
    await source.load(fixedNow)
    expect(listSportsCalls).toBe(2)
  })

  it("bounds concurrent competition requests while preserving complete coverage", async () => {
    let activeRequests = 0
    let peakRequests = 0
    const primary: FeaturedScheduleProvider = {
      kind: "odds",
      name: "The Odds API",
      completeByDesign: true,
      listSports: async () => Array.from({ length: 5 }, (_, index) => ({
        active: true,
        group: "Sport",
        has_outrights: false,
        key: `basketball_test_${index}`,
        title: `Competition ${index}`,
      })),
      listEvents: async (sport) => {
        activeRequests += 1
        peakRequests = Math.max(peakRequests, activeRequests)
        await new Promise((resolve) => setTimeout(resolve, 5))
        activeRequests -= 1
        return [{
          id: `event_${sport.key}`,
          commence_time: "2026-07-18T18:00:00Z",
          home_team: `Home ${sport.key}`,
          away_team: `Away ${sport.key}`,
        }]
      },
    }
    const source = createFeaturedMatchSource(
      { primary, fallback: unusedFallback() },
      { concurrency: 2 },
    )

    const result = await source.load(fixedNow)

    expect(peakRequests).toBeLessThanOrEqual(2)
    expect(result.coverage).toMatchObject({ complete: true, competitionsLoaded: 5, competitionsQueried: 5 })
  })

  it("stops starting new competitions at the deadline and reports partial coverage honestly", async () => {
    const primary: FeaturedScheduleProvider = {
      kind: "odds",
      name: "The Odds API",
      completeByDesign: true,
      listSports: async () => Array.from({ length: 3 }, (_, index) => ({
        active: true,
        group: "Sport",
        has_outrights: false,
        key: `basketball_test_${index}`,
        title: `Competition ${index}`,
      })),
      listEvents: async (sport) => {
        await new Promise((resolve) => setTimeout(resolve, 25))
        return [{
          id: `event_${sport.key}`,
          commence_time: "2026-07-18T18:00:00Z",
          home_team: `Home ${sport.key}`,
          away_team: `Away ${sport.key}`,
        }]
      },
    }
    const source = createFeaturedMatchSource(
      { primary, fallback: unusedFallback() },
      { concurrency: 1, deadlineMs: 10 },
    )

    const result = await source.load(fixedNow)

    expect(result.coverage.primary).toMatchObject({
      source: "The Odds API",
      complete: false,
      deadlineReached: true,
      competitionsDiscovered: 3,
      competitionsQueried: 1,
      competitionsLoaded: 0,
      failedCompetitions: ["basketball_test_0"],
      unqueriedCompetitions: ["basketball_test_1", "basketball_test_2"],
    })
  })

  it("supplements a partial primary result even when it already contains a candidate", async () => {
    let fallbackCalls = 0
    const primary: FeaturedScheduleProvider = {
      kind: "odds",
      name: "The Odds API",
      completeByDesign: true,
      listSports: async () => [
        { active: true, group: "Soccer", has_outrights: false, key: "soccer_loaded", title: "League" },
        { active: true, group: "Basketball", has_outrights: false, key: "basketball_failed", title: "World Cup" },
      ],
      listEvents: async (sport) => {
        if (sport.key === "basketball_failed") throw new Error("transient provider failure")
        return [{
          id: "primary-observed",
          commence_time: "2026-07-18T18:00:00Z",
          home_team: "Team A",
          away_team: "Team B",
          sport_title: "League",
        }]
      },
    }
    const fallback: FeaturedScheduleProvider = {
      kind: "sportsdb",
      name: "TheSportsDB",
      completeByDesign: false,
      limitation: "Fallback coverage is bounded.",
      listSports: async () => [{
        active: true,
        group: "All sports",
        has_outrights: false,
        key: "2026-07-20",
        title: "2026-07-20",
      }],
      listEvents: async () => {
        fallbackCalls += 1
        return [{
          idEvent: "fallback-observed",
          strSport: "Basketball",
          strLeague: "FIBA World Cup",
          intRound: "Final",
          strHomeTeam: "USA",
          strAwayTeam: "Serbia",
          strTimestamp: "2026-07-20T18:00:00Z",
          strStatus: "NS",
        }]
      },
    }
    const source = createFeaturedMatchSource({ primary, fallback })

    const result = await source.load(fixedNow)

    expect(fallbackCalls).toBe(1)
    expect(result.candidates.map((candidate) => candidate.id).sort()).toEqual([
      "fallback-observed",
      "primary-observed",
    ])
    expect(result.candidates.find((candidate) => candidate.id === "fallback-observed")?.scheduleKey)
      .toBe("basketball_sportsdb")
    expect(result.coverage).toMatchObject({
      complete: false,
      fallback: true,
      selectionScope: "observed_events",
      eventsNormalized: 2,
      primary: {
        complete: false,
        failedCompetitions: ["basketball_failed"],
        selectionScope: "observed_events",
      },
    })
    expect(result.coverage.limitation).toContain("ranking is limited to events actually observed")
  })

  it("confirms a cached event completion with one targeted score lookup", async () => {
    let inspectionCalls = 0
    const primary: FeaturedScheduleProvider = {
      kind: "odds",
      name: "The Odds API",
      completeByDesign: true,
      listSports: async () => [{
        active: true,
        group: "Soccer",
        has_outrights: false,
        key: "soccer_world_cup",
        title: "FIFA World Cup",
      }],
      listEvents: async () => [{
        id: "just-finished",
        commence_time: "2026-07-16T08:00:00Z",
        home_team: "Argentina",
        away_team: "Spain",
        sport_title: "FIFA World Cup",
      }],
      inspectEvent: async (candidate) => {
        inspectionCalls += 1
        return [{ id: candidate.id, commence_time: candidate.startTime, completed: true }]
      },
    }
    const source = createFeaturedMatchSource({ primary, fallback: unusedFallback() })
    const result = await source.load(fixedNow)

    const inspection = await source.inspect(result.candidates[0], fixedNow)

    expect(inspectionCalls).toBe(1)
    expect(inspection).toMatchObject({
      checked: true,
      completion: "completed",
      candidate: { id: "just-finished", status: "completed" },
    })
  })

  it("uses the bounded TheSportsDB schedule only when the complete primary source is unavailable", async () => {
    let fallbackWindow: Readonly<{ from: string; to: string }> | undefined
    const primary: FeaturedScheduleProvider = {
      kind: "odds",
      name: "The Odds API",
      completeByDesign: true,
      listSports: async () => { throw new Error("primary unavailable") },
      listEvents: async () => [],
    }
    const fallback: FeaturedScheduleProvider = {
      kind: "sportsdb",
      name: "TheSportsDB",
      completeByDesign: false,
      limitation: "Fallback pages are bounded; full cross-sport coverage is not guaranteed.",
      listSports: async (window) => {
        fallbackWindow = window
        return [{
          active: true,
          group: "All sports",
          has_outrights: false,
          key: "2026-07-16",
          title: "2026-07-16",
        }]
      },
      listEvents: async () => [{
        idEvent: "fallback-event",
        strSport: "Basketball",
        strLeague: "FIBA World Cup",
        intRound: "Final",
        strHomeTeam: "USA",
        strAwayTeam: "Serbia",
        strTimestamp: "2026-07-18T12:00:00Z",
        strStatus: "NS",
      }],
    }
    const source = createFeaturedMatchSource({ primary, fallback })

    const result = await source.load(fixedNow)

    expect(fallbackWindow).toEqual({
      from: "2026-07-16T10:00:00Z",
      to: "2026-08-15T10:00:00Z",
    })
    expect(result.candidates.map((candidate) => candidate.id)).toEqual(["fallback-event"])
    expect(result.candidates[0]?.scheduleKey).toBe("basketball_sportsdb")
    expect(result.coverage).toMatchObject({
      source: "TheSportsDB",
      fallback: true,
      complete: false,
      selectionScope: "observed_events",
      eventsNormalized: 1,
    })
    expect(result.coverage.limitation).toContain("Fallback pages are bounded; full cross-sport coverage is not guaranteed.")
  })
})
