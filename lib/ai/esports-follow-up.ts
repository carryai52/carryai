import type { MatchSummaryData } from "./types"

export interface EsportsSeriesScoreInput {
  locale: string
  event: {
    home: string
    away: string
    bestOf?: number
  }
  probabilities: Record<string, number>
}

function normalized(value: string): string {
  return value.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en").trim()
}

function probabilityFor(probabilities: Record<string, number>, participant: string): number | null {
  const expected = normalized(participant)
  const value = Object.entries(probabilities).find(([name]) => normalized(name) === expected)?.[1]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

export function normalizeEsportsBestOf(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 9 && parsed % 2 === 1 ? parsed : undefined
}

export function esportsBestOfFromEvent(event: Record<string, unknown>, fallback?: number): number | undefined {
  for (const value of [event.bestOf, event.numberOfGames, event.number_of_games, fallback]) {
    const bestOf = normalizeEsportsBestOf(value)
    if (bestOf) return bestOf
  }
  const format = String(event.matchType ?? event.match_type ?? event.format ?? "")
  return normalizeEsportsBestOf(format.match(/(?:best[\s_-]*of|bo)\s*([13579])/iu)?.[1])
}

export function isEsportsSeriesScoreQuestion(text: string): boolean {
  return /(?:сч[её]т(?:а)?\s+серии|series\s+score|score\s+of\s+the\s+series)/iu.test(text)
}

export function isEsportsSeriesScoreFollowUp(text: string, summary: MatchSummaryData | null): boolean {
  return Boolean(summary?.sportKey?.startsWith("esports_") && isEsportsSeriesScoreQuestion(text))
}

function likelyWinningScore(bestOf: number, winnerProbability: number): [number, number] {
  const required = Math.floor(bestOf / 2) + 1
  if (bestOf === 1) return [1, 0]
  if (winnerProbability >= 72) return [required, 0]
  if (winnerProbability >= 62 && required >= 3) return [required, 1]
  return [required, required - 1]
}

/**
 * Server-owned rendering for a score follow-up. It reuses the immutable match
 * probabilities and the provider-confirmed best-of format; it never asks an
 * LLM to invent a map score or recalculate the winner.
 */
export function renderEsportsSeriesScoreFollowUp(input: EsportsSeriesScoreInput): string {
  const homeProbability = probabilityFor(input.probabilities, input.event.home)
  const awayProbability = probabilityFor(input.probabilities, input.event.away)
  if (homeProbability === null || awayProbability === null) throw new Error("series_score_probability_mismatch")
  const bestOf = normalizeEsportsBestOf(input.event.bestOf)
  if (!bestOf) throw new Error("series_format_unavailable")

  const homeWins = homeProbability >= awayProbability
  const winner = homeWins ? input.event.home : input.event.away
  const loser = homeWins ? input.event.away : input.event.home
  const winnerProbability = homeWins ? homeProbability : awayProbability
  const [winnerMaps, loserMaps] = likelyWinningScore(bestOf, winnerProbability)
  const language = input.locale.toLocaleLowerCase("en").split(/[-_]/u)[0]

  if (language === "ru") {
    const format = bestOf === 1
      ? "Это BO1: исход решает одна карта."
      : `Формат BO${bestOf} требует ${Math.floor(bestOf / 2) + 1} побед по картам.`
    return [
      `Я предсказываю счёт серии: **${winner} ${winnerMaps}:${loserMaps} ${loser}**.`,
      format,
      `Моя оценка матча остаётся прежней: **${input.event.home} ${homeProbability}% — ${input.event.away} ${awayProbability}%**. Мой выбор — ${winner}.`,
    ].join("\n\n")
  }

  const format = bestOf === 1
    ? "This is a BO1, so one map decides the match."
    : `A BO${bestOf} requires ${Math.floor(bestOf / 2) + 1} map wins.`
  return [
    `I predict the series score: **${winner} ${winnerMaps}:${loserMaps} ${loser}**.`,
    format,
    `My match estimate remains **${input.event.home} ${homeProbability}% — ${input.event.away} ${awayProbability}%**. My pick is ${winner}.`,
  ].join("\n\n")
}
