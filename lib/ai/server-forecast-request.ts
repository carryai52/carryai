/** Immutable identity copied only from a server-confirmed upcoming event. */
export interface ServerForecastRequest {
  eventId: string
  sport: string
  sportKey: string
  tournament?: string
  home: string
  away: string
  startTime: string
  /** Server/provider revision for lineup, injury or fixture updates. */
  dataSnapshotVersion?: string
}

function textField(value: unknown) {
  return typeof value === "string" ? value.trim() : ""
}

function identifierField(value: unknown) {
  if (typeof value === "string") return value.trim()
  return typeof value === "number" && Number.isFinite(value) ? String(value) : ""
}

function participantName(value: unknown) {
  if (typeof value === "string") return value.trim()
  if (!value || typeof value !== "object" || Array.isArray(value)) return ""
  const record = value as Record<string, unknown>
  return textField(record.name) || textField(record.teamName) || textField(record.displayName)
}

function eventParticipantNames(value: Record<string, unknown>) {
  const direct = [
    participantName(value.home),
    participantName(value.away),
    participantName(value.homeTeam),
    participantName(value.awayTeam),
  ]
  const participants = Array.isArray(value.participants)
    ? value.participants.map(participantName)
    : []
  return [...direct, ...participants].filter(Boolean)
}

/**
 * Converts only a server-resolved, explicitly upcoming event into the input
 * accepted by the statistical service. Browser hints and LLM tool arguments
 * never reach this boundary.
 */
export function serverForecastRequestFromConfirmedEvent(event: unknown): ServerForecastRequest | null {
  if (!event || typeof event !== "object" || Array.isArray(event)) return null
  const record = event as Record<string, unknown>
  if (record.isUpcoming !== true) return null
  // A web page may confirm both participants and kickoff without declaring
  // which side is home. Keep that event for grounded qualitative analysis,
  // but never let listing/question order create a statistical home effect.
  if (record.homeAwayConfirmed === false) return null

  const eventId = identifierField(record.eventId)
    || identifierField(record.fixtureId)
    || identifierField(record.matchId)
    || identifierField(record.id)
  const sport = textField(record.sport)
  const sportKey = textField(record.sportKey)
  const tournament = textField(record.tournament) || textField(record.league)
  const startTime = textField(record.startTime)
  const dataSnapshotVersion = textField(record.dataSnapshotVersion)
    || textField(record.updatedAt)
    || textField(record.lastUpdate)
  const [home, away] = eventParticipantNames(record)
  if (!eventId || !sport || !sportKey || !home || !away || home === away || !Number.isFinite(Date.parse(startTime))) {
    return null
  }
  return {
    eventId,
    sport,
    sportKey,
    ...(tournament ? { tournament } : {}),
    home,
    away,
    startTime,
    ...(dataSnapshotVersion ? { dataSnapshotVersion } : {}),
  }
}
