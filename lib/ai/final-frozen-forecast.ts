import type { AiCarryForecast } from "./forecast-engine"
import type { AnalysisMode } from "./types"

export interface FrozenForecastGenerationInput {
  locale: string
  mode: AnalysisMode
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

export interface FrozenReasoningPolicy {
  instructionEn: string
  instructionRu: string
  maxReasoningChars: number
  maxReasoningBlocks: number
  trustedFactLimit: number
  teamContextFactLimit: number
  teamContextMatchesPerTeam: number
  researchDossierChars: number
  targetWords: readonly [number, number]
}

const FROZEN_REASONING_POLICIES: Readonly<Record<AnalysisMode, FrozenReasoningPolicy>> = {
  instant: {
    instructionEn: "Give at most one short causal reason after the verdict.",
    instructionRu: "Дай максимум одну короткую причинную мысль после вердикта.",
    maxReasoningChars: 600,
    maxReasoningBlocks: 1,
    trustedFactLimit: 2,
    teamContextFactLimit: 2,
    teamContextMatchesPerTeam: 1,
    researchDossierChars: 2_000,
    targetWords: [40, 80],
  },
  medium: {
    instructionEn: "Give 2–3 concrete reasons. Each must follow: fact → what it means → who benefits.",
    instructionRu: "Дай 2–3 конкретные причины. Каждая должна иметь форму: факт → что он означает → кому это даёт преимущество.",
    maxReasoningChars: 1_450,
    maxReasoningBlocks: 3,
    trustedFactLimit: 3,
    teamContextFactLimit: 4,
    teamContextMatchesPerTeam: 2,
    researchDossierChars: 4_000,
    targetWords: [100, 180],
  },
  high: {
    instructionEn: "Give 3–5 reasons when data exists: form, model strength, lineup/availability, matchup, and match context.",
    instructionRu: "Дай 3–5 причин, когда данные доступны: форма, модельная сила, состав/доступность, matchup и контекст матча.",
    maxReasoningChars: 2_400,
    maxReasoningBlocks: 5,
    trustedFactLimit: 5,
    teamContextFactLimit: 6,
    teamContextMatchesPerTeam: 3,
    researchDossierChars: 6_000,
    targetWords: [180, 300],
  },
  full: {
    instructionEn: "Give a full analysis with short paragraphs and, only when verified data exists, sections: Why this percentage; Form; Availability; Matchup; Match context; What works against the favorite; Conclusion.",
    instructionRu: "Сделай полный разбор с короткими абзацами и, только когда есть подтверждённые данные, секциями: Почему такой процент; Форма; Состав и доступность; Сопоставление стилей; Контекст матча; Что играет против фаворита; Итог.",
    maxReasoningChars: 4_400,
    maxReasoningBlocks: 8,
    trustedFactLimit: 10,
    teamContextFactLimit: 10,
    teamContextMatchesPerTeam: 5,
    researchDossierChars: 8_000,
    targetWords: [300, 550],
  },
}

export function frozenReasoningPolicyFor(mode: AnalysisMode): FrozenReasoningPolicy {
  return FROZEN_REASONING_POLICIES[mode]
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

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

/** Immutable diagnostics allow wording about real model inputs, never a new calculation. */
function immutableForecastDiagnostics(input: FrozenForecastGenerationInput) {
  const features = asRecord(input.forecast.features)
  const homeMetrics = asRecord(features.homeMetrics)
  const awayMetrics = asRecord(features.awayMetrics)
  const homeRating = finiteNumber(features.homeRating) ?? finiteNumber(homeMetrics.elo)
  const awayRating = finiteNumber(features.awayRating) ?? finiteNumber(awayMetrics.elo)
  const historyMatchCount = finiteNumber(features.historyMatchCount)
  const forecastRecord = input.forecast as unknown as Record<string, unknown>

  return {
    formulaVersion: input.forecast.formulaVersion,
    coverage: input.forecast.coverage,
    marketUsed: input.forecast.marketUsed,
    historyMatchCount,
    homeRating,
    awayRating,
    expectedGoals: forecastRecord.expectedGoals ?? null,
    likelyScore: forecastRecord.likelyScore ?? null,
    features: input.forecast.features,
    modelMetadata: {
      eventId: input.forecast.eventId,
      home: input.forecast.home,
      away: input.forecast.away,
      model: typeof features.model === "string" ? features.model : null,
      dataSources: Array.isArray(features.sources) ? features.sources : [],
    },
  }
}

function modelFallbackReasons(input: FrozenForecastGenerationInput): string[] {
  const diagnostics = immutableForecastDiagnostics(input)
  const policy = frozenReasoningPolicyFor(input.mode)
  const winner = primaryOutcome(input.forecast)
  const reasons: string[] = []
  const historyCount = diagnostics.historyMatchCount

  if (diagnostics.homeRating !== null && diagnostics.awayRating !== null && diagnostics.homeRating !== diagnostics.awayRating) {
    const leader = diagnostics.homeRating > diagnostics.awayRating ? input.forecast.home : input.forecast.away
    const loser = leader === input.forecast.home ? input.forecast.away : input.forecast.home
    const leaderRating = leader === input.forecast.home ? diagnostics.homeRating : diagnostics.awayRating
    const loserRating = leader === input.forecast.home ? diagnostics.awayRating : diagnostics.homeRating
    reasons.push(isRussian(input.locale)
      ? `В моём расчёте ${leader} имеет более высокий рейтинг (${leaderRating} против ${loserRating}), поэтому модельная сила поддерживает его перевес над ${loser}.`
      : `My calculation rates ${leader} higher (${leaderRating} versus ${loserRating}), so model strength supports its edge over ${loser}.`)
  }

  if (historyCount !== null && historyCount > 0) {
    reasons.push(isRussian(input.locale)
      ? `Расчёт использует ${historyCount} завершённых матчей, поэтому мой выбор ${winner} опирается на серию результатов, а не на один случайный эпизод.`
      : `The calculation uses ${historyCount} completed matches, so my pick of ${winner} rests on a run of results rather than one isolated game.`)
  }

  return reasons.slice(0, policy.maxReasoningBlocks)
}

function isSafeReason(line: string): boolean {
  return line.length >= 32 && line.length <= 620
    && !/https?:\/\/|\b(?:api|provider|source|sources|odds|bookmaker|betting|market)\b|ссылк|источник|апи|коэфф|букмек|ставк|риск|неопредел|не может|может изменить/iu.test(line)
    && !/\d{1,3}(?:[.,]\d+)?\s*%/u.test(line)
}

function isLocalLanguageFact(line: string, locale: string): boolean {
  return !isRussian(locale) || /\p{Script=Cyrillic}/u.test(line)
}

function isFullHeading(line: string, locale: string): boolean {
  const clean = line.replace(/^\s*#{1,4}\s*/u, "").replace(/[:.]+$/u, "").trim()
  if (clean.length === 0 || clean.length > 72) return false
  const russianHeadings = /^(?:почему такой процент|форма|состав(?:\s*\/\s*доступность)?|состав и доступность|сопоставление стилей|контекст матча|что играет против фаворита|итог)$/iu
  const englishHeadings = /^(?:why this percentage|form|availability|lineup availability|matchup|match context|what works against the favorite|conclusion)$/iu
  return isRussian(locale) ? russianHeadings.test(clean) : englishHeadings.test(clean)
}

function hasCausalExplanation(line: string): boolean {
  return /(?:потому|поэтому|значит|да[её]т|даёт|помога|огранич|поддерж|усили|сниж|повыш|преимущ|важн|в пользу|не позволяет|отража|показыва|свидетел|из-за|благодаря|because|therefore|which means|this means|so it|helps|limits|supports|strengthens|reduces|increases|advantage|favors|matters|important|does not support)/iu.test(line)
}

function falselyAttributesContextToModel(line: string): boolean {
  const compact = line.toLocaleLowerCase("en")
  if (/(?:не\s+(?:математическ|фактор(?:ом)? расч[её]та|входит в расч[её]т|использ\S* в модел|меняет расч[её]т)|does not (?:change|drive|determine) (?:the )?(?:model|calculation|probability))/iu.test(compact)) return false
  const context = /(?:травм|состав|доступн|новост|инсайд|соцсет|lineup|injur|availability|news|social)/iu.test(compact)
  const model = /(?:вероятност|процент|шанс|модель|расч[её]т|mathematical|probabilit|percent|chance|model|calculation)/iu.test(compact)
  const cause = /(?:созда|формир|определ|рассчит|увелич|снижа|повыша|объясня|прив[её]л|caus|creat|driv|calculat|rais|lower|determin)/iu.test(compact)
  return context && model && cause
}

type ReasoningProvenance = "model" | "context"

interface ParsedReasoningLine {
  provenance: ReasoningProvenance | null
  text: string
}

function normalizedReasoningLine(value: string): ParsedReasoningLine {
  const line = value
    .replace(/^\s*(?:[-*•]|\d+[.)])\s*/u, "")
    .replace(/\s+/gu, " ")
    .trim()
  const model = line.match(/^(?:model|модель)(?:\s+reason)?:\s*(.+)$/iu)
  if (model) return { provenance: "model", text: model[1].trim() }
  const context = line.match(/^(?:context|контекст)(?:\s+evidence)?:\s*(.+)$/iu)
  if (context) return { provenance: "context", text: context[1].trim() }
  return { provenance: null, text: line }
}

function hasModelEvidenceSignal(line: string, input: FrozenForecastGenerationInput): boolean {
  const diagnostics = immutableForecastDiagnostics(input)
  const features = asRecord(input.forecast.features)
  const homeMetrics = asRecord(features.homeMetrics)
  const awayMetrics = asRecord(features.awayMetrics)
  const numericalSignals = [diagnostics.historyMatchCount, diagnostics.homeRating, diagnostics.awayRating]
    .filter((value): value is number => value !== null)
    .map(String)
  const hasTeamMetrics = Object.keys(homeMetrics).length > 0 || Object.keys(awayMetrics).length > 0
  const hasExpectedGoals = diagnostics.expectedGoals !== null
  const patterns = [
    diagnostics.homeRating !== null || diagnostics.awayRating !== null
      ? /(?:elo|рейтинг|rating)/iu
      : null,
    diagnostics.historyMatchCount !== null
      ? /(?:истори[яи]|заверш[её]нн(?:ых|ые) матч|history|completed matches)/iu
      : null,
    hasTeamMetrics
      ? /(?:атака|оборона|форма|attack|defen[cs]e|form)/iu
      : null,
    Object.prototype.hasOwnProperty.call(features, "homeAdvantage") || Object.prototype.hasOwnProperty.call(features, "homeEloAdvantage")
      ? /(?:home advantage|домашн(?:ее|ий) преимуществ)/iu
      : null,
    hasExpectedGoals
      ? /(?:expected goals|ожидаем(?:ые|ых) гол)/iu
      : null,
  ].filter((pattern): pattern is RegExp => pattern !== null)
  return numericalSignals.some((value) => new RegExp(`\\b${value}\\b`, "u").test(line)) || patterns.some((pattern) => pattern.test(line))
}

function isSupportedModelReason(line: string, input: FrozenForecastGenerationInput): boolean {
  const externalContext = /(?:травм|состав|доступн|новост|инсайд|соцсет|lineup|injur|availability|news|social)/iu.test(line)
  return !externalContext && hasModelEvidenceSignal(line, input) && !falselyAttributesContextToModel(line)
}

function isContextualReason(line: string): boolean {
  return !/(?:вероятност|процент|шанс|модель|расч[её]т|mathematical|probabilit|percent|chance|model|calculation)/iu.test(line)
}

function safeReasoning(value: string, input: FrozenForecastGenerationInput): string[] {
  const policy = frozenReasoningPolicyFor(input.mode)
  const output: string[] = []
  let contentBlocks = 0
  let contentChars = 0

  for (const rawLine of value.split(/\r?\n/gu)) {
    const parsed = normalizedReasoningLine(rawLine)
    const line = parsed.text
    if (!line) continue
    if (input.mode === "full" && isFullHeading(line, input.locale)) {
      output.push(`### ${line.replace(/[:.]+$/u, "")}`)
      continue
    }
    if (
      contentBlocks >= policy.maxReasoningBlocks ||
      contentChars + line.length > policy.maxReasoningChars ||
      !isSafeReason(line) ||
      !isLocalLanguageFact(line, input.locale) ||
      !hasCausalExplanation(line) ||
      !parsed.provenance ||
      (parsed.provenance === "model" && !isSupportedModelReason(line, input)) ||
      (parsed.provenance === "context" && !isContextualReason(line))
    ) continue
    const terminated = line.endsWith(".") || line.endsWith("!") || line.endsWith("?") ? line : `${line}.`
    // Full is intentionally rendered as compact section paragraphs instead
    // of an eight-item bullet dump.
    output.push(input.mode === "full" ? terminated : `• ${terminated}`)
    contentBlocks += 1
    contentChars += line.length
  }

  // Avoid a section title when all of its content was rejected. A later
  // section's valid paragraph must not keep an earlier empty heading alive.
  const pruned: string[] = []
  let sectionHasContent = false
  for (let index = output.length - 1; index >= 0; index -= 1) {
    const block = output[index]
    if (block.startsWith("### ")) {
      if (sectionHasContent) pruned.unshift(block)
      sectionHasContent = false
    } else {
      pruned.unshift(block)
      sectionHasContent = true
    }
  }
  return pruned
}

function safeContextualFacts(input: FrozenForecastGenerationInput): string[] {
  const suppliedFacts = input.verifiedFacts?.length
    ? input.verifiedFacts
    : input.researchDossier?.split(/\r?\n/gu) ?? []
  return suppliedFacts
    .map((fact) => fact.replace(/^\s*(?:[-*•]|\d+[.)])\s*/u, "").replace(/\s+/gu, " ").trim())
    .filter((fact) => fact.length >= 18 && fact.length <= 320)
    .filter((fact) => isLocalLanguageFact(fact, input.locale))
    .filter((fact) => !/https?:\/\/|\b(?:api|provider|source|sources|odds|bookmaker|betting|market)\b|ссылк|источник|апи|коэфф|букмек|ставк/iu.test(fact))
    .filter((fact, index, all) => all.indexOf(fact) === index)
}

function contextualFallbackReasons(input: FrozenForecastGenerationInput, limit: number): string[] {
  return safeContextualFacts(input)
    .slice(0, Math.max(0, limit))
    .map((fact) => isRussian(input.locale)
      ? `Я учитываю этот факт как актуальный контекст моего выбора: ${fact} Он дополняет картину матча, не изменяя уже рассчитанные шансы.`
      : `I use this as current context for my pick: ${fact} It adds match context without changing the already calculated probabilities.`)
}

/**
 * Deterministic renderer for a forecast that has already been calculated.
 * It never invokes a provider, computes a new probability, or consumes odds.
 */
export function renderFrozenForecastFallback(input: FrozenForecastGenerationInput): string {
  const policy = frozenReasoningPolicyFor(input.mode)
  const modelReasons = modelFallbackReasons(input)
  const contextualReasons = contextualFallbackReasons(input, policy.maxReasoningBlocks - modelReasons.length)
  if (input.mode !== "full") {
    return [...serverHeader(input), ...modelReasons, ...contextualReasons].join("\n\n")
  }
  return [
    ...serverHeader(input),
    ...(modelReasons.length > 0 ? ["### Почему такой процент", ...modelReasons] : []),
    ...(contextualReasons.length > 0 ? ["### Контекст матча", ...contextualReasons] : []),
  ].join("\n\n")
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

function modeInstruction(mode: AnalysisMode, locale: string): string {
  const policy = frozenReasoningPolicyFor(mode)
  const [minimumWords, maximumWords] = policy.targetWords
  const instruction = isRussian(locale) ? policy.instructionRu : policy.instructionEn
  return `Selected depth: ${mode.toUpperCase()}. Aim for roughly ${minimumWords}-${maximumWords} words in the complete answer when evidence supports it. ${instruction} Do not pad missing sections.`
}

function finalFrozenForecastSystemPrompt(input: FrozenForecastGenerationInput): string {
  const language = isRussian(input.locale) ? "Russian" : "the user's language"
  return [
    "You are Carry, a decisive sports forecaster.",
    `Return only the reasoning section in ${language}; the server renders the fixture, winner, and immutable probabilities. Do not repeat or alter them.`,
    modeInstruction(input.mode, input.locale),
    "Every factual argument must explain why it matters, who it helps or limits, and how strongly it supports or constrains my pick. Never output a bare score, result, injury, or news item as a reason.",
    "MODEL REASONS: explain a mathematical reason only when it is explicitly present in MODEL DIAGNOSTICS. The statistical model uses only those frozen inputs.",
    "CONTEXTUAL EVIDENCE: news, availability, lineups, and fresh facts are context or a consistency check unless they appear in MODEL DIAGNOSTICS. They must never be presented as the mathematical cause of the frozen percentage.",
    "Prefix every reasoning paragraph with MODEL: or CONTEXT:. MODEL paragraphs must use a real diagnostic input; CONTEXT paragraphs must not mention the model, calculation, probability, percentage, or edge. Those prefixes are removed before the user sees the answer.",
    "Use only concrete sporting facts from the server-filtered contextual dossier. If no safe fact supports a section, omit that section instead of inventing it.",
    "Never mention sources, links, search, APIs, providers, odds, markets, uncertainty, risks, or other analysts. Never paste raw excerpts, invent facts, state percentages, or add a separate verdict.",
  ].join("\n")
}

function finalFrozenForecastPrompt(input: FrozenForecastGenerationInput): string {
  const policy = frozenReasoningPolicyFor(input.mode)
  const contextualDossier = input.researchDossier?.trim() || input.verifiedFacts?.join("\n").trim() || ""
  return [
    `IMMUTABLE FIXTURE DATA:\n${JSON.stringify(immutableFixtureData(input))}`,
    `IMMUTABLE SERVER FORECAST — DO NOT CHANGE:\n${JSON.stringify({
      winner: primaryOutcome(input.forecast),
      probabilities: probabilityEntries(input.forecast),
    })}`,
    `MODEL DIAGNOSTICS — READ-ONLY EVIDENCE FOR MODEL REASONS:\n${JSON.stringify(immutableForecastDiagnostics(input))}`,
    contextualDossier
      ? `SERVER-FILTERED CONTEXTUAL EVIDENCE — NOT A MATHEMATICAL CAUSE OF THE FROZEN PERCENTAGE:\n${contextualDossier.slice(0, policy.researchDossierChars)}`
      : "SERVER-FILTERED CONTEXTUAL EVIDENCE: none",
  ].join("\n\n")
}

function timeoutError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /timeout|timed out|abort|aborted|deadline/iu.test(message)
}

/**
 * One-shot final generation. The model may supply causal wording only; a model
 * failure falls back to the already-computed server forecast instead of
 * treating that forecast as failed.
 */
export async function finalFrozenForecastGeneration(
  input: FrozenForecastGenerationInput,
  dependencies: FrozenForecastGenerationDependencies,
): Promise<FrozenForecastGenerationResult> {
  try {
    const reasoning = await dependencies.generateReasoning({
      system: finalFrozenForecastSystemPrompt(input),
      prompt: finalFrozenForecastPrompt(input),
    })
    return {
      answer: [...serverHeader(input), ...safeReasoning(reasoning, input)].join("\n\n"),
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
