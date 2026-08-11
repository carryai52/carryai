type UnknownRecord = Record<string, unknown>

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
  for (const candidate of [record.name, record.teamName, record.displayName]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim()
  }
  return ""
}

function participantNames(event: UnknownRecord): string[] {
  const direct = [event.home, event.away, event.homeTeam, event.awayTeam].map(participantName)
  const listed = Array.isArray(event.participants) ? event.participants.map(participantName) : []
  return [...new Set([...direct, ...listed].map(normalized).filter(Boolean))]
}

function exactParticipantPair(event: UnknownRecord, teams: readonly string[]): boolean {
  const expected = [...new Set(teams.slice(0, 2).map(normalized).filter(Boolean))].sort()
  const actual = participantNames(event).sort()
  return expected.length === 2 && actual.length === 2 && expected.every((team, index) => team === actual[index])
}

/**
 * Selects a classified fixture only when the server returned one unique,
 * exact, upcoming participant pair. Consecutive games between the same teams
 * remain ambiguous and must be resolved by event id/date instead of array
 * order or fuzzy team-name containment.
 */
export function selectUniqueUpcomingEventByTeams(resolved: unknown, teams: readonly string[]): UnknownRecord | null {
  if (!resolved || typeof resolved !== "object" || Array.isArray(resolved)) return null
  const events = Array.isArray((resolved as UnknownRecord).events) ? (resolved as UnknownRecord).events as unknown[] : []
  const matches = events.filter((value): value is UnknownRecord => (
    Boolean(value && typeof value === "object" && !Array.isArray(value))
    && (value as UnknownRecord).isUpcoming === true
    && exactParticipantPair(value as UnknownRecord, teams)
  ))
  return matches.length === 1 ? matches[0] : null
}
