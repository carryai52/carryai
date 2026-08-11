import { describe, expect, it } from "vitest"
import {
  buildFeaturedMatchCopy,
  featuredMatchQueryDates,
  normalizeOddsApiFeaturedEvent,
  normalizeTheSportsDbFeaturedEvent,
  selectFeaturedMatch,
  type FeaturedMatchCandidate,
} from "./featured-match"

describe("featured match", () => {
  it("selects the highest-ranked observed upcoming team match inside the next 30 days", () => {
    const candidates: FeaturedMatchCandidate[] = [
      {
        id: "nba-regular",
        sport: "Basketball",
        tournament: "NBA",
        stage: "Regular Season",
        home: "Los Angeles Lakers",
        away: "Boston Celtics",
        startTime: "2026-07-17T18:00:00Z",
        status: "NS",
      },
      {
        id: "world-cup-final",
        sport: "Soccer",
        tournament: "FIFA World Cup",
        stage: "Final",
        home: "Argentina",
        away: "Spain",
        startTime: "2026-07-25T18:00:00Z",
        status: "NS",
      },
      {
        id: "outside-window",
        sport: "American Football",
        tournament: "NFL",
        stage: "Super Bowl",
        home: "Kansas City Chiefs",
        away: "Philadelphia Eagles",
        startTime: "2026-08-20T18:00:00Z",
        status: "NS",
      },
    ]

    expect(selectFeaturedMatch(candidates, new Date("2026-07-16T10:00:00Z"))?.id).toBe("world-cup-final")
  })

  it("does not let bookmaker odds influence the observed-event ranking", () => {
    const final: FeaturedMatchCandidate = {
      id: "final",
      sport: "Basketball",
      tournament: "FIBA World Cup",
      stage: "Final",
      home: "USA",
      away: "Serbia",
      startTime: "2026-07-20T18:00:00Z",
      status: "NS",
    }
    const regular: FeaturedMatchCandidate = {
      id: "regular",
      sport: "Soccer",
      tournament: "Premier League",
      stage: "Regular Season",
      home: "Team A",
      away: "Team B",
      startTime: "2026-07-17T18:00:00Z",
      status: "NS",
    }
    const withMarketNoise = [
      { ...regular, bookmakerOdds: { home: 1.01, away: 50 } },
      { ...final, bookmakerOdds: { home: 50, away: 1.01 } },
    ]

    expect(selectFeaturedMatch(withMarketNoise, new Date("2026-07-16T10:00:00Z"))?.id).toBe("final")
  })

  it("moves to the next event when the previous match is finished or has exceeded its expected duration", () => {
    const candidates: FeaturedMatchCandidate[] = [
      {
        id: "finished-final",
        sport: "Soccer",
        tournament: "FIFA World Cup",
        stage: "Final",
        home: "Argentina",
        away: "Spain",
        startTime: "2026-07-16T12:00:00Z",
        status: "FT",
      },
      {
        id: "next-final",
        sport: "Basketball",
        tournament: "FIBA World Cup",
        stage: "Final",
        home: "USA",
        away: "Serbia",
        startTime: "2026-07-18T12:00:00Z",
        status: "NS",
      },
    ]

    expect(selectFeaturedMatch(candidates, new Date("2026-07-16T15:00:00Z"))?.id).toBe("next-final")
    expect(selectFeaturedMatch([{ ...candidates[0], status: "NS" }, candidates[1]], new Date("2026-07-16T16:00:01Z"))?.id).toBe("next-final")
  })

  it("keeps an explicitly live match eligible until a terminal status arrives", () => {
    const live: FeaturedMatchCandidate = {
      id: "live-final",
      sport: "Soccer",
      tournament: "FIFA World Cup",
      stage: "Final",
      home: "Argentina",
      away: "Spain",
      startTime: "2026-07-16T08:00:00Z",
      status: "In Progress",
    }
    const next: FeaturedMatchCandidate = {
      id: "next-match",
      sport: "Soccer",
      tournament: "FIFA World Cup",
      stage: "Semi-final",
      home: "France",
      away: "Brazil",
      startTime: "2026-07-18T12:00:00Z",
      status: "NS",
    }

    expect(selectFeaturedMatch([live, next], new Date("2026-07-16T12:00:00Z"))?.id).toBe("live-final")
    expect(selectFeaturedMatch([{ ...live, status: "FT" }, next], new Date("2026-07-16T12:00:00Z"))?.id).toBe("next-match")
  })

  it("does not keep a stale live flag after the sport-specific maximum live window", () => {
    const staleLive: FeaturedMatchCandidate = {
      id: "stale-live",
      sport: "Soccer",
      tournament: "FIFA World Cup",
      stage: "Final",
      home: "Argentina",
      away: "Spain",
      startTime: "2026-07-16T08:00:00Z",
      status: "In Progress",
    }
    const next: FeaturedMatchCandidate = {
      id: "next",
      sport: "Basketball",
      tournament: "FIBA World Cup",
      stage: "Final",
      home: "USA",
      away: "Serbia",
      startTime: "2026-07-18T12:00:00Z",
      status: "NS",
    }

    expect(selectFeaturedMatch([staleLive, next], new Date("2026-07-16T14:00:01Z"))?.id).toBe("next")
  })

  it("uses participant prominence when tournament and stage are otherwise equal", () => {
    const generic: FeaturedMatchCandidate = {
      id: "generic",
      sport: "Soccer",
      tournament: "Premier League",
      stage: "Regular Season",
      home: "Team A",
      away: "Team B",
      startTime: "2026-07-17T12:00:00Z",
      status: "NS",
    }
    const rivalry: FeaturedMatchCandidate = {
      ...generic,
      id: "rivalry",
      home: "Manchester United",
      away: "Liverpool",
      startTime: "2026-07-18T12:00:00Z",
    }

    expect(selectFeaturedMatch([generic, rivalry], new Date("2026-07-16T10:00:00Z"))?.id).toBe("rivalry")
  })

  it("localizes the featured World Cup question without an instructional prompt tail", () => {
    const match = normalizeTheSportsDbFeaturedEvent({
      idEvent: "event-1",
      strSport: "Soccer",
      strLeague: "FIFA World Cup",
      strHomeTeam: "Spain",
      strAwayTeam: "Argentina",
      strTimestamp: "2026-07-20T00:00:00Z",
      strStatus: "NS",
    })

    expect(match).toMatchObject({
      id: "event-1",
      sport: "Soccer",
      tournament: "FIFA World Cup",
      home: "Spain",
      away: "Argentina",
      scheduleKey: "sportsdb_soccer",
    })
    const copy = buildFeaturedMatchCopy(match!, "ru", "20 июля 2026 г., 05:00 (UTC+05:00)")
    expect(copy).toEqual({
      label: "Кто выиграет «Чемпионат мира»: Испания — Аргентина?",
      prompt: "Кто выиграет «Чемпионат мира»: Испания или Аргентина? Матч начнётся 20 июля 2026 г., 05:00 (UTC+05:00).",
    })
  })

  it("normalizes a price-free The Odds API event with its cross-sport competition metadata", () => {
    expect(normalizeOddsApiFeaturedEvent({
      id: "odds-event-1",
      sport_key: "basketball_nba",
      sport_title: "NBA",
      commence_time: "2026-07-18T12:00:00Z",
      home_team: "Los Angeles Lakers",
      away_team: "Boston Celtics",
    }, {
      group: "Basketball",
      key: "basketball_nba",
      title: "NBA",
    })).toEqual({
      away: "Boston Celtics",
      home: "Los Angeles Lakers",
      id: "odds-event-1",
      sport: "Basketball",
      stage: null,
      startTime: "2026-07-18T12:00:00.000Z",
      status: null,
      tournament: "NBA",
      scheduleKey: "basketball_nba",
    })
  })

  it("requests exactly today through day 30", () => {
    const dates = featuredMatchQueryDates("2026-07-16")
    expect(dates).toHaveLength(31)
    expect(dates[0]).toBe("2026-07-16")
    expect(dates[30]).toBe("2026-08-15")
  })
})
