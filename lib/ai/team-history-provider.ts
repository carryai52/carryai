import type { HistoricalFootballMatch } from "./forecast-engine"
import type { SportModelEvent } from "./sport-forecast-model"
import { getTheSportsDbTeamSnapshot } from "./the-sports-db"
import { theSportsDbCricketOutcome } from "./the-sports-db-result"

type UnknownRecord = Record<string, unknown>

export interface TeamHistoricalData {
  home: { id: string; name: string }
  away: { id: string; name: string }
  history: HistoricalFootballMatch[]
  sources: Array<{ source: string; detail: string }>
  providerFixtureId?: string
}

function providerEventTimestamp(event: UnknownRecord): number {
  if (typeof event.strTimestamp === "string" && Number.isFinite(Date.parse(event.strTimestamp))) {
    return Date.parse(event.strTimestamp)
  }
  const date = typeof event.dateEvent === "string" ? event.dateEvent : ""
  const time = typeof event.strTime === "string" && event.strTime.trim() ? event.strTime.trim() : "12:00:00"
  return date ? Date.parse(`${date}T${time.replace(/Z$/u, "")}Z`) : Number.NaN
}

function upcomingProviderFixtureId(
  events: readonly UnknownRecord[],
  target: Pick<SportModelEvent, "home" | "away" | "startTime" | "league">,
): string | undefined {
  const targetStart = Date.parse(target.startTime)
  if (!Number.isFinite(targetStart)) return undefined
  const targetLeague = canonicalLeagueName(target.league)
  const candidates = events.flatMap((event) => {
    if (normalized(event.strHomeTeam) !== normalized(target.home) || normalized(event.strAwayTeam) !== normalized(target.away)) return []
    const start = providerEventTimestamp(event)
    const id = typeof event.idEvent === "string" ? event.idEvent.trim() : ""
    if (!id || !Number.isFinite(start) || Math.abs(start - targetStart) > 12 * 60 * 60_000) return []
    const providerLeague = canonicalLeagueName(event.strLeague)
    if (targetLeague && (!providerLeague || providerLeague !== targetLeague)) return []
    return [{ id, distanceMs: Math.abs(start - targetStart) }]
  }).sort((left, right) => left.distanceMs - right.distanceMs)
  if (candidates.length === 0) return undefined
  if (candidates[1] && Math.abs(candidates[0].distanceMs - candidates[1].distanceMs) < 5 * 60_000) return undefined
  return candidates[0].id
}

export interface TeamScheduleContext {
  homeRestDays: number | null
  awayRestDays: number | null
  evidenceIds: string[]
}

function normalized(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function canonicalLeagueName(value: unknown): string {
  const league = normalized(value)
  const aliases: Record<string, string> = {
    "english premier league": "premier league",
    "national basketball association": "nba",
    "women s national basketball association": "wnba",
    "national hockey league": "nhl",
    "major league baseball": "mlb",
    "national football league": "nfl",
  }
  return aliases[league] ?? league
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return null
}

function sportFamily(value: unknown): string {
  const sport = normalized(value)
  if (sport === "soccer" || sport === "football") return "football"
  if (sport === "ice hockey" || sport === "hockey") return "hockey"
  if (sport.startsWith("rugby")) return "rugby"
  if (sport === "american football" || sport === "nfl") return "american-football"
  return sport
}

function historyFromEvents(events: readonly UnknownRecord[], providerSport?: string): HistoricalFootballMatch[] {
  return events.flatMap((event): HistoricalFootballMatch[] => {
    const id = typeof event.idEvent === "string" ? event.idEvent : ""
    const kickoffAt = typeof event.strTimestamp === "string"
      ? event.strTimestamp
      : typeof event.dateEvent === "string"
        ? `${event.dateEvent}T12:00:00Z`
        : ""
    const homeGoals = finiteNumber(event.intHomeScore)
    const awayGoals = finiteNumber(event.intAwayScore)
    const homeTeamId = typeof event.idHomeTeam === "string" ? event.idHomeTeam : normalized(event.strHomeTeam)
    const awayTeamId = typeof event.idAwayTeam === "string" ? event.idAwayTeam : normalized(event.strAwayTeam)
    const competition = typeof event.strLeague === "string" ? event.strLeague.trim() : ""
    const eventName = typeof event.strEvent === "string" ? event.strEvent.trim() : ""
    const seasonText = `${competition} ${eventName}`
    const isPreseason = /pre[ -]?season/iu.test(seasonText)
    const isKnownRegularAmericanFootball = !isPreseason && (
      /regular season|post[ -]?season|playoffs?|wild card|divisional|conference championship|super bowl/iu.test(seasonText)
    )
    const isCricket = (normalized(event.strSport) || normalized(providerSport)) === "cricket"
    const authoritativeCricketOutcome = isCricket ? theSportsDbCricketOutcome(event) : null
    if (!id || !kickoffAt || homeGoals === null || awayGoals === null || !homeTeamId || !awayTeamId) return []
    if (isCricket && authoritativeCricketOutcome === null) return []
    return [{
      id,
      kickoffAt,
      homeTeamId,
      awayTeamId,
      homeGoals,
      awayGoals,
      homeTeamName: typeof event.strHomeTeam === "string" ? event.strHomeTeam : homeTeamId,
      awayTeamName: typeof event.strAwayTeam === "string" ? event.strAwayTeam : awayTeamId,
      provider: "TheSportsDB",
      status: "finished",
      ...(competition ? { competition } : {}),
      ...(isPreseason ? { isPreseason: true } : isKnownRegularAmericanFootball ? { isPreseason: false } : {}),
      ...(authoritativeCricketOutcome ? { outcome: authoritativeCricketOutcome } : {}),
    }]
  })
}

function restDaysFromSnapshot(
  snapshot: Awaited<ReturnType<typeof getTheSportsDbTeamSnapshot>>,
  before: string,
): { restDays: number | null; evidenceId?: string } {
  if (!snapshot) return { restDays: null }
  const beforeMs = Date.parse(before)
  if (!Number.isFinite(beforeMs)) return { restDays: null }
  const latest = historyFromEvents(snapshot.recentEvents, snapshot.team.sport)
    .filter((match) => (
      (match.homeTeamId === snapshot.team.id || match.awayTeamId === snapshot.team.id) &&
      Date.parse(match.kickoffAt) < beforeMs
    ))
    .sort((left, right) => Date.parse(right.kickoffAt) - Date.parse(left.kickoffAt))[0]
  if (!latest) return { restDays: null }
  const restDays = Math.max(0, (beforeMs - Date.parse(latest.kickoffAt)) / 86_400_000)
  return { restDays: Math.round(restDays * 10) / 10, evidenceId: `schedule:${latest.id}` }
}

/** Fresh schedule facts are collected before prediction and mapped deterministically. */
export async function collectTheSportsDbTeamScheduleContext(event: SportModelEvent): Promise<TeamScheduleContext> {
  const [unverifiedHome, unverifiedAway] = await Promise.all([
    getTheSportsDbTeamSnapshot(event.home),
    getTheSportsDbTeamSnapshot(event.away),
  ])
  const expectedSport = sportFamily(event.sport)
  const matching = (snapshot: typeof unverifiedHome) => (
    snapshot && sportFamily(snapshot.team.sport) === expectedSport ? snapshot : null
  )
  const home = restDaysFromSnapshot(matching(unverifiedHome), event.startTime)
  const away = restDaysFromSnapshot(matching(unverifiedAway), event.startTime)
  return {
    homeRestDays: home.restDays,
    awayRestDays: away.restDays,
    evidenceIds: [home.evidenceId, away.evidenceId].filter((value): value is string => Boolean(value)),
  }
}

/** Loads both sides concurrently and deduplicates the shared event window. */
export async function collectTheSportsDbTeamHistory(event: Pick<SportModelEvent, "home" | "away" | "sport" | "startTime" | "league">): Promise<TeamHistoricalData> {
  const [unverifiedHomeSnapshot, unverifiedAwaySnapshot] = await Promise.all([
    getTheSportsDbTeamSnapshot(event.home),
    getTheSportsDbTeamSnapshot(event.away),
  ])
  const expectedSport = sportFamily(event.sport)
  const matchingSport = (snapshot: typeof unverifiedHomeSnapshot) => {
    const providerSport = sportFamily(snapshot?.team.sport)
    return snapshot && providerSport && providerSport === expectedSport ? snapshot : null
  }
  // Team names are not globally unique. A cross-sport search hit must fail
  // closed instead of feeding another sport's scores into this model.
  const homeSnapshot = matchingSport(unverifiedHomeSnapshot)
  const awaySnapshot = matchingSport(unverifiedAwaySnapshot)
  const home = homeSnapshot?.team ?? { id: normalized(event.home) || event.home, name: event.home }
  const away = awaySnapshot?.team ?? { id: normalized(event.away) || event.away, name: event.away }
  const history = [...new Map([
    ...historyFromEvents(homeSnapshot?.recentEvents ?? [], homeSnapshot?.team.sport),
    ...historyFromEvents(awaySnapshot?.recentEvents ?? [], awaySnapshot?.team.sport),
  ].map((match) => [match.id, match])).values()]
  const nextEvents = [...new Map([
    ...(homeSnapshot?.nextEvents ?? []),
    ...(awaySnapshot?.nextEvents ?? []),
  ].map((providerEvent) => [String(providerEvent.idEvent ?? JSON.stringify(providerEvent)), providerEvent])).values()]
  const providerFixtureId = upcomingProviderFixtureId(nextEvents, event)
  return {
    home: { id: home.id, name: home.name },
    away: { id: away.id, name: away.name },
    history,
    sources: [{ source: "TheSportsDB", detail: "completed team results" }],
    ...(providerFixtureId ? { providerFixtureId } : {}),
  }
}
