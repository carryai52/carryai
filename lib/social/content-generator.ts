import type { SocialDraft, SocialPrediction } from "./types"

export const SOCIAL_CHARACTER_LIMITS = { threads: 500 } as const
const disclaimer = "Прогноз основан на данных и не гарантирует результат."

function truncateWithoutSplittingUnicode(input: string, maxLength: number) {
  if (input.length <= maxLength) return input
  let result = ""
  for (const character of input) {
    if ((result + character).length > maxLength - 1) break
    result += character
  }
  return `${result.trimEnd()}…`
}

function addDisclaimer(body: string, limit: number) {
  const suffix = `\n\n${disclaimer}`
  return `${truncateWithoutSplittingUnicode(body, limit - suffix.length)}${suffix}`
}

export function generateSocialDrafts(prediction: SocialPrediction): SocialDraft[] {
  const probability = prediction.probability === undefined ? "" : ` · ${Math.round(prediction.probability * 100)}%`
  const match = `${prediction.homeTeam} — ${prediction.awayTeam}`
  const reasons = prediction.reasons.filter(Boolean)
  const details = reasons.length ? `\n\nПочему модель так считает:\n${reasons.map((reason) => `• ${reason}`).join("\n")}` : ""
  const threadsBody = `${match}\n${prediction.league}\n\nПрогноз AICarry: ${prediction.prediction}${probability}${details}`
  return [{ platform: "threads", content: addDisclaimer(threadsBody, SOCIAL_CHARACTER_LIMITS.threads) }]
}

export function generateThreadsSearchQueries(prediction: SocialPrediction) {
  const teams = [prediction.homeTeam.trim(), prediction.awayTeam.trim()].filter(Boolean)
  const league = prediction.league.trim()
  const sport = prediction.sport.trim()
  const base = teams.length === 2 ? `${teams[0]} ${teams[1]}` : teams.join(" ")
  return [
    base,
    [base, league].filter(Boolean).join(" "),
    [base, sport, "prediction"].filter(Boolean).join(" "),
    [base, "прогноз"].filter(Boolean).join(" "),
  ].filter((query, index, all) => query && all.indexOf(query) === index)
}

export function threadsSearchUrl(query: string) {
  return `https://www.threads.net/search?q=${encodeURIComponent(query)}`
}
