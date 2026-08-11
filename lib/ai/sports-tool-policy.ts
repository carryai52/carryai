export const SPORTS_FORECAST_TOOL_NAME = "calculateAiCarryForecast" as const
export const SPORTS_MARKET_TOOL_NAMES = ["getMatchOdds", "getFootballDailySlate"] as const

const marketTools = new Set<string>(SPORTS_MARKET_TOOL_NAMES)
const upcomingFixtureResolverTools = new Set<string>([
  "searchUpcomingEvents",
  "searchEsportsMatches",
  "searchFootballMatches",
  "resolveTheSportsDbMatch",
  "resolveWebMatch",
  "getFootballDailySchedule",
])

export interface SportsToolEvidenceEntry {
  toolName: string
  output: unknown
}

export interface SportsAnalysisToolState {
  analysis: boolean
  resolvedEventSeen: boolean
  /** A server-calculated frozen forecast was seeded before LLM generation. */
  forecastReady: boolean
  allowMarketComparison: boolean
}

interface EligibleUpcomingEvent {
  id: string
  home: string
  away: string
}

export function isSportsMarketTool(name: string): boolean {
  return marketTools.has(name)
}

export function createSportsToolEvidence(toolName: string, output: unknown): SportsToolEvidenceEntry {
  return { toolName, output }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function participantName(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim()
  const name = asRecord(value).name
  return typeof name === "string" && name.trim() ? name.trim() : null
}

function hasTwoParticipants(record: Record<string, unknown>): boolean {
  const home = participantName(record.home ?? record.homeTeam)
  const away = participantName(record.away ?? record.awayTeam)
  if (home && away) return true
  const opponents = Array.isArray(record.opponents)
    ? record.opponents.map(participantName).filter(Boolean)
    : []
  return opponents.length >= 2
}

function isTerminalOrLiveStatus(value: unknown): boolean {
  return /(?:finished|complete|full\s*time|after\s+extra|penalt|cancel|postpon|abandon|awarded|walkover|live|running|in\s+progress|half|quarter|period|^ft$|^aet$|^pen$|^awd$|^wo$|^\d+h$)/iu.test(
    String(value ?? "").trim(),
  )
}

function upcomingRecordsForTool(toolName: string, output: unknown): unknown[] {
  if (!upcomingFixtureResolverTools.has(toolName) || isSportsMarketTool(toolName)) return []
  const record = asRecord(output)
  switch (toolName) {
    case "searchUpcomingEvents":
      return Array.isArray(record.events) ? record.events : []
    case "searchEsportsMatches":
      return Array.isArray(output) ? output : Array.isArray(record.events) ? record.events : []
    case "searchFootballMatches":
      return Array.isArray(record.upcomingFixtures) ? record.upcomingFixtures : []
    case "resolveTheSportsDbMatch":
      return Array.isArray(record.events) ? record.events : []
    case "resolveWebMatch":
      return Array.isArray(record.events) ? record.events : []
    case "getFootballDailySchedule":
      return Array.isArray(record.matches) ? record.matches : []
    default:
      return []
  }
}

/**
 * Return only IDs from an explicitly upcoming, server-normalized fixture
 * collection. Arbitrary nested IDs, recent results, live/finished fixtures,
 * market payloads and web-research text never authorize a forecast.
 */
export function collectEligibleUpcomingEventIds(
  toolName: string,
  output: unknown,
  nowMs = Date.now(),
): Set<string> {
  return new Set(eligibleUpcomingEvents(toolName, output, nowMs).map((event) => event.id))
}

function eligibleUpcomingEvents(
  toolName: string,
  output: unknown,
  nowMs: number,
): EligibleUpcomingEvent[] {
  const events: EligibleUpcomingEvent[] = []
  for (const value of upcomingRecordsForTool(toolName, output)) {
    const record = asRecord(value)
    if (record.isUpcoming !== true || isTerminalOrLiveStatus(record.status)) continue
    if (!hasTwoParticipants(record)) continue

    const startTime = record.startTime
    const parsedStart = typeof startTime === "string" ? Date.parse(startTime) : Number.NaN
    if (!Number.isFinite(parsedStart) || parsedStart <= nowMs) continue

    const rawId = record.eventId ?? record.fixtureId ?? record.matchId ?? record.id
    const id = typeof rawId === "string" && rawId.trim()
      ? rawId.trim()
      : typeof rawId === "number" && Number.isFinite(rawId)
        ? String(rawId)
        : null
    const home = participantName(record.home ?? record.homeTeam)
    const away = participantName(record.away ?? record.awayTeam)
    const opponents = Array.isArray(record.opponents)
      ? record.opponents.map(participantName).filter((name): name is string => Boolean(name))
      : []
    if (!id) continue
    if (home && away) events.push({ id, home, away })
    else if (opponents.length >= 2) events.push({ id, home: opponents[0], away: opponents[1] })
  }
  return events
}

export function evidenceAuthorizesUpcomingEvent(
  evidence: unknown[],
  eventId: string,
  nowMs = Date.now(),
): boolean {
  const normalizedEventId = eventId.trim()
  if (!normalizedEventId) return false
  return evidence.some((value) => {
    const record = asRecord(value)
    if (typeof record.toolName !== "string" || !("output" in record)) return false
    return collectEligibleUpcomingEventIds(record.toolName, record.output, nowMs).has(normalizedEventId)
  })
}

function normalizedParticipant(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

export function evidenceAuthorizesUpcomingForecast(
  evidence: unknown[],
  forecast: Readonly<{ eventId: string; home: string; away: string }>,
  nowMs = Date.now(),
): boolean {
  const expectedId = forecast.eventId.trim()
  const expectedHome = normalizedParticipant(forecast.home)
  const expectedAway = normalizedParticipant(forecast.away)
  if (!expectedId || !expectedHome || !expectedAway) return false
  return evidence.some((value) => {
    const record = asRecord(value)
    if (typeof record.toolName !== "string" || !("output" in record)) return false
    return eligibleUpcomingEvents(record.toolName, record.output, nowMs).some((event) =>
      event.id === expectedId &&
      normalizedParticipant(event.home) === expectedHome &&
      normalizedParticipant(event.away) === expectedAway,
    )
  })
}

/** A frozen server forecast is sufficient for the LLM to produce final text. */
export function canFinishSportsAnalysis(state: Readonly<SportsAnalysisToolState>): boolean {
  return !state.analysis || (state.resolvedEventSeen && state.forecastReady)
}

export function allowedSportsTools<T extends string>(
  allTools: readonly T[],
  state: Readonly<SportsAnalysisToolState>,
): T[] {
  if (!state.analysis) return [...allTools]

  // The statistical forecast is calculated by the route immediately after a
  // server-confirmed fixture is selected. It must never be an LLM tool call:
  // the model has no authority to choose the sport metadata used by the
  // calculation or to repeat an already frozen result.
  const nonMarket = allTools.filter((name) =>
    !isSportsMarketTool(name) && name !== SPORTS_FORECAST_TOOL_NAME,
  )
  if (!state.resolvedEventSeen) return nonMarket
  const afterResolution = nonMarket.filter((name) => name !== "searchUpcomingEvents")
  if (!state.forecastReady) return afterResolution
  const afterForecast = afterResolution.filter((name) => name !== SPORTS_FORECAST_TOOL_NAME)
  if (!state.allowMarketComparison) return afterForecast
  return allTools.filter((name) =>
    name !== SPORTS_FORECAST_TOOL_NAME && name !== "searchUpcomingEvents",
  )
}
