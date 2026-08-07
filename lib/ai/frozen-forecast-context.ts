export interface ConfirmedTeamContextEvidence {
  teamName: string
  evidence: unknown
}

export interface ConfirmedTeamContextOptions {
  /** Total fact cap across both sides. */
  maximum?: number
  /** Completed matches retained for each participating team. */
  matchesPerTeam?: number
}

interface CompletedTeamEvent {
  away: string
  awayScore: number
  date: string
  home: string
  homeScore: number
  key: string
}

function textField(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function confirmedScore(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return null
}

function normalized(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function isSameTeam(left: string, right: string): boolean {
  const first = normalized(left)
  const second = normalized(right)
  return Boolean(first && second && (first === second || first.includes(second) || second.includes(first)))
}

function eventDate(record: Record<string, unknown>): string {
  const raw = textField(record.strTimestamp) || textField(record.dateEvent)
  if (!raw) return ""
  const timestamp = Date.parse(raw)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : raw.slice(0, 10)
}

function completedEvents(evidence: unknown): CompletedTeamEvent[] {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return []
  const recentEvents = (evidence as Record<string, unknown>).recentEvents
  if (!Array.isArray(recentEvents)) return []
  const seen = new Set<string>()

  return recentEvents.flatMap((value): CompletedTeamEvent[] => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return []
    const record = value as Record<string, unknown>
    const home = textField(record.strHomeTeam)
    const away = textField(record.strAwayTeam)
    const homeScore = confirmedScore(record.intHomeScore)
    const awayScore = confirmedScore(record.intAwayScore)
    if (!home || !away || homeScore === null || awayScore === null) return []
    const date = eventDate(record)
    const key = textField(record.idEvent) || `${date}|${home}|${away}|${homeScore}:${awayScore}`
    if (seen.has(key)) return []
    seen.add(key)
    return [{ home, away, homeScore, awayScore, date, key }]
  }).sort((left, right) => Date.parse(right.date || "1970-01-01") - Date.parse(left.date || "1970-01-01"))
}

function renderConfirmedTeamContextFact(
  locale: string,
  teamName: string,
  event: CompletedTeamEvent,
): string | null {
  const isHome = isSameTeam(teamName, event.home)
  const isAway = isSameTeam(teamName, event.away)
  if (!isHome && !isAway) return null
  const opponent = isHome ? event.away : event.home
  const teamScore = isHome ? event.homeScore : event.awayScore
  const opponentScore = isHome ? event.awayScore : event.homeScore
  const when = event.date ? `${event.date} — ` : ""

  return locale.toLocaleLowerCase("en").startsWith("ru")
    ? `В подтверждённой истории ${teamName}: ${when}${isHome ? "дома против" : "в гостях у"} ${opponent}, ${teamScore}:${opponentScore}.`
    : `Confirmed recent result for ${teamName}: ${when}${isHome ? "at home against" : "away at"} ${opponent}, ${teamScore}:${opponentScore}.`
}

/**
 * Extracts only completed-score facts from a server-prefetched team context.
 * Empty or null scores are deliberately not coerced to 0:0. Higher analysis
 * modes can retain a bounded recent history for both participants.
 */
export function confirmedTeamContextFacts(
  contexts: readonly ConfirmedTeamContextEvidence[],
  locale: string,
  options: ConfirmedTeamContextOptions = {},
): string[] {
  const maximum = Math.max(0, Math.min(options.maximum ?? 2, 10))
  const matchesPerTeam = Math.max(1, Math.min(options.matchesPerTeam ?? 1, 5))
  const facts: string[] = []
  const seen = new Set<string>()

  for (const { teamName, evidence } of contexts) {
    for (const event of completedEvents(evidence).slice(0, matchesPerTeam)) {
      const fact = renderConfirmedTeamContextFact(locale, teamName, event)
      if (!fact || seen.has(`${teamName}|${event.key}`)) continue
      seen.add(`${teamName}|${event.key}`)
      facts.push(fact)
      if (facts.length >= maximum) return facts
    }
  }

  return facts
}
