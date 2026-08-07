import type { ServerForecastRequest } from "./server-forecast-request"

export type SportProfileId =
  | "football"
  | "basketball"
  | "american-football"
  | "nfl-preseason"
  | "tennis"
  | "hockey"
  | "baseball"
  | "cricket"
  | "mma"
  | "boxing"
  | "esports-cs2"
  | "esports-dota2"
  | "esports-lol"
  | "team-baseline"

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

export interface SportForecastModel {
  id: string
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
  id: "football" | "american-football" | "tennis" | "basketball" | "generic"
}

export interface SportProfile {
  id: SportProfileId
  aliases: readonly string[]
  sportKeys: readonly string[]
  collector: SportContextCollector
  featureBuilder: SportFeatureBuilder
  forecastModel: SportForecastModel
  calibrationProfile: SportCalibrationProfile
  presentationProfile: SportPresentationProfile
  followUpProfile: SportFollowUpProfile
  /** Keeps `unavailable` distinct from a real zero-valued feature. */
  featureAvailability: { unavailable: typeof unavailableFeature }
  teamSport: boolean
  dataSources: readonly string[]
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
    requiresSpecializedData?: boolean
    supportsDraw?: boolean
    followUps?: SportFollowUpProfile["id"]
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
    forecastModel: { id: options.modelId, requiresSpecializedData: options.requiresSpecializedData ?? false },
    calibrationProfile: { id: `${id}-calibration`, minimumSettledForecasts: 200 },
    presentationProfile: { id: `${id}-presentation`, supportsDraw: options.supportsDraw ?? false },
    followUpProfile: { id: options.followUps ?? "generic" },
    featureAvailability: { unavailable: unavailableFeature },
    teamSport: options.teamSport,
    dataSources: options.dataSources,
  }
}

const PROFILES: Record<SportProfileId, SportProfile> = {
  football: profile("football", {
    aliases: ["soccer", "football"], sportKeys: ["soccer_"], teamSport: true, supportsDraw: true, followUps: "football",
    modelId: "football-poisson-dixon-coles", dataSources: ["API-Football"], features: ["team-strength", "attack", "defence", "home-away", "form"],
    plannedFeatures: ["availability", "rest", "competition-context"],
  }),
  basketball: profile("basketball", {
    aliases: ["basketball"], sportKeys: ["basketball_"], teamSport: true, followUps: "basketball",
    modelId: "basketball-history-baseline", dataSources: ["TheSportsDB"], features: ["team-rating", "home-court"],
    plannedFeatures: ["offence", "defence", "pace", "rest", "back-to-back", "lineup"],
  }),
  "american-football": profile("american-football", {
    aliases: ["american football", "nfl"], sportKeys: ["americanfootball_"], teamSport: true, followUps: "american-football",
    modelId: "nfl-regular-history-baseline", dataSources: ["TheSportsDB"], features: ["team-rating", "home-field"],
    plannedFeatures: ["qb", "offence", "defence", "injuries", "rest", "weather", "roster"],
  }),
  "nfl-preseason": profile("nfl-preseason", {
    aliases: ["nfl preseason", "american football preseason"], sportKeys: ["americanfootball_nfl_preseason"], teamSport: true, followUps: "american-football",
    modelId: "nfl-preseason-signals", dataSources: ["TheSportsDB", "Brave Search", "optional CARRY_NFL_PRESEASON_CONTEXT_URL"], features: ["verified NFL preseason signals", "home-field"],
    plannedFeatures: ["qb-rotation", "projected-snaps", "depth-chart", "injuries", "coach-tendency", "roster", "previous-season", "preseason-form", "rest"],
  }),
  tennis: profile("tennis", {
    aliases: ["tennis"], sportKeys: ["tennis_"], teamSport: false, requiresSpecializedData: true, followUps: "tennis",
    modelId: "tennis-player-model", dataSources: ["optional CARRY_TENNIS_CONTEXT_URL"], features: ["player-elo", "surface-elo", "serve", "return", "opponent-adjusted-form", "fatigue", "availability"],
  }),
  hockey: profile("hockey", {
    aliases: ["ice hockey", "hockey"], sportKeys: ["icehockey_", "hockey_"], teamSport: true,
    modelId: "hockey-history-baseline", dataSources: ["TheSportsDB"], features: ["team-rating", "home-ice"],
    plannedFeatures: ["xg-5v5", "goalie", "power-play", "penalty-kill", "rest", "travel", "injuries"],
  }),
  baseball: profile("baseball", {
    aliases: ["baseball"], sportKeys: ["baseball_"], teamSport: true,
    modelId: "baseball-history-baseline", dataSources: ["TheSportsDB"], features: ["team-rating", "home-field"],
    plannedFeatures: ["starting-pitcher", "bullpen", "batting", "platoon", "lineup", "park", "weather", "travel"],
  }),
  cricket: profile("cricket", {
    aliases: ["cricket"], sportKeys: ["cricket_"], teamSport: true,
    modelId: "team-history-baseline", dataSources: ["TheSportsDB"], features: ["team-rating", "home-field"],
    plannedFeatures: ["recent-form", "venue", "availability"],
  }),
  mma: profile("mma", {
    aliases: ["mma"], sportKeys: ["mma_"], teamSport: false, requiresSpecializedData: true,
    modelId: "mma-fighter-model", dataSources: [], features: [],
    plannedFeatures: ["fighter-rating", "opponent-adjusted-record", "age", "reach", "striking", "grappling", "activity", "weight-class"],
  }),
  boxing: profile("boxing", {
    aliases: ["boxing"], sportKeys: ["boxing_"], teamSport: false, requiresSpecializedData: true,
    modelId: "boxing-fighter-model", dataSources: [], features: [],
    plannedFeatures: ["fighter-rating", "opponent-adjusted-record", "age", "reach", "stance", "activity", "weight-class"],
  }),
  "esports-cs2": profile("esports-cs2", {
    aliases: ["cs2", "counter-strike"], sportKeys: ["esports_cs2", "esports_counter_strike"], teamSport: true,
    modelId: "cs2-map-pool-model", dataSources: [], features: [],
    plannedFeatures: ["team-rating", "player-rating", "roster", "map-pool", "veto", "series-format", "lan-online"],
  }),
  "esports-dota2": profile("esports-dota2", {
    aliases: ["dota 2", "dota2"], sportKeys: ["esports_dota2", "esports_dota"], teamSport: true,
    modelId: "dota-series-model", dataSources: [], features: [],
    plannedFeatures: ["team-rating", "roster", "patch", "draft", "objectives", "series-format"],
  }),
  "esports-lol": profile("esports-lol", {
    aliases: ["league of legends", "lol"], sportKeys: ["esports_lol", "esports_league_of_legends"], teamSport: true,
    modelId: "lol-series-model", dataSources: [], features: [],
    plannedFeatures: ["team-rating", "roster", "patch", "draft", "side", "objectives", "series-format"],
  }),
  "team-baseline": profile("team-baseline", {
    aliases: ["team"], sportKeys: [], teamSport: true,
    modelId: "team-history-baseline", dataSources: ["TheSportsDB"], features: ["team-rating", "home-field"],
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

  resolve(request: Pick<ServerForecastRequest, "sport" | "sportKey" | "tournament">): SportProfile {
    const key = normalized(request.sportKey)
    const confirmedSport = normalized(request.sport)
    if (hasPrefix(key, PROFILES["esports-cs2"].sportKeys)) return PROFILES["esports-cs2"]
    if (hasPrefix(key, PROFILES["esports-dota2"].sportKeys)) return PROFILES["esports-dota2"]
    if (hasPrefix(key, PROFILES["esports-lol"].sportKeys)) return PROFILES["esports-lol"]
    if (hasPrefix(key, PROFILES.football.sportKeys)) return PROFILES.football
    if (hasPrefix(key, PROFILES.basketball.sportKeys)) return PROFILES.basketball
    if (hasPrefix(key, PROFILES["american-football"].sportKeys)) {
      return isNflPreseason(request) ? PROFILES["nfl-preseason"] : PROFILES["american-football"]
    }
    if (hasPrefix(key, PROFILES.tennis.sportKeys)) return PROFILES.tennis
    if (hasPrefix(key, PROFILES.hockey.sportKeys)) return PROFILES.hockey
    if (hasPrefix(key, PROFILES.baseball.sportKeys)) return PROFILES.baseball
    if (hasPrefix(key, PROFILES.cricket.sportKeys)) return PROFILES.cricket
    if (hasPrefix(key, PROFILES.mma.sportKeys)) return PROFILES.mma
    if (hasPrefix(key, PROFILES.boxing.sportKeys)) return PROFILES.boxing
    // `sport` is copied from the server-confirmed event. These are exact
    // aliases, not keyword guesses from the user's prose.
    if (PROFILES["american-football"].aliases.includes(confirmedSport)) {
      return isNflPreseason(request) ? PROFILES["nfl-preseason"] : PROFILES["american-football"]
    }
    const exactAliasProfile = Object.values(PROFILES).find((profile) => profile.aliases.includes(confirmedSport))
    if (exactAliasProfile) return exactAliasProfile
    return PROFILES["team-baseline"]
  }
}

export const sportRegistry = new SportProfileRegistry()
