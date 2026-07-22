import type { SocialDraft, SocialPrediction } from "./types"

export const SOCIAL_CHARACTER_LIMITS = { x: 280, threads: 500 } as const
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
  const xBody = `${match}\nПрогноз AICarry: ${prediction.prediction}${probability}${reasons[0] ? `\n${reasons[0]}` : ""}`
  const details = reasons.length ? `\n\nПочему модель так считает:\n${reasons.map((reason) => `• ${reason}`).join("\n")}` : ""
  const threadsBody = `${match}\n${prediction.league}\n\nПрогноз AICarry: ${prediction.prediction}${probability}${details}`
  return [
    { platform: "x", content: addDisclaimer(xBody, SOCIAL_CHARACTER_LIMITS.x) },
    { platform: "threads", content: addDisclaimer(threadsBody, SOCIAL_CHARACTER_LIMITS.threads) },
  ]
}
