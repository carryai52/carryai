export interface ConfirmedTeamContextEvidence {
  teamName: string
  evidence: unknown
}

function textField(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function confirmedScore(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return null
}

function renderConfirmedTeamContextFact(locale: string, teamName: string, home: string, away: string, score: string): string {
  return locale.toLocaleLowerCase("en").startsWith("ru")
    ? `В подтверждённой истории ${teamName}: ${home} — ${away} ${score}`
    : `Confirmed recent result for ${teamName}: ${home} ${score} ${away}`
}

/**
 * Extracts only completed-score facts from a server-prefetched team context.
 * Empty or null scores are deliberately not coerced to 0:0.
 */
export function confirmedTeamContextFacts(
  contexts: readonly ConfirmedTeamContextEvidence[],
  locale: string,
): string[] {
  const facts: string[] = []
  const seenMatches = new Set<string>()

  for (const { teamName, evidence } of contexts) {
    if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) continue
    const recentEvents = (evidence as Record<string, unknown>).recentEvents
    if (!Array.isArray(recentEvents)) continue
    const event = recentEvents.find((value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false
      const record = value as Record<string, unknown>
      return Boolean(textField(record.strHomeTeam) && textField(record.strAwayTeam))
        && confirmedScore(record.intHomeScore) !== null
        && confirmedScore(record.intAwayScore) !== null
    })
    if (!event || typeof event !== "object" || Array.isArray(event)) continue
    const record = event as Record<string, unknown>
    const home = textField(record.strHomeTeam)
    const away = textField(record.strAwayTeam)
    const homeScore = confirmedScore(record.intHomeScore)
    const awayScore = confirmedScore(record.intAwayScore)
    if (homeScore === null || awayScore === null) continue
    const score = `${homeScore}:${awayScore}`
    const matchKey = `${home}|${away}|${score}`
    if (seenMatches.has(matchKey)) continue
    seenMatches.add(matchKey)
    facts.push(renderConfirmedTeamContextFact(locale, teamName, home, away, score))
    if (facts.length === 2) break
  }

  return facts
}
