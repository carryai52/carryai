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
    expect(sportRegistry.resolve(event("Tennis", "tennis_wta")).id).toBe("tennis")
    expect(sportRegistry.resolve(event("Ice Hockey", "icehockey_nhl")).id).toBe("hockey")
    expect(sportRegistry.resolve(event("Baseball", "baseball_mlb")).id).toBe("baseball")
    expect(sportRegistry.resolve(event("MMA", "mma_ufc")).id).toBe("mma")
    expect(sportRegistry.resolve(event("Esports", "esports_cs2")).id).toBe("esports-cs2")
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
