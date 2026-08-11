import type { ServerForecastRequest } from "./server-forecast-request"

export type SportProfileId =
  | "football"
  | "basketball"
  | "american-football"
  | "american-football-other"
  | "nfl-preseason"
  | "tennis"
  | "hockey"
  | "baseball"
  | "cricket-t20"
  | "cricket-odi"
  | "cricket-test"
  | "mma"
  | "boxing"
  | "esports-cs2"
  | "esports-dota2"
  | "esports-lol"
  | "esports-valorant"
  | "rugby"
  | "volleyball"
  | "handball"
  | "aussie-rules"
  | "lacrosse"

export type VerifiedSportFactConfirmation = "official" | "multi_source" | "single_reliable" | "unconfirmed"
export type VerifiedSportFactSourceClass = "official" | "league" | "major_media" | "beat_reporter" | "other"

/** A source fact can become a feature only after this common verification boundary. */
export interface VerifiedSportFact {
  id: string
  sport: string
  eventId: string
  subjectType: "team" | "player" | "coach" | "venue" | "event"
  subjectId?: string
  subjectName: string
  type: string
  value: unknown
  effectiveAt?: string
  publishedAt?: string
  confidence: number
  confirmation: VerifiedSportFactConfirmation
  sourceClass: VerifiedSportFactSourceClass
  sourceUrl?: string
  /** Unconfirmed search leads never become numerical model inputs. */
  usableForModel: boolean
}

/**
 * One verification boundary for every sport. A search lead can be displayed as
 * context later, but it cannot become a numerical feature before it is
 * confirmed by an approved source policy.
 */
export function verifiedSportFact(
  fact: Omit<VerifiedSportFact, "usableForModel"> & { usableForModel?: boolean },
): VerifiedSportFact {
  return {
    ...fact,
    usableForModel: fact.confirmation !== "unconfirmed" && fact.usableForModel === true,
  }
}

export function isModelUsableFact(fact: VerifiedSportFact): boolean {
  return fact.confirmation !== "unconfirmed" && fact.usableForModel
}

export interface FeatureValue<T = number> {
  value?: T
  available: boolean
  confidence: number
  evidenceIds: string[]
}

export function unavailableFeature<T = number>(): FeatureValue<T> {
  return { available: false, confidence: 0, evidenceIds: [] }
}

export interface SportContextCollector {
  id: string
  sourceClasses: readonly VerifiedSportFactSourceClass[]
}

export interface SportFeatureBuilder {
  id: string
  /** Features that the current server model can actually consume. */
  featureNames: readonly string[]
  /** Documented model roadmap; these never receive invented numeric values. */
  plannedFeatureNames?: readonly string[]
}

export interface SportForecastModelRegistration {
  id: string
  modelVersion: string
  /** Individual sports must fail closed when player/fighter data is absent. */
  requiresSpecializedData: boolean
}

export interface SportCalibrationProfile {
  id: string
  minimumSettledForecasts: number
}

export interface SportPresentationProfile {
  id: string
  supportsDraw: boolean
}

export interface SportFollowUpProfile {
  id:
    | "football"
    | "american-football"
    | "tennis"
    | "basketball"
    | "hockey"
    | "baseball"
    | "cricket"
    | "combat"
    | "esports"
    | "rugby"
    | "volleyball"
    | "handball"
}

export interface SportProfile {
  id: SportProfileId
  aliases: readonly string[]
  sportKeys: readonly string[]
  collector: SportContextCollector
  featureBuilder: SportFeatureBuilder
  forecastModel: SportForecastModelRegistration
  calibrationProfile: SportCalibrationProfile
  presentationProfile: SportPresentationProfile
  followUpProfile: SportFollowUpProfile
  /** Keeps `unavailable` distinct from a real zero-valued feature. */
  featureAvailability: { unavailable: typeof unavailableFeature }
  teamSport: boolean
  dataSources: readonly string[]
  productionStatus: "production" | "specialized-baseline" | "blocked-no-approved-data"
  featured: boolean
}

const noSpecializedDataCollector: SportContextCollector = {
  id: "verified-sport-context",
  sourceClasses: ["official", "league", "major_media", "beat_reporter", "other"],
}

function profile(
  id: SportProfileId,
  options: Pick<SportProfile, "aliases" | "sportKeys" | "teamSport"> & {
    features: readonly string[]
    plannedFeatures?: readonly string[]
    dataSources: readonly string[]
    modelId: string
    modelVersion: string
    requiresSpecializedData?: boolean
    supportsDraw?: boolean
    followUps?: SportFollowUpProfile["id"]
    productionStatus: SportProfile["productionStatus"]
    featured?: boolean
  },
): SportProfile {
  return {
    id,
    aliases: options.aliases,
    sportKeys: options.sportKeys,
    collector: noSpecializedDataCollector,
    featureBuilder: {
      id: `${id}-features`,
      featureNames: options.features,
      ...(options.plannedFeatures ? { plannedFeatureNames: options.plannedFeatures } : {}),
    },
    forecastModel: { id: options.modelId, modelVersion: options.modelVersion, requiresSpecializedData: options.requiresSpecializedData ?? false },
    calibrationProfile: { id: `${id}-calibration`, minimumSettledForecasts: 100 },
    presentationProfile: { id: `${id}-presentation`, supportsDraw: options.supportsDraw ?? false },
    followUpProfile: { id: options.followUps ?? "football" },
    featureAvailability: { unavailable: unavailableFeature },
    teamSport: options.teamSport,
    dataSources: options.dataSources,
    productionStatus: options.productionStatus,
    featured: options.featured ?? options.productionStatus !== "blocked-no-approved-data",
  }
}

const PROFILES: Record<SportProfileId, SportProfile> = {
  football: profile("football", {
    aliases: ["soccer", "football"], sportKeys: ["soccer_", "sportsdb_soccer"], teamSport: true, supportsDraw: true, followUps: "football",
    modelId: "football-poisson-dixon-coles", modelVersion: "AiCarry Statistical Football Model v3", productionStatus: "production", dataSources: ["API-Football", "TheSportsDB"], features: ["team-strength", "attack", "defence", "home-away", "form"],
    plannedFeatures: ["availability", "rest", "competition-context"],
  }),
  basketball: profile("basketball", {
    aliases: ["basketball"], sportKeys: ["basketball_"], teamSport: true, followUps: "basketball",
    modelId: "basketball-margin", modelVersion: "AiCarry Basketball Margin Model v1", productionStatus: "specialized-baseline", dataSources: ["TheSportsDB"], features: ["opponent-adjusted margin", "scoring-for", "scoring-against", "recent-form", "home-court"],
    plannedFeatures: ["offence", "defence", "pace", "rest", "back-to-back", "lineup"],
  }),
  "american-football": profile("american-football", {
    aliases: ["nfl"], sportKeys: ["americanfootball_nfl"], teamSport: true, followUps: "american-football",
    modelId: "nfl-regular-margin", modelVersion: "AiCarry NFL Regular Margin Model v1", productionStatus: "specialized-baseline", dataSources: ["TheSportsDB"], features: ["scoring-margin", "scoring-for", "scoring-against", "recent-form", "home-field"],
    plannedFeatures: ["qb", "offence", "defence", "injuries", "rest", "weather", "roster"],
  }),
  "american-football-other": profile("american-football-other", {
    aliases: ["american football"], sportKeys: ["americanfootball_"], teamSport: true, followUps: "american-football",
    modelId: "american-football-league-model", modelVersion: "unavailable", productionStatus: "blocked-no-approved-data", featured: false, requiresSpecializedData: true, dataSources: [], features: [],
    plannedFeatures: ["league-specific-team-strength", "offence", "defence", "quarterback", "roster", "rest", "home-field"],
  }),
  "nfl-preseason": profile("nfl-preseason", {
    aliases: ["nfl preseason", "american football preseason"], sportKeys: ["americanfootball_nfl_preseason"], teamSport: true, followUps: "american-football",
    modelId: "nfl-preseason-signals", modelVersion: "AiCarry NFL Preseason Model v2", productionStatus: "production", dataSources: ["TheSportsDB", "Brave Search", "optional CARRY_NFL_PRESEASON_CONTEXT_URL"], features: ["verified NFL preseason signals", "home-field"],
    plannedFeatures: ["qb-rotation", "projected-snaps", "depth-chart", "injuries", "coach-tendency", "roster", "previous-season", "preseason-form", "rest"],
  }),
  tennis: profile("tennis", {
    aliases: ["tennis"], sportKeys: ["tennis_"], teamSport: false, requiresSpecializedData: true, followUps: "tennis",
    modelId: "tennis-player-model", modelVersion: "AiCarry Tennis Player Model v1", productionStatus: "blocked-no-approved-data", featured: false, dataSources: ["optional CARRY_TENNIS_CONTEXT_URL"], features: ["player-elo", "surface-elo", "serve", "return", "opponent-adjusted-form", "fatigue", "availability"],
  }),
  hockey: profile("hockey", {
    aliases: ["ice hockey", "hockey"], sportKeys: ["icehockey_", "hockey_"], teamSport: true,
    modelId: "hockey-goal-distribution", modelVersion: "AiCarry Hockey Goal Distribution Model v1", productionStatus: "specialized-baseline", followUps: "hockey", dataSources: ["TheSportsDB"], features: ["goal-rate", "goals-against", "recent-form", "home-ice", "goal-distribution"],
    plannedFeatures: ["xg-5v5", "goalie", "power-play", "penalty-kill", "rest", "travel", "injuries"],
  }),
  baseball: profile("baseball", {
    aliases: ["baseball"], sportKeys: ["baseball_"], teamSport: true,
    modelId: "baseball-run-distribution", modelVersion: "AiCarry Baseball Run Distribution Model v1", productionStatus: "specialized-baseline", followUps: "baseball", dataSources: ["TheSportsDB"], features: ["run-rate", "runs-against", "recent-form", "home-field", "run-distribution"],
    plannedFeatures: ["starting-pitcher", "bullpen", "batting", "platoon", "lineup", "park", "weather", "travel"],
  }),
  "cricket-t20": profile("cricket-t20", {
    aliases: ["cricket t20", "twenty20"], sportKeys: ["cricket_t20", "cricket_international_t20", "cricket_big_bash", "cricket_ipl", "cricket_caribbean_premier_league", "cricket_the_hundred"], teamSport: true, followUps: "cricket",
    modelId: "cricket-t20-form", modelVersion: "AiCarry Cricket T20 Form Model v1", productionStatus: "specialized-baseline", dataSources: ["TheSportsDB"], features: ["format-specific form", "home-field"],
    plannedFeatures: ["batting", "bowling", "venue", "lineup", "pitch", "toss", "rest"],
  }),
  "cricket-odi": profile("cricket-odi", {
    aliases: ["cricket odi", "one day international"], sportKeys: ["cricket_odi", "cricket_one_day"], teamSport: true, followUps: "cricket",
    modelId: "cricket-odi-form", modelVersion: "AiCarry Cricket ODI Form Model v1", productionStatus: "specialized-baseline", dataSources: ["TheSportsDB"], features: ["format-specific form", "home-field"],
    plannedFeatures: ["batting", "bowling", "venue", "lineup", "pitch", "toss", "rest"],
  }),
  "cricket-test": profile("cricket-test", {
    aliases: ["test cricket", "cricket test"], sportKeys: ["cricket_test"], teamSport: true, supportsDraw: true, followUps: "cricket",
    modelId: "cricket-test-outcome", modelVersion: "AiCarry Cricket Test Outcome Model v1", productionStatus: "specialized-baseline", dataSources: ["TheSportsDB"], features: ["format-specific form", "observed draw rate", "home-field"],
    plannedFeatures: ["batting", "bowling", "venue", "lineup", "pitch", "toss", "rest"],
  }),
  mma: profile("mma", {
    aliases: ["mma"], sportKeys: ["mma_"], teamSport: false, requiresSpecializedData: true,
    modelId: "mma-fighter-model", modelVersion: "unavailable", productionStatus: "blocked-no-approved-data", featured: false, followUps: "combat", dataSources: [], features: [],
    plannedFeatures: ["fighter-rating", "opponent-adjusted-record", "age", "reach", "striking", "grappling", "activity", "weight-class"],
  }),
  boxing: profile("boxing", {
    aliases: ["boxing"], sportKeys: ["boxing_"], teamSport: false, requiresSpecializedData: true,
    modelId: "boxing-fighter-model", modelVersion: "unavailable", productionStatus: "blocked-no-approved-data", featured: false, followUps: "combat", dataSources: [], features: [],
    plannedFeatures: ["fighter-rating", "opponent-adjusted-record", "age", "reach", "stance", "activity", "weight-class"],
  }),
  "esports-cs2": profile("esports-cs2", {
    aliases: ["cs2", "counter-strike"], sportKeys: ["esports_cs2", "esports_counter_strike"], teamSport: true,
    modelId: "esports-series-form", modelVersion: "AiCarry Esports Series Form Model v1", productionStatus: "specialized-baseline", featured: false, followUps: "esports", dataSources: ["PandaScore"], features: ["recent-series-form"],
    plannedFeatures: ["team-rating", "player-rating", "roster", "map-pool", "veto", "series-format", "lan-online"],
  }),
  "esports-dota2": profile("esports-dota2", {
    aliases: ["dota 2", "dota2"], sportKeys: ["esports_dota2", "esports_dota"], teamSport: true,
    modelId: "esports-series-form", modelVersion: "AiCarry Esports Series Form Model v1", productionStatus: "specialized-baseline", featured: false, followUps: "esports", dataSources: ["PandaScore"], features: ["recent-series-form"],
    plannedFeatures: ["team-rating", "roster", "patch", "draft", "objectives", "series-format"],
  }),
  "esports-lol": profile("esports-lol", {
    aliases: ["league of legends", "lol"], sportKeys: ["esports_lol", "esports_league_of_legends"], teamSport: true,
    modelId: "esports-series-form", modelVersion: "AiCarry Esports Series Form Model v1", productionStatus: "specialized-baseline", featured: false, followUps: "esports", dataSources: ["PandaScore"], features: ["recent-series-form"],
    plannedFeatures: ["team-rating", "roster", "patch", "draft", "side", "objectives", "series-format"],
  }),
  "esports-valorant": profile("esports-valorant", {
    aliases: ["valorant"], sportKeys: ["esports_valorant"], teamSport: true, followUps: "esports",
    modelId: "esports-series-form", modelVersion: "AiCarry Esports Series Form Model v1", productionStatus: "specialized-baseline", featured: false, dataSources: ["PandaScore"], features: ["recent-series-form"],
    plannedFeatures: ["team-rating", "player-rating", "roster", "map-pool", "veto", "patch", "series-format"],
  }),
  rugby: profile("rugby", {
    aliases: ["rugby", "rugby union", "rugby league"], sportKeys: ["rugbyunion_", "rugbyleague_", "rugby_"], teamSport: true, followUps: "rugby",
    modelId: "rugby-margin", modelVersion: "AiCarry Rugby Margin Model v1", productionStatus: "specialized-baseline", dataSources: ["TheSportsDB"], features: ["scoring-margin", "recent-form", "home-field"],
    plannedFeatures: ["lineup", "rest", "travel", "weather"],
  }),
  volleyball: profile("volleyball", {
    aliases: ["volleyball"], sportKeys: ["volleyball_"], teamSport: true, followUps: "volleyball",
    modelId: "volleyball-set", modelVersion: "AiCarry Volleyball Set Model v1", productionStatus: "specialized-baseline", dataSources: ["TheSportsDB"], features: ["set-margin", "recent-form", "home-court"],
    plannedFeatures: ["lineup", "serve-efficiency", "reception-efficiency", "rest"],
  }),
  handball: profile("handball", {
    aliases: ["handball"], sportKeys: ["handball_"], teamSport: true, supportsDraw: true, followUps: "handball",
    modelId: "handball-goal", modelVersion: "AiCarry Handball Goal Model v1", productionStatus: "specialized-baseline", dataSources: ["TheSportsDB"], features: ["goal-margin", "recent-form", "home-court"],
    plannedFeatures: ["lineup", "goalkeeper", "rest", "travel"],
  }),
  "aussie-rules": profile("aussie-rules", {
    aliases: ["aussie rules", "australian football"], sportKeys: ["aussierules_"], teamSport: true,
    modelId: "aussie-rules-league-model", modelVersion: "unavailable", productionStatus: "blocked-no-approved-data", featured: false, requiresSpecializedData: true, dataSources: [], features: [],
    plannedFeatures: ["league-specific-rating", "scoring", "venue", "lineup", "rest"],
  }),
  lacrosse: profile("lacrosse", {
    aliases: ["lacrosse"], sportKeys: ["lacrosse_"], teamSport: true,
    modelId: "lacrosse-goal-model", modelVersion: "unavailable", productionStatus: "blocked-no-approved-data", featured: false, requiresSpecializedData: true, dataSources: [], features: [],
    plannedFeatures: ["team-rating", "attack", "defence", "goalie", "lineup", "rest"],
  }),
}

function normalized(value: string | undefined): string {
  return (value ?? "").trim().toLocaleLowerCase("en")
}

function hasPrefix(key: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => key === prefix || key.startsWith(prefix))
}

function isNflPreseason(request: Pick<ServerForecastRequest, "sportKey" | "tournament">): boolean {
  return /preseason/iu.test(`${request.sportKey} ${request.tournament ?? ""}`)
}

/** Resolves only server-confirmed sport metadata; it never guesses from user prose. */
export class SportProfileRegistry {
  readonly profiles = PROFILES

  resolveOrNull(request: Pick<ServerForecastRequest, "sport" | "sportKey" | "tournament">): SportProfile | null {
    const key = normalized(request.sportKey)
    const confirmedSport = normalized(request.sport)
    if (hasPrefix(key, PROFILES["esports-cs2"].sportKeys)) return PROFILES["esports-cs2"]
    if (hasPrefix(key, PROFILES["esports-dota2"].sportKeys)) return PROFILES["esports-dota2"]
    if (hasPrefix(key, PROFILES["esports-lol"].sportKeys)) return PROFILES["esports-lol"]
    if (hasPrefix(key, PROFILES["esports-valorant"].sportKeys)) return PROFILES["esports-valorant"]
    if (hasPrefix(key, PROFILES.football.sportKeys)) return PROFILES.football
    if (hasPrefix(key, PROFILES.basketball.sportKeys)) return PROFILES.basketball
    if (hasPrefix(key, PROFILES["american-football"].sportKeys)) {
      return isNflPreseason(request) ? PROFILES["nfl-preseason"] : PROFILES["american-football"]
    }
    if (hasPrefix(key, PROFILES["american-football-other"].sportKeys)) return PROFILES["american-football-other"]
    if (hasPrefix(key, PROFILES.tennis.sportKeys)) return PROFILES.tennis
    if (hasPrefix(key, PROFILES.hockey.sportKeys)) return PROFILES.hockey
    if (hasPrefix(key, PROFILES.baseball.sportKeys)) return PROFILES.baseball
    if (hasPrefix(key, PROFILES["cricket-t20"].sportKeys) || /\bt20\b|twenty20|big bash|\bipl\b/iu.test(`${key} ${request.tournament ?? ""}`)) return PROFILES["cricket-t20"]
    if (hasPrefix(key, PROFILES["cricket-odi"].sportKeys) || /\bodi\b|one[ -]?day/iu.test(`${key} ${request.tournament ?? ""}`)) return PROFILES["cricket-odi"]
    if (hasPrefix(key, PROFILES["cricket-test"].sportKeys) || /\btest\b/iu.test(`${key} ${request.tournament ?? ""}`)) return PROFILES["cricket-test"]
    if (hasPrefix(key, PROFILES.mma.sportKeys)) return PROFILES.mma
    if (hasPrefix(key, PROFILES.boxing.sportKeys)) return PROFILES.boxing
    if (hasPrefix(key, PROFILES.rugby.sportKeys)) return PROFILES.rugby
    if (hasPrefix(key, PROFILES.volleyball.sportKeys)) return PROFILES.volleyball
    if (hasPrefix(key, PROFILES.handball.sportKeys)) return PROFILES.handball
    if (hasPrefix(key, PROFILES["aussie-rules"].sportKeys)) return PROFILES["aussie-rules"]
    if (hasPrefix(key, PROFILES.lacrosse.sportKeys)) return PROFILES.lacrosse
    // `sport` is copied from the server-confirmed event. These are exact
    // aliases, not keyword guesses from the user's prose.
    if (PROFILES["american-football"].aliases.includes(confirmedSport)) {
      return isNflPreseason(request) ? PROFILES["nfl-preseason"] : PROFILES["american-football"]
    }
    const exactAliasProfile = Object.values(PROFILES).find((profile) => profile.aliases.includes(confirmedSport))
    if (exactAliasProfile) return exactAliasProfile
    return null
  }

  resolve(request: Pick<ServerForecastRequest, "sport" | "sportKey" | "tournament">): SportProfile {
    const resolved = this.resolveOrNull(request)
    if (!resolved) throw new Error(`unsupported_sport_key:${normalized(request.sportKey) || normalized(request.sport) || "unknown"}`)
    return resolved
  }

  canFeature(request: Pick<ServerForecastRequest, "sport" | "sportKey" | "tournament">): boolean {
    return this.resolveOrNull(request)?.featured === true
  }
}

export const sportRegistry = new SportProfileRegistry()
