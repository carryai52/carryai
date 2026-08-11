import { getTheSportsDbTeamSnapshot } from "./the-sports-db"
import {
  searchEsportsMatchesData,
  searchUpcomingEventsData,
  type EsportsGame,
} from "./sports-tools"
import type { SportProfileId } from "./sport-profiles"
import { discoverUpcomingMatchOnWeb } from "./web-match-discovery"

type UnknownRecord = Record<string, unknown>

export const CLASSIFIED_SPORTS = [
  "cs2",
  "dota2",
  "lol",
  "valorant",
  "football",
  "basketball",
  "american_football",
  "baseball",
  "hockey",
  "tennis",
  "cricket",
  "rugby",
  "volleyball",
  "handball",
  "mma",
  "boxing",
  "aussie_rules",
  "lacrosse",
  "other",
  "unknown",
] as const

export type ClassifiedSport = typeof CLASSIFIED_SPORTS[number]

export interface UpcomingMatchResolverInput {
  teams: readonly [string, string]
  sport: ClassifiedSport
  timezone: string
  daysAhead: number
  tournamentHint?: string
  dateHint?: string
  /** Exact provider fixture id used by authenticated follow-up context. */
  eventIdHint?: string
  signal?: AbortSignal
}

export interface UpcomingMatchResolverResult {
  event: UnknownRecord | null
  payload: UnknownRecord
  toolName: "searchEsportsMatches" | "searchUpcomingEvents" | "resolveTheSportsDbMatch" | "resolveWebMatch"
  providersAttempted: string[]
  providerErrors: string[]
}

const PROFILE_IDS: Record<ClassifiedSport, readonly SportProfileId[]> = {
  cs2: ["esports-cs2"],
  dota2: ["esports-dota2"],
  lol: ["esports-lol"],
  valorant: ["esports-valorant"],
  football: ["football"],
  basketball: ["basketball"],
  american_football: ["nfl-preseason", "american-football", "american-football-other"],
  baseball: ["baseball"],
  hockey: ["hockey"],
  tennis: ["tennis"],
  cricket: ["cricket-t20", "cricket-odi", "cricket-test"],
  rugby: ["rugby"],
  volleyball: ["volleyball"],
  handball: ["handball"],
  mma: ["mma"],
  boxing: ["boxing"],
  aussie_rules: ["aussie-rules"],
  lacrosse: ["lacrosse"],
  other: [],
  unknown: [],
}

const ESPORTS_GAMES: Partial<Record<ClassifiedSport, EsportsGame>> = {
  cs2: "cs2",
  dota2: "dota2",
  lol: "lol",
  valorant: "valorant",
}

function normalized(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function participantName(value: unknown): string {
  if (typeof value === "string") return value.trim()
  if (!value || typeof value !== "object" || Array.isArray(value)) return ""
  const record = value as UnknownRecord
  return [record.name, record.teamName, record.displayName]
    .find((candidate): candidate is string => typeof candidate === "string" && Boolean(candidate.trim()))
    ?.trim() ?? ""
}

function participants(event: UnknownRecord): string[] {
  const listed = Array.isArray(event.participants) ? event.participants.map(participantName) : []
  return [...new Set([
    participantName(event.home),
    participantName(event.away),
    participantName(event.homeTeam),
    participantName(event.awayTeam),
    ...listed,
  ].filter(Boolean))]
}

function nameMatches(canonical: string, requested: string): boolean {
  const left = normalized(canonical)
  const right = normalized(requested)
  if (!left || !right) return false
  if (left === right) return true
  if (left.startsWith(`${right} `) || right.startsWith(`${left} `)) return true
  if (right.length >= 4 && left.split(" ").includes(right)) return true
  const acronym = left.split(" ").filter(Boolean).map((token) => token[0]).join("")
  return acronym.length >= 2 && acronym === right.replace(/\s+/gu, "")
}

function exactPairScore(event: UnknownRecord, teams: readonly string[]): number {
  if (event.isUpcoming !== true) return -1
  const names = participants(event)
  if (names.length !== 2 || teams.length !== 2) return -1
  return teams.every((team) => names.some((name) => nameMatches(name, team))) ? 1 : -1
}

function localCalendarDate(value: unknown, timezone: string): string {
  const timestamp = Date.parse(String(value ?? ""))
  if (!Number.isFinite(timestamp)) return ""
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp))
  const valueFor = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ""
  return `${valueFor("year")}-${valueFor("month")}-${valueFor("day")}`
}

function normalizedDateHint(value: string | undefined): string {
  if (!value) return ""
  const iso = value.match(/\b(\d{4})-(\d{2})-(\d{2})\b/u)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const separated = value.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/u)
  if (separated) {
    const year = separated[3].length === 2 ? `20${separated[3]}` : separated[3]
    return `${year}-${separated[2].padStart(2, "0")}-${separated[1].padStart(2, "0")}`
  }
  const partial = value.match(/\b(\d{1,2})[./-](\d{1,2})\b/u)
  if (partial) return `--${partial[2].padStart(2, "0")}-${partial[1].padStart(2, "0")}`
  const monthNames: Record<string, string> = {
    янв: "01", января: "01", jan: "01", january: "01",
    фев: "02", февраля: "02", feb: "02", february: "02",
    мар: "03", марта: "03", mar: "03", march: "03",
    апр: "04", апреля: "04", apr: "04", april: "04",
    май: "05", мая: "05", may: "05",
    июн: "06", июня: "06", jun: "06", june: "06",
    июл: "07", июля: "07", jul: "07", july: "07",
    авг: "08", августа: "08", aug: "08", august: "08",
    сен: "09", сентября: "09", sep: "09", september: "09",
    окт: "10", октября: "10", oct: "10", october: "10",
    ноя: "11", ноября: "11", nov: "11", november: "11",
    дек: "12", декабря: "12", dec: "12", december: "12",
  }
  const words = value.toLocaleLowerCase("en").replace(/\./gu, "").match(/\b(\d{1,2})\s+([\p{L}]+)\s*(\d{4})?/u)
  const month = words ? monthNames[words[2]] : undefined
  if (!words || !month) return ""
  const tail = `${month}-${words[1].padStart(2, "0")}`
  return words[3] ? `${words[3]}-${tail}` : `--${tail}`
}

function matchesRequiredHints(event: UnknownRecord, input: UpcomingMatchResolverInput): boolean {
  const requestedEventId = String(input.eventIdHint ?? "").trim()
  const eventId = String(event.eventId ?? event.fixtureId ?? event.matchId ?? event.id ?? "").trim()
  if (requestedEventId && eventId !== requestedEventId) return false
  const tournament = normalized(event.tournament ?? event.league)
  const requestedTournament = normalized(input.tournamentHint)
  if (requestedTournament && (!tournament || (!tournament.includes(requestedTournament) && !requestedTournament.includes(tournament)))) return false
  const requestedDate = normalizedDateHint(input.dateHint)
  if (requestedDate) {
    const eventDate = localCalendarDate(event.startTime, input.timezone)
    if (requestedDate.startsWith("--") ? !eventDate.endsWith(requestedDate.slice(1)) : eventDate !== requestedDate) return false
  }
  return true
}

function nearestExactEvent(payload: unknown, input: UpcomingMatchResolverInput): UnknownRecord | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null
  const events = Array.isArray((payload as UnknownRecord).events) ? (payload as UnknownRecord).events as unknown[] : []
  return events
    .filter((event): event is UnknownRecord => Boolean(event && typeof event === "object" && !Array.isArray(event)))
    .filter((event) => exactPairScore(event, input.teams) >= 0)
    .filter((event) => matchesRequiredHints(event, input))
    .sort((left, right) => Date.parse(String(left.startTime)) - Date.parse(String(right.startTime)))[0] ?? null
}

function sportsDbEventStart(event: UnknownRecord): string | null {
  for (const value of [event.strTimestamp, event.strTimeStamp]) {
    if (typeof value === "string" && Number.isFinite(Date.parse(value))) return new Date(value).toISOString()
  }
  if (typeof event.dateEvent === "string") {
    const time = typeof event.strTime === "string" && event.strTime.trim() ? event.strTime.trim() : "00:00:00"
    const parsed = Date.parse(`${event.dateEvent}T${time.replace(/Z$/u, "")}Z`)
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString()
  }
  return null
}

function sportsDbSportKey(sport: ClassifiedSport, providerSport: string, tournament: string): string {
  if (sport === "football") return "soccer_sportsdb"
  if (sport === "basketball") return "basketball_sportsdb"
  if (sport === "american_football") return /preseason/iu.test(tournament) ? "americanfootball_nfl_preseason" : "americanfootball_sportsdb"
  if (sport === "baseball") return "baseball_sportsdb"
  if (sport === "hockey") return "icehockey_sportsdb"
  if (sport === "tennis") return "tennis_sportsdb"
  if (sport === "cricket") {
    if (/\btest\b/iu.test(tournament)) return "cricket_test_sportsdb"
    if (/\bodi\b|one[ -]?day/iu.test(tournament)) return "cricket_odi_sportsdb"
    return "cricket_t20_sportsdb"
  }
  if (sport === "rugby") return "rugby_sportsdb"
  if (sport === "volleyball") return "volleyball_sportsdb"
  if (sport === "handball") return "handball_sportsdb"
  if (sport === "mma") return "mma_sportsdb"
  if (sport === "boxing") return "boxing_sportsdb"
  if (sport === "aussie_rules") return "aussierules_sportsdb"
  if (sport === "lacrosse") return "lacrosse_sportsdb"
  return `sportsdb_${normalized(providerSport).replace(/\s+/gu, "_") || "sports"}`
}

function sportsDbConfirmsSport(providerSport: string, classifiedSport: ClassifiedSport): boolean {
  if (classifiedSport === "unknown" || classifiedSport === "other") return true
  const value = normalized(providerSport)
  const patterns: Partial<Record<ClassifiedSport, RegExp>> = {
    football: /^(?:soccer|football)$/u,
    basketball: /basketball/u,
    american_football: /american football/u,
    baseball: /baseball/u,
    hockey: /(?:ice hockey|hockey)/u,
    tennis: /tennis/u,
    cricket: /cricket/u,
    rugby: /rugby/u,
    volleyball: /volleyball/u,
    handball: /handball/u,
    mma: /(?:mma|mixed martial arts)/u,
    boxing: /boxing/u,
    aussie_rules: /(?:australian football|aussie rules)/u,
    lacrosse: /lacrosse/u,
  }
  const pattern = patterns[classifiedSport]
  return Boolean(pattern?.test(value))
}

function sportsDbEvent(
  event: UnknownRecord,
  teams: readonly string[],
  daysAhead: number,
  classifiedSport: ClassifiedSport,
): UnknownRecord | null {
  const startTime = sportsDbEventStart(event)
  const startsAt = startTime ? Date.parse(startTime) : Number.NaN
  const end = Date.now() + Math.min(Math.max(daysAhead, 1), 30) * 86_400_000
  const home = String(event.strHomeTeam ?? "").trim()
  const away = String(event.strAwayTeam ?? "").trim()
  if (!startTime || !Number.isFinite(startsAt) || startsAt <= Date.now() || startsAt > end || !home || !away) return null
  if (!teams.every((team) => [home, away].some((name) => nameMatches(name, team)))) return null
  const eventId = String(event.idEvent ?? "").trim()
  const sport = String(event.strSport ?? "Sports").trim() || "Sports"
  if (!sportsDbConfirmsSport(sport, classifiedSport)) return null
  const tournament = String(event.strLeague ?? event.strEvent ?? sport).trim()
  if (!eventId) return null
  return {
    source: "TheSportsDB",
    fetchedAt: new Date().toISOString(),
    id: eventId,
    eventId,
    sport,
    sportKey: sportsDbSportKey(classifiedSport, sport, tournament),
    tournament,
    startTime,
    home,
    away,
    isUpcoming: true,
  }
}

async function resolveThroughTheSportsDb(
  teams: readonly [string, string],
  daysAhead: number,
  sport: ClassifiedSport,
  signal?: AbortSignal,
): Promise<{ event: UnknownRecord | null; payload: UnknownRecord; errors: string[] }> {
  const settled = await Promise.allSettled(teams.map((team) => getTheSportsDbTeamSnapshot(team, { signal })))
  const errors: string[] = []
  const snapshots = settled.flatMap((result) => {
    if (result.status === "rejected") {
      errors.push(result.reason instanceof Error ? result.reason.message : String(result.reason))
      return []
    }
    return result.value ? [result.value] : []
  })
  const candidates = snapshots
    .flatMap((snapshot) => snapshot.nextEvents)
    .flatMap((event) => {
      const normalizedEvent = sportsDbEvent(event, teams, daysAhead, sport)
      return normalizedEvent ? [normalizedEvent] : []
    })
    .filter((event, index, all) => all.findIndex((candidate) => candidate.eventId === event.eventId) === index)
    .sort((left, right) => Date.parse(String(left.startTime)) - Date.parse(String(right.startTime)))
  return {
    event: candidates[0] ?? null,
    payload: { source: "TheSportsDB", fetchedAt: new Date().toISOString(), events: candidates },
    errors,
  }
}

/**
 * Profile-directed event resolver. It never scans unrelated leagues and it
 * validates both participants before returning a server-confirmed fixture.
 */
export async function resolveUpcomingMatch(input: UpcomingMatchResolverInput): Promise<UpcomingMatchResolverResult> {
  const providersAttempted: string[] = []
  const providerErrors: string[] = []
  const esportsGame = ESPORTS_GAMES[input.sport]
  if (!esportsGame && (input.sport === "unknown" || input.sport === "other")) {
    // If classification is unavailable, try the four bounded esports team
    // schedules before a broad cross-league scan. This keeps short org names
    // such as BIG/AURORA fast even when the language classifier is down.
    providersAttempted.push("PandaScore")
    const esportsResults = await Promise.allSettled(
      (["cs2", "dota2", "lol", "valorant"] as const).map((game) => searchEsportsMatchesData({
        teamNames: input.teams,
        game,
        timezone: input.timezone,
        signal: input.signal,
      })),
    )
    for (const result of esportsResults) {
      if (result.status === "rejected") {
        providerErrors.push(result.reason instanceof Error ? result.reason.message : String(result.reason))
        continue
      }
      if (typeof result.value.error === "string") providerErrors.push(result.value.error)
      const event = nearestExactEvent(result.value, input)
      if (event) {
        return {
          event,
          payload: result.value,
          toolName: "searchEsportsMatches",
          providersAttempted,
          providerErrors,
        }
      }
    }
  }
  if (esportsGame) {
    providersAttempted.push("PandaScore")
    const payload = await searchEsportsMatchesData({
      teamNames: input.teams,
      game: esportsGame,
      timezone: input.timezone,
      signal: input.signal,
    })
    if (typeof payload.error === "string") providerErrors.push(payload.error)
    const event = nearestExactEvent(payload, input)
    if (event) return { event, payload, toolName: "searchEsportsMatches", providersAttempted, providerErrors }
  } else {
    providersAttempted.push("The Odds API")
    const payload = await searchUpcomingEventsData({
      teamFilter: input.teams[0],
      sportProfileIds: PROFILE_IDS[input.sport],
      includeUnfeatured: true,
      daysAhead: input.daysAhead,
      timezone: input.timezone,
      signal: input.signal,
    })
    if (typeof payload.error === "string") providerErrors.push(payload.error)
    const event = nearestExactEvent(payload, input)
    if (event) return { event, payload, toolName: "searchUpcomingEvents", providersAttempted, providerErrors }

  }

  providersAttempted.push("TheSportsDB", "Brave Web")
  const [databaseResult, webResult] = await Promise.allSettled([
    resolveThroughTheSportsDb(input.teams, input.daysAhead, input.sport, input.signal),
    discoverUpcomingMatchOnWeb(input),
  ])
  const fallback = databaseResult.status === "fulfilled"
    ? databaseResult.value
    : { event: null, payload: { source: "TheSportsDB", events: [] }, errors: [databaseResult.reason instanceof Error ? databaseResult.reason.message : String(databaseResult.reason)] }
  providerErrors.push(...fallback.errors)
  const fallbackExactEvent = nearestExactEvent(fallback.payload, input)
  if (fallbackExactEvent) {
    return {
      event: fallbackExactEvent,
      payload: fallback.payload,
      toolName: "resolveTheSportsDbMatch",
      providersAttempted,
      providerErrors,
    }
  }
  if (webResult.status === "fulfilled") {
    providerErrors.push(...webResult.value.errors)
    const event = nearestExactEvent({ events: webResult.value.events }, input)
    if (event) {
      return {
        event,
        payload: { source: "Brave Search + verified sports page", fetchedAt: new Date().toISOString(), events: [event] },
        toolName: "resolveWebMatch",
        providersAttempted,
        providerErrors,
      }
    }
  } else {
    providerErrors.push(webResult.reason instanceof Error ? webResult.reason.message : String(webResult.reason))
  }
  return {
    event: null,
    payload: fallback.payload,
    toolName: "resolveTheSportsDbMatch",
    providersAttempted,
    providerErrors,
  }
}
