export type HistoricalMatchOutcome = "home" | "draw" | "away"

type UnknownRecord = Record<string, unknown>

function normalized(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

export function isTheSportsDbNoResult(event: UnknownRecord): boolean {
  const result = normalized(`${String(event.strResult ?? "")} ${String(event.strStatus ?? "")}`)
  return /\b(?:no result|abandoned|cancelled|canceled|washed out)\b/u.test(result)
}

/**
 * Cricket totals do not identify the match outcome reliably (declarations,
 * DLS, super overs and multi-innings draws). Only provider-authored result or
 * winner fields are accepted as an evaluation target.
 */
export function theSportsDbCricketOutcome(event: UnknownRecord): HistoricalMatchOutcome | null {
  if (isTheSportsDbNoResult(event)) return null
  const result = normalized(`${String(event.strResult ?? "")} ${String(event.strStatus ?? "")}`)
  if (/\b(?:match drawn|drawn match|draw)\b/u.test(result)) return "draw"

  const homeName = normalized(event.strHomeTeam)
  const awayName = normalized(event.strAwayTeam)
  const winnerName = normalized(event.strWinner ?? event.strWinningTeam)
  const winnerId = normalized(event.idWinner ?? event.idWinningTeam)
  const homeId = normalized(event.idHomeTeam)
  const awayId = normalized(event.idAwayTeam)
  if (winnerId && homeId && winnerId === homeId) return "home"
  if (winnerId && awayId && winnerId === awayId) return "away"
  if (winnerName && homeName && winnerName === homeName) return "home"
  if (winnerName && awayName && winnerName === awayName) return "away"
  if (homeName && result.includes(`${homeName} won`)) return "home"
  if (awayName && result.includes(`${awayName} won`)) return "away"
  return null
}
