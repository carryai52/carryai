import type { HistoricalFootballMatch } from "./forecast-engine"

export type HistoricalSportVariant =
  | "american-football"
  | "nfl-preseason"
  | "cricket-t20"
  | "cricket-odi"
  | "cricket-test"

type HistoricalSportMetadata = Pick<HistoricalFootballMatch, "competition" | "season" | "isPreseason">

function normalized(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function competitionText(match: HistoricalSportMetadata): string {
  return normalized([match.competition, match.season].filter(Boolean).join(" "))
}

export function cricketVariantForHistoricalMatch(
  match: HistoricalSportMetadata,
): Extract<HistoricalSportVariant, `cricket-${string}`> | null {
  const competition = competitionText(match)
  if (!competition) return null
  if (/\bt20\b|twenty20|big bash|\bipl\b|indian premier league|the hundred|caribbean premier league|pakistan super league|bangladesh premier league|super smash|vitality blast|\bsa20\b|major league cricket/u.test(competition)) {
    return "cricket-t20"
  }
  if (/\bodi\b|one[ -]?day|cricket world cup/u.test(competition)) return "cricket-odi"
  if (/\btest\b|the ashes|border[ -]?gavaskar|world test championship/u.test(competition)) return "cricket-test"
  return null
}

export function americanFootballVariantForHistoricalMatch(
  match: HistoricalSportMetadata,
): Extract<HistoricalSportVariant, "american-football" | "nfl-preseason"> | null {
  if (match.isPreseason === true) return "nfl-preseason"
  if (match.isPreseason === false) return "american-football"
  const competition = competitionText(match)
  if (/pre[ -]?season|exhibition/u.test(competition)) return "nfl-preseason"
  // A generic "NFL" league label is not enough: TheSportsDB uses it for
  // preseason too. Only an explicit non-preseason stage is eligible.
  if (/regular season|post[ -]?season|playoffs?|wild card|divisional|conference championship|super bowl/u.test(competition)) {
    return "american-football"
  }
  return null
}

/**
 * Returns the canonical persisted sport for provider history. Sensitive
 * variants are classified from the event itself, never inherited from the
 * forecast that happened to fetch the mixed provider history.
 */
export function canonicalSportForHistoricalMatch(
  match: HistoricalSportMetadata,
  requestedSport: string,
): string | null {
  if (requestedSport === "american-football" || requestedSport === "nfl-preseason") {
    return americanFootballVariantForHistoricalMatch(match)
  }
  if (requestedSport === "cricket-t20" || requestedSport === "cricket-odi" || requestedSport === "cricket-test") {
    return cricketVariantForHistoricalMatch(match)
  }
  return requestedSport
}

export function historicalMatchBelongsToSport(
  match: HistoricalSportMetadata,
  sport: string,
): boolean {
  return canonicalSportForHistoricalMatch(match, sport) === sport
}

export function historicalSourcePayloadBelongsToSport(payload: unknown, sport: string): boolean {
  if (sport !== "american-football" && sport !== "nfl-preseason" && !sport.startsWith("cricket-")) return true
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false
  const source = payload as Record<string, unknown>
  return historicalMatchBelongsToSport({
    competition: typeof source.competition === "string" ? source.competition : undefined,
    season: typeof source.season === "number" ? source.season : undefined,
    isPreseason: typeof source.isPreseason === "boolean" ? source.isPreseason : undefined,
  }, sport)
}
