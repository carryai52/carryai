import type { AiCarryForecast } from "./forecast-engine"

export interface FrozenForecastGenerationInput {
  locale: string
  /** The server-confirmed fixture. This is data, not a model instruction. */
  exactEvent: Record<string, unknown>
  /** Immutable result of the server statistical model. */
  forecast: AiCarryForecast
  /** Facts that have already passed a server-side verification boundary. */
  verifiedFacts?: readonly string[]
  /** Bounded research dossier; it can inform wording but cannot change the forecast. */
  researchDossier?: string
}

export interface FrozenReasoningRequest {
  system: string
  prompt: string
}

export interface FrozenForecastGenerationDependencies {
  generateReasoning: (request: FrozenReasoningRequest) => Promise<string>
}

export interface FrozenForecastGenerationResult {
  answer: string
  fallbackRendererUsed: boolean
  generationTimedOut: boolean
  generationError?: unknown
}

function isRussian(locale: string): boolean {
  return locale.toLocaleLowerCase("en").startsWith("ru")
}

function normalized(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/\s+/gu, " ")
    .trim()
}

function isDraw(label: string): boolean {
  return ["draw", "ничья", "empate", "unentschieden", "match nul", "beraberlik"].includes(normalized(label))
}

function probabilityEntries(forecast: AiCarryForecast): Array<[string, number]> {
  const entries = Object.entries(forecast.probabilities)
    .filter((entry): entry is [string, number] => Boolean(entry[0].trim()) && Number.isFinite(entry[1]))

  const home = entries.filter(([label]) => normalized(label) === normalized(forecast.home))
  const draw = entries.filter(([label]) => isDraw(label))
  const away = entries.filter(([label]) => normalized(label) === normalized(forecast.away))
  const known = new Set([...home, ...draw, ...away].map(([label]) => label))
  return [...home, ...draw, ...away, ...entries.filter(([label]) => !known.has(label))]
}

function primaryOutcome(forecast: AiCarryForecast): string {
  return probabilityEntries(forecast)
    .slice()
    .sort((left, right) => right[1] - left[1])[0]?.[0] ?? forecast.home
}

function serverHeader(input: FrozenForecastGenerationInput): string[] {
  const winner = primaryOutcome(input.forecast)
  const entries = probabilityEntries(input.forecast)
  const probabilityLine = entries.map(([label, probability]) => `${label} ${probability}%`).join(" — ")

  if (isRussian(input.locale)) {
    return [
      isDraw(winner) ? "Я считаю, что матч завершится вничью." : `Я считаю, что победит ${winner}.`,
      `Я оцениваю шансы так: **${probabilityLine}**.`,
    ]
  }

  return [
    isDraw(winner) ? "I think the match will end in a draw." : `I think ${winner} will win.`,
    `I rate the chances as: **${probabilityLine}**.`,
  ]
}

function isSafeReason(line: string): boolean {
  return line.length >= 18 && line.length <= 260
    && !/https?:\/\/|\b(?:api|provider|source|sources|odds|bookmaker|betting|market)\b|ссылк|источник|апи|коэфф|букмек|ставк|риск|неопредел|не может|может изменить/iu.test(line)
    && !/\d{1,3}(?:[.,]\d+)?\s*%/u.test(line)
}

function isLocalLanguageFact(line: string, locale: string): boolean {
  return !isRussian(locale) || /\p{Script=Cyrillic}/u.test(line)
}

function safeBulletLines(lines: readonly string[], locale: string, removeBulletPrefix = false): string[] {
  return lines
    .map((line) => {
      const withoutBullet = removeBulletPrefix
        ? line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/u, "")
        : line
      return withoutBullet.replace(/\s+/gu, " ").trim()
    })
    .filter(isSafeReason)
    .filter((line) => isLocalLanguageFact(line, locale))
    .filter((line, index, all) => all.indexOf(line) === index)
    .slice(0, 2)
    .map((line) => `• ${line.endsWith(".") || line.endsWith("!") || line.endsWith("?") ? line : `${line}.`}`)
}

function safeReasoning(value: string, locale: string): string[] {
  return safeBulletLines(value.split(/\r?\n/gu), locale, true)
}

function safeVerifiedFacts(input: FrozenForecastGenerationInput): string[] {
  return safeBulletLines(input.verifiedFacts ?? [], input.locale)
}

/**
 * Deterministic renderer for a forecast that has already been calculated.
 * It never invokes a provider, computes a new probability, or consumes odds.
 */
export function renderFrozenForecastFallback(input: FrozenForecastGenerationInput): string {
  return [...serverHeader(input), ...safeVerifiedFacts(input)].join("\n\n")
}

/** Verifies the server-owned parts before a frozen forecast is published. */
export function isValidFrozenForecastRender(
  input: FrozenForecastGenerationInput,
  answer: string,
): boolean {
  const header = serverHeader(input).join("\n\n")
  if (!answer.startsWith(header)) return false
  const reasoning = answer.slice(header.length)
  return !/\d{1,3}(?:[.,]\d+)?\s*%/u.test(reasoning)
}

function immutableFixtureData(input: FrozenForecastGenerationInput) {
  const event = input.exactEvent
  return {
    eventId: typeof event.eventId === "string" || typeof event.eventId === "number" ? String(event.eventId) : input.forecast.eventId,
    sport: typeof event.sport === "string" ? event.sport : "",
    sportKey: typeof event.sportKey === "string" ? event.sportKey : "",
    startTime: typeof event.startTime === "string" ? event.startTime : "",
    home: input.forecast.home,
    away: input.forecast.away,
  }
}

function finalFrozenForecastSystemPrompt(locale: string): string {
  const language = isRussian(locale) ? "Russian" : "the user's language"
  return [
    "You are Carry, a decisive sports forecaster.",
    `Return only the reasoning section in ${language}: zero, one, or two short bullet points.`,
    "The server renders the fixture, winner, and immutable probabilities. Do not repeat or alter them.",
    "Use only concrete sporting facts from the server-filtered trusted dossier. If none are safe, return an empty response.",
    "Never mention sources, links, search, APIs, providers, odds, markets, uncertainty, risks, or other analysts.",
    "Never paste raw excerpts, invent facts, state percentages, or add a title, conclusion, or score.",
  ].join("\n")
}

function finalFrozenForecastPrompt(input: FrozenForecastGenerationInput): string {
  return [
    `IMMUTABLE FIXTURE DATA:\n${JSON.stringify(immutableFixtureData(input))}`,
    `IMMUTABLE SERVER FORECAST — DO NOT CHANGE:\n${JSON.stringify({
      winner: primaryOutcome(input.forecast),
      probabilities: probabilityEntries(input.forecast),
    })}`,
    input.researchDossier?.trim()
      ? `TRUSTED FACT DOSSIER:\n${input.researchDossier.slice(0, 8_000)}`
      : "TRUSTED FACT DOSSIER: none",
  ].join("\n\n")
}

function timeoutError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /timeout|timed out|abort|aborted|deadline/iu.test(message)
}

/**
 * One-shot final generation. The model may supply wording only; a model
 * failure falls back to the already-computed server forecast instead of
 * treating that forecast as failed.
 */
export async function finalFrozenForecastGeneration(
  input: FrozenForecastGenerationInput,
  dependencies: FrozenForecastGenerationDependencies,
): Promise<FrozenForecastGenerationResult> {
  try {
    const reasoning = await dependencies.generateReasoning({
      system: finalFrozenForecastSystemPrompt(input.locale),
      prompt: finalFrozenForecastPrompt(input),
    })
    return {
      answer: [...serverHeader(input), ...safeReasoning(reasoning, input.locale)].join("\n\n"),
      fallbackRendererUsed: false,
      generationTimedOut: false,
    }
  } catch (generationError) {
    return {
      answer: renderFrozenForecastFallback(input),
      fallbackRendererUsed: true,
      generationTimedOut: timeoutError(generationError),
      generationError,
    }
  }
}
