import { describe, expect, it } from "vitest"
import { sportRegistry, verifiedSportFact } from "./sport-profiles"

const event = (sport: string, sportKey: string, tournament = "") => ({
  eventId: `${sportKey}-event`,
  sport,
  sportKey,
  tournament,
  home: "Home",
  away: "Away",
  startTime: "2031-08-19T12:00:00Z",
})

describe("sport profile registry", () => {
  it("resolves confirmed sports without route-level keyword guessing", () => {
    expect(sportRegistry.resolve(event("Soccer", "soccer_epl")).id).toBe("football")
    expect(sportRegistry.resolve(event("Basketball", "basketball_wnba")).id).toBe("basketball")
    expect(sportRegistry.resolve(event("American Football", "americanfootball_nfl")).id).toBe("american-football")
    expect(sportRegistry.resolve(event("American Football", "americanfootball_nfl_preseason", "NFL Preseason")).id).toBe("nfl-preseason")
    expect(sportRegistry.resolve(event("American Football", "americanfootball_ncaaf")).id).toBe("american-football-other")
    expect(sportRegistry.resolve(event("Tennis", "tennis_wta")).id).toBe("tennis")
    expect(sportRegistry.resolve(event("Ice Hockey", "icehockey_nhl")).id).toBe("hockey")
    expect(sportRegistry.resolve(event("Baseball", "baseball_mlb")).id).toBe("baseball")
    expect(sportRegistry.resolve(event("MMA", "mma_ufc")).id).toBe("mma")
    expect(sportRegistry.resolve(event("Esports", "esports_cs2")).id).toBe("esports-cs2")
    expect(sportRegistry.resolve(event("Esports", "esports_dota2")).id).toBe("esports-dota2")
    expect(sportRegistry.resolve(event("Esports", "esports_lol")).id).toBe("esports-lol")
    expect(sportRegistry.resolve(event("Esports", "esports_valorant")).id).toBe("esports-valorant")
    expect(sportRegistry.resolve(event("Cricket", "cricket_t20")).id).toBe("cricket-t20")
    expect(sportRegistry.resolve(event("Cricket", "cricket_caribbean_premier_league", "CPLT20")).id).toBe("cricket-t20")
    expect(sportRegistry.resolve(event("Cricket", "cricket_the_hundred_womens", "The Hundred - Women's")).id).toBe("cricket-t20")
    expect(sportRegistry.resolve(event("Cricket", "cricket_odi")).id).toBe("cricket-odi")
    expect(sportRegistry.resolve(event("Cricket", "cricket_test_match")).id).toBe("cricket-test")
    expect(sportRegistry.resolve(event("Rugby Union", "rugbyunion_six_nations")).id).toBe("rugby")
    expect(sportRegistry.resolve(event("Volleyball", "volleyball_fivb_world_championship")).id).toBe("volleyball")
    expect(sportRegistry.resolve(event("Handball", "handball_bundesliga")).id).toBe("handball")
  })

  it("fails closed for unknown confirmed sport keys instead of routing to a generic model", () => {
    expect(() => sportRegistry.resolve(event("Motorsport", "motorsport_formula_one"))).toThrow("unsupported_sport_key")
    expect(sportRegistry.resolveOrNull(event("Motorsport", "motorsport_formula_one"))).toBeNull()
  })

  it("only exposes profiles with an implemented production forecast to featured selection", () => {
    expect(sportRegistry.canFeature(event("Basketball", "basketball_wnba"))).toBe(true)
    expect(sportRegistry.canFeature(event("American Football", "americanfootball_ncaaf"))).toBe(false)
    expect(sportRegistry.resolve(event("Aussie Rules", "aussierules_afl")).id).toBe("aussie-rules")
    expect(sportRegistry.resolve(event("Lacrosse", "lacrosse_pll")).id).toBe("lacrosse")
    expect(sportRegistry.canFeature(event("Aussie Rules", "aussierules_aflw"))).toBe(false)
    expect(sportRegistry.canFeature(event("Lacrosse", "lacrosse_pll"))).toBe(false)
    expect(sportRegistry.canFeature(event("MMA", "mma_ufc"))).toBe(false)
    expect(sportRegistry.canFeature(event("Esports", "esports_cs2"))).toBe(false)
  })

  it("maps every declared family to an explicit model contract", () => {
    const mappings = [
      ["soccer_epl", "football-poisson-dixon-coles"],
      ["basketball_nba", "basketball-margin"],
      ["americanfootball_nfl", "nfl-regular-margin"],
      ["americanfootball_nfl_preseason", "nfl-preseason-signals"],
      ["icehockey_nhl", "hockey-goal-distribution"],
      ["baseball_mlb", "baseball-run-distribution"],
      ["tennis_atp", "tennis-player-model"],
      ["cricket_t20", "cricket-t20-form"],
      ["cricket_odi", "cricket-odi-form"],
      ["cricket_test_match", "cricket-test-outcome"],
      ["mma_mixed_martial_arts", "mma-fighter-model"],
      ["boxing_boxing", "boxing-fighter-model"],
      ["esports_cs2", "esports-series-form"],
      ["esports_dota2", "esports-series-form"],
      ["esports_lol", "esports-series-form"],
      ["esports_valorant", "esports-series-form"],
    ] as const

    for (const [sportKey, modelId] of mappings) {
      expect(sportRegistry.resolve(event("server-confirmed", sportKey)).forecastModel.id).toBe(modelId)
    }
  })

  it("keeps unavailable as distinct from a measured zero feature", () => {
    const profile = sportRegistry.resolve(event("Tennis", "tennis_wta"))
    expect(profile.featureAvailability.unavailable()).toEqual({
      available: false,
      confidence: 0,
      evidenceIds: [],
    })
  })

  it("never promotes an unconfirmed discovery fact into a numerical model input", () => {
    expect(verifiedSportFact({
      id: "lead-1",
      sport: "american-football",
      eventId: "nfl-event",
      subjectType: "player",
      subjectName: "Quarterback",
      type: "availability",
      value: "will not play",
      confidence: 0.4,
      confirmation: "unconfirmed",
      sourceClass: "other",
      usableForModel: true,
    }).usableForModel).toBe(false)
  })

  it("provides sport-aware follow-up topics", () => {
    expect(sportRegistry.resolve(event("American Football", "americanfootball_nfl")).followUpProfile.id).toBe("american-football")
    expect(sportRegistry.resolve(event("Tennis", "tennis_wta")).followUpProfile.id).toBe("tennis")
    expect(sportRegistry.resolve(event("Basketball", "basketball_wnba")).followUpProfile.id).toBe("basketball")
  })
})
