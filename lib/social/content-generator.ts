import type { SocialDraft, SocialPrediction } from "./types"

export const SOCIAL_CHARACTER_LIMITS = { threads: 500 } as const
const disclaimer = "Прогноз основан на данных и не гарантирует результат."

type ThreadsDiscoverySeed = Partial<Pick<SocialPrediction, "sport" | "league" | "homeTeam" | "awayTeam" | "prediction">>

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

function normalizeQuery(value: string) {
  return value.replace(/\s+/gu, " ").trim()
}

function uniqueQueries(values: string[], limit: number) {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const query = normalizeQuery(value)
    const key = query.toLocaleLowerCase("ru")
    if (!query || seen.has(key)) continue
    seen.add(key)
    result.push(query)
    if (result.length >= limit) break
  }
  return result
}

function genericSportQueries(query: string) {
  const normalized = query.toLocaleLowerCase("ru")
  const variants: string[] = []
  if (/футбол|soccer|football/u.test(normalized)) {
    variants.push("football prediction", "soccer prediction", "футбол прогноз")
  }
  if (/баскетбол|basketball|nba/u.test(normalized)) {
    variants.push("basketball prediction", "NBA prediction", "баскетбол прогноз")
  }
  if (/матч|match|game/u.test(normalized)) {
    variants.push("match prediction", "game prediction", "прогноз на матч")
  }
  if (/прогноз|prediction/u.test(normalized)) {
    variants.push("sports prediction", "прогноз спорт")
  }
  return variants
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
  return generateThreadsDiscoveryQueries(prediction, "", 4)
}

export function generateThreadsDiscoveryQueries(seed: ThreadsDiscoverySeed, extraQuery = "", limit = 8) {
  const home = normalizeQuery(seed.homeTeam ?? "")
  const away = normalizeQuery(seed.awayTeam ?? "")
  const league = normalizeQuery(seed.league ?? "")
  const sport = normalizeQuery(seed.sport ?? "")
  const extra = normalizeQuery(extraQuery)
  const teams = [home, away].filter(Boolean)
  const base = teams.length === 2 ? `${teams[0]} ${teams[1]}` : teams.join(" ")

  const candidates = [
    extra,
    ...genericSportQueries(extra),
    base,
    teams.length === 2 ? `${teams[0]} vs ${teams[1]}` : "",
    [base, league].filter(Boolean).join(" "),
    [base, sport, "prediction"].filter(Boolean).join(" "),
    [base, "прогноз"].filter(Boolean).join(" "),
    [home, away, league, "прогноз"].filter(Boolean).join(" "),
    [home, away, "prediction"].filter(Boolean).join(" "),
    [league, sport, "prediction"].filter(Boolean).join(" "),
    ...genericSportQueries([sport, league, base].filter(Boolean).join(" ")),
  ]

  return uniqueQueries(candidates, limit)
}

export function threadsSearchUrl(query: string) {
  return `https://www.threads.net/search?q=${encodeURIComponent(query)}`
}
