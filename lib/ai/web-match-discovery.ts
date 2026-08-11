import type { ClassifiedSport } from "./upcoming-match-resolver"

type UnknownRecord = Record<string, unknown>

export interface WebMatchDiscoveryInput {
  teams: readonly [string, string]
  sport: ClassifiedSport
  daysAhead: number
  timezone?: string
  tournamentHint?: string
  dateHint?: string
  signal?: AbortSignal
}

export interface WebMatchDiscoveryResult {
  events: UnknownRecord[]
  errors: string[]
}

interface SearchLead {
  title: string
  url: string
  description: string
}

const BRAVE_ENDPOINT = "https://api.search.brave.com/res/v1/web/search"
const RELIABLE_SCHEDULE_HOST = /(?:^|\.)(?:hltv\.org|vlr\.gg|liquipedia\.net|pandascore\.co|espn\.com|nfl\.com|nba\.com|wnba\.com|mlb\.com|nhl\.com|fifa\.com|uefa\.com|fiba\.basketball|atptour\.com|wtatennis\.com|itftennis\.com|ufc\.com|onefc\.com|icc-cricket\.com|cricket\.com\.au|world\.rugby|volleyballworld\.com)$/u

function normalized(value: unknown): string {
  return String(value ?? "").normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en").replace(/[^a-z0-9\p{L}]+/gu, " ").trim()
}

function containsParticipant(text: string, participant: string): boolean {
  const haystack = normalized(text)
  const needle = normalized(participant)
  if (!needle) return false
  if (needle.length <= 3) return haystack.split(" ").includes(needle)
  return haystack.includes(needle) || needle.includes(haystack)
}

function hasBothParticipants(text: string, teams: readonly string[]): boolean {
  return teams.every((team) => containsParticipant(text, team))
}

function safeUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  try {
    const url = new URL(value)
    return url.protocol === "https:" ? url.toString() : null
  } catch {
    return null
  }
}

function braveKeys(): string[] {
  const keys: string[] = []
  for (let index = 1; index <= 10; index++) {
    const value = process.env[index === 1 ? "BRAVE_SEARCH_API_KEY" : `BRAVE_SEARCH_API_KEY_${index}`]?.trim()
    if (value) keys.push(value)
  }
  return keys
}

function webSportKey(sport: ClassifiedSport): { sport: string; sportKey: string } {
  if (sport === "cs2" || sport === "dota2" || sport === "lol" || sport === "valorant") {
    return { sport: "Esports", sportKey: `esports_${sport}` }
  }
  if (sport === "football") return { sport: "Soccer", sportKey: "soccer_web" }
  if (sport === "american_football") return { sport: "American Football", sportKey: "americanfootball_web" }
  if (sport === "hockey") return { sport: "Ice Hockey", sportKey: "icehockey_web" }
  if (sport === "aussie_rules") return { sport: "Aussie Rules", sportKey: "aussierules_web" }
  return {
    sport: sport === "unknown" || sport === "other" ? "Sports" : sport.replaceAll("_", " "),
    sportKey: `${sport === "unknown" || sport === "other" ? "sports" : sport}_web`,
  }
}

function stableWebEventId(
  url: string,
  startTime: string,
  sportKey: string,
  home: string,
  away: string,
  providerEventId = "",
): string {
  let hash = 2_166_136_261
  for (const character of [url, providerEventId, startTime, sportKey, normalized(home), normalized(away)].join("|")) {
    hash ^= character.charCodeAt(0)
    hash = Math.imul(hash, 16_777_619)
  }
  return `web-${(hash >>> 0).toString(16)}`
}

function candidateDate(value: unknown, daysAhead: number): string | null {
  const timestamp = typeof value === "number" && Number.isFinite(value)
    ? value > 10_000_000_000 ? value : value * 1_000
    : typeof value === "string" && value.trim() ? Date.parse(value) : Number.NaN
  const maximum = Date.now() + Math.min(Math.max(daysAhead, 1), 30) * 86_400_000
  return Number.isFinite(timestamp) && timestamp > Date.now() && timestamp <= maximum
    ? new Date(timestamp).toISOString()
    : null
}

function recordName(value: unknown): string {
  if (typeof value === "string") return value.trim()
  if (!value || typeof value !== "object" || Array.isArray(value)) return ""
  const record = value as UnknownRecord
  return typeof record.name === "string" ? record.name.trim() : ""
}

function recordParticipantName(value: unknown): string {
  const direct = recordName(value)
  if (direct) return direct
  if (!value || typeof value !== "object" || Array.isArray(value)) return ""
  return recordName((value as UnknownRecord).opponent)
}

function pageConfirmsSport(lead: SearchLead, record: UnknownRecord, sport: ClassifiedSport): boolean {
  if (sport === "unknown" || sport === "other") return true
  const url = new URL(lead.url)
  const host = url.hostname.toLocaleLowerCase("en")
  const hostBindings: Array<[RegExp, ClassifiedSport]> = [
    [/hltv\.org$/u, "cs2"], [/vlr\.gg$/u, "valorant"],
    [/(?:^|\.)nfl\.com$/u, "american_football"], [/(?:^|\.)(?:nba|wnba)\.com$/u, "basketball"],
    [/(?:^|\.)mlb\.com$/u, "baseball"], [/(?:^|\.)nhl\.com$/u, "hockey"],
    [/(?:^|\.)(?:fifa|uefa)\.com$/u, "football"], [/(?:^|\.)(?:atptour|wtatennis|itftennis)\.com$/u, "tennis"],
    [/(?:^|\.)(?:ufc|onefc)\.com$/u, "mma"], [/(?:^|\.)(?:icc-cricket|cricket\.com)\./u, "cricket"],
    [/(?:^|\.)world\.rugby$/u, "rugby"], [/(?:^|\.)volleyballworld\.com$/u, "volleyball"],
  ]
  const bound = hostBindings.find(([pattern]) => pattern.test(host))?.[1]
  if (bound) return bound === sport
  const evidence = normalized([
    url.pathname,
    record.sport,
    record.sportType,
    record.category,
    record.game,
    record.discipline,
  ].join(" "))
  const patterns: Partial<Record<ClassifiedSport, RegExp>> = {
    cs2: /(?:cs2|csgo|counter strike)/u,
    dota2: /dota ?2/u,
    lol: /(?:league of legends|\blol\b)/u,
    valorant: /valorant/u,
    football: /(?:soccer|association football)/u,
    basketball: /(?:basketball|nba|wnba)/u,
    american_football: /(?:american football|nfl)/u,
    baseball: /(?:baseball|mlb)/u,
    hockey: /(?:ice hockey|nhl)/u,
    tennis: /(?:tennis|atp|wta)/u,
    cricket: /cricket/u,
    rugby: /rugby/u,
    volleyball: /volleyball/u,
    handball: /handball/u,
    mma: /(?:mma|ufc|mixed martial arts)/u,
    boxing: /boxing/u,
    aussie_rules: /(?:aussie rules|australian football|afl)/u,
    lacrosse: /lacrosse/u,
  }
  return Boolean(patterns[sport]?.test(evidence))
}

function recordsInJsonLd(value: unknown): UnknownRecord[] {
  if (Array.isArray(value)) return value.flatMap(recordsInJsonLd)
  if (!value || typeof value !== "object") return []
  const record = value as UnknownRecord
  return [record, ...Object.values(record).flatMap(recordsInJsonLd)]
}

function eventFromJsonLd(
  value: unknown,
  lead: SearchLead,
  input: WebMatchDiscoveryInput,
): UnknownRecord | null {
  for (const record of recordsInJsonLd(value)) {
    const type = Array.isArray(record["@type"]) ? record["@type"].join(" ") : String(record["@type"] ?? "")
    const explicitHome = recordParticipantName(record.homeTeam) || recordParticipantName(record.home)
    const explicitAway = recordParticipantName(record.awayTeam) || recordParticipantName(record.away)
    const competitors = [record.homeTeam, record.awayTeam, record.competitor, record.opponents, record.home, record.away, record.participants]
      .flatMap((entry) => Array.isArray(entry) ? entry : [entry])
      .map(recordParticipantName)
      .filter(Boolean)
    const startValue = [record.startDate, record.startTime, record.begin_at, record.commence_time, record.scheduled]
      .find((entry) => typeof entry === "string" || typeof entry === "number")
    if (!/(?:SportsEvent|Event)/iu.test(type) && (competitors.length < 2 || startValue === undefined)) continue
    // Identity and kickoff must belong to this exact JSON-LD event. A page
    // title can describe the requested fixture while a nested event describes
    // a different one, so search metadata never participates in confirmation.
    const identityText = [record.name, ...competitors].join(" ")
    if (!hasBothParticipants(identityText, input.teams)) continue
    if (!pageConfirmsSport(lead, record, input.sport)) continue
    const startTime = candidateDate(
      typeof startValue === "number" && startValue > 10_000_000_000
        ? new Date(startValue).toISOString()
        : startValue,
      input.daysAhead,
    )
    if (!startTime) continue
    const metadata = webSportKey(input.sport)
    const orientationConfirmed = Boolean(
      explicitHome && explicitAway && input.teams.every((team) => [explicitHome, explicitAway].some((name) => containsParticipant(name, team))),
    )
    // Unoriented competitor lists are still useful for exact fixture identity
    // and research, but cannot authorize a home-sensitive numerical model.
    const unordered = input.teams
      .map((team) => competitors.find((name) => containsParticipant(name, team)) ?? team)
      .sort((left, right) => normalized(left).localeCompare(normalized(right), "en"))
    const home = orientationConfirmed ? explicitHome : unordered[0]
    const away = orientationConfirmed ? explicitAway : unordered[1]
    const tournament = recordName(record.superEvent) || recordName(record.organizer) || lead.title
    const providerEventId = String(record["@id"] ?? record.identifier ?? record.id ?? "").trim()
    const eventId = stableWebEventId(lead.url, startTime, metadata.sportKey, home, away, providerEventId)
    return {
      source: new URL(lead.url).hostname,
      sourceUrl: lead.url,
      sourceTitle: lead.title,
      fetchedAt: new Date().toISOString(),
      forecastEvidenceSource: "AiCarry fixture registry",
      id: eventId,
      eventId,
      ...metadata,
      tournament,
      startTime,
      home,
      away,
      homeAwayConfirmed: orientationConfirmed,
      isUpcoming: true,
    }
  }
  return null
}

function structuredPayloads(html: string): unknown[] {
  const payloads: unknown[] = []
  for (const match of html.matchAll(/<script(?=[^>]*(?:type=["']application\/(?:ld\+)?json["']|id=["']__NEXT_DATA__["']))[^>]*>([\s\S]*?)<\/script>/giu)) {
    try {
      payloads.push(JSON.parse(match[1].trim()))
    } catch {
      // A malformed page cannot confirm fixture identity.
    }
  }
  return payloads
}

function eventFromMicrodata(html: string, lead: SearchLead, input: WebMatchDiscoveryInput): UnknownRecord | null {
  const starts = [...html.matchAll(/itemtype=["'][^"']*SportsEvent[^"']*["']/giu)].map((match) => match.index ?? -1).filter((index) => index >= 0)
  for (let offset = 0; offset < starts.length; offset++) {
    const start = starts[offset]
    const end = Math.min(starts[offset + 1] ?? html.length, start + 80_000)
    const block = html.slice(start, end)
    const plain = block.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ")
    if (!hasBothParticipants(plain, input.teams) || !pageConfirmsSport(lead, {}, input.sport)) continue
    const startValue = block.match(/itemprop=["']startDate["'][^>]*(?:content|datetime)=["']([^"']+)["']/iu)?.[1]
      ?? block.match(/(?:content|datetime)=["']([^"']+)["'][^>]*itemprop=["']startDate["']/iu)?.[1]
    const startTime = candidateDate(startValue, input.daysAhead)
    if (!startTime) continue
    const metadata = webSportKey(input.sport)
    const orderedParticipants = [...input.teams].sort((left, right) => normalized(left).localeCompare(normalized(right), "en"))
    const eventId = stableWebEventId(
      lead.url,
      startTime,
      metadata.sportKey,
      orderedParticipants[0],
      orderedParticipants[1],
    )
    return {
      source: new URL(lead.url).hostname,
      sourceUrl: lead.url,
      sourceTitle: lead.title,
      fetchedAt: new Date().toISOString(),
      forecastEvidenceSource: "AiCarry fixture registry",
      id: eventId,
      eventId,
      ...metadata,
      tournament: input.tournamentHint || lead.title,
      startTime,
      home: orderedParticipants[0],
      away: orderedParticipants[1],
      homeAwayConfirmed: false,
      isUpcoming: true,
    }
  }
  return null
}

async function readLeadEvent(lead: SearchLead, input: WebMatchDiscoveryInput): Promise<UnknownRecord | null> {
  const hostname = new URL(lead.url).hostname
  if (!RELIABLE_SCHEDULE_HOST.test(hostname)) return null
  try {
    const response = await fetch(lead.url, {
      cache: "no-store",
      redirect: "manual",
      headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "AiCarry fixture verifier" },
      signal: AbortSignal.any([
        ...(input.signal ? [input.signal] : []),
        AbortSignal.timeout(4_000),
      ]),
    })
    if (!response.ok) return null
    const contentType = response.headers.get("content-type") ?? ""
    const contentLength = Number(response.headers.get("content-length") ?? 0)
    if (!/text\/html|application\/xhtml\+xml/iu.test(contentType) || (Number.isFinite(contentLength) && contentLength > 2_000_000)) return null
    const html = (await response.text()).slice(0, 1_500_000)
    if (!hasBothParticipants(`${lead.title} ${lead.description} ${html.slice(0, 100_000)}`, input.teams)) return null
    for (const payload of structuredPayloads(html)) {
      const event = eventFromJsonLd(payload, lead, input)
      if (event) return event
    }
    return eventFromMicrodata(html, lead, input)
  } catch {
    return null
  }
}

async function searchBrave(query: string, signal: AbortSignal | undefined, deadline: number): Promise<SearchLead[]> {
  let lastError: unknown = new Error("BRAVE_SEARCH_API_KEY is not configured")
  for (const key of braveKeys()) {
    if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError")
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) throw new DOMException("Web match discovery timed out", "TimeoutError")
    try {
      const url = new URL(BRAVE_ENDPOINT)
      url.search = new URLSearchParams({ q: query.slice(0, 400), count: "8", result_filter: "web,news", extra_snippets: "true", safesearch: "moderate" }).toString()
      const response = await fetch(url, {
        headers: { Accept: "application/json", "X-Subscription-Token": key },
        signal: AbortSignal.any([
          ...(signal ? [signal] : []),
          AbortSignal.timeout(Math.min(5_000, remainingMs)),
        ]),
      })
      if (!response.ok) throw new Error(`Brave Search ${response.status}`)
      const payload = await response.json() as { web?: { results?: unknown[] }; news?: { results?: unknown[] } }
      return [...(payload.web?.results ?? []), ...(payload.news?.results ?? [])].flatMap((value): SearchLead[] => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return []
        const item = value as UnknownRecord
        const safe = safeUrl(item.url)
        if (!safe) return []
        const title = String(item.title ?? "").trim()
        const description = [item.description, ...(Array.isArray(item.extra_snippets) ? item.extra_snippets : [])].map(String).join(" ").trim()
        return hasBothParticipants(`${title} ${description}`, query.match(/"([^"]+)"/gu)?.map((part) => part.slice(1, -1)) ?? [])
          ? [{ title: title || new URL(safe).hostname, url: safe, description }]
          : []
      })
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error
      lastError = error
    }
  }
  throw lastError
}

/** Last-resort discovery: search is only discovery; the fetched page must confirm a SportsEvent. */
export async function discoverUpcomingMatchOnWeb(input: WebMatchDiscoveryInput): Promise<WebMatchDiscoveryResult> {
  const errors: string[] = []
  const deadline = Date.now() + 8_000
  const hint = [input.tournamentHint, input.dateHint].filter(Boolean).join(" ")
  const queries = [
    `"${input.teams[0]}" "${input.teams[1]}" ${input.sport} ${hint} upcoming match schedule`,
    `"${input.teams[0]}" vs "${input.teams[1]}" ${input.sport} ${hint} match`,
  ]
  const settled = await Promise.allSettled(queries.map((query) => searchBrave(query, input.signal, deadline)))
  const leads = settled.flatMap((result) => {
    if (result.status === "rejected") {
      errors.push(result.reason instanceof Error ? result.reason.message : String(result.reason))
      return []
    }
    return result.value
  }).filter((lead, index, all) => all.findIndex((candidate) => candidate.url === lead.url) === index)
  const candidates = await Promise.all(leads.slice(0, 4).map((lead) => readLeadEvent(lead, input)))
  return {
    events: candidates.filter((event): event is UnknownRecord => event !== null)
      .sort((left, right) => Date.parse(String(left.startTime)) - Date.parse(String(right.startTime))),
    errors,
  }
}
