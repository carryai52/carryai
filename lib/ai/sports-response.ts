import { evidenceAuthorizesUpcomingForecast } from "./sports-tool-policy"

export interface SportsAnalysisIntent {
  isSportsQuery: boolean
  isSportsAnalysis: boolean
  forceDailyFootballSlate: boolean
  contract: SportsAnalysisContract
}

export type SportsAnalysisIssue =
  | "available-matches"
  | "forecast-evidence"
  | "independent-model"
  | "market-derived-probabilities"
  | "model-attribution"
  | "boilerplate"
  | "probability-mismatch"
  | "probabilities"
  | "reasoning"
  | "uncertainty"

export interface SportsAnalysisContract {
  requiresProbabilities: boolean
  requiresReasoning: boolean
  requiresUncertainty: boolean
  requiresIndependentModel?: boolean
}

export function createSportsAnalysisContract(required: boolean): SportsAnalysisContract {
  return {
    requiresProbabilities: required,
    requiresReasoning: required,
    requiresUncertainty: required,
    requiresIndependentModel: required,
  }
}

const sportsQueryPattern =
  /(?:ставк|коэффиц|прогноз|исход|шанс|кто\s+выигра|победит|матч|расписан|турнир|лига|команд|value\s*bet|best\s*bet|odds|prediction|forecast|chance|who\s+(?:will\s+)?win|match|fixture|tournament|league|team)/iu
const predictionAnalysisPattern =
  /(?:ставк|коэффиц|прогноз|исход|шанс(?:ы|ов|а)?\s+(?:на\s+)?(?:побед|ничь)|кто\s+выигра|кто\s+победит|\bпобедит\b|анализ\s+матч|разбор\s+матч|какой\s+будет\s+сч[её]т|value\s*bet|best\s*bet|odds|prediction|forecast|win\s+probabilit|chances?\s+of\s+winning|who\s+(?:will\s+)?win|match\s+analysis)/iu
const broadRecommendationPattern =
  /(?:сам(?:ая|ую|ый|ого)?\s+выгодн|лучш(?:ая|ую|ий|его)?\s+ставк|выгодн(?:ая|ую|ый)?\s+ставк|что\s+(?:лучше\s+)?поставить|best\s*bet|value\s*bet|most\s+valuable\s+bet|what\s+to\s+bet)/iu
const dateWidePattern =
  /(?:сегодня|завтра|на\s+(?:сегодня|завтра)|today|tomorrow|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b)/iu
const otherSportPattern =
  /(?:cs\s*2|csgo|dota\s*2|valorant|league\s+of\s+legends|\blol\b|баскетбол|basketball|\bnba\b|хокке|hockey|теннис|tennis|mma|ufc|бокс|boxing)/iu
const footballPattern = /(?:футбол|football|soccer)/iu
const dateWideSchedulePattern =
  /(?:какие\s+(?:футбольные\s+)?матч|матчи\s+на\s+(?:сегодня|завтра)|расписан|matches?\s+(?:on\s+)?(?:today|tomorrow)|today['’]?s\s+(?:football\s+)?fixtures?)/iu

/**
 * Deterministic guardrail for broad sports requests. A classifier model can
 * still enrich the intent, but it must not turn a clear "best bet today"
 * request into general conversation with no live-data lookup.
 */
export function detectSportsAnalysisIntent(message: string): SportsAnalysisIntent {
  const text = message.trim()
  const broadRecommendation = broadRecommendationPattern.test(text)
  const isSportsAnalysis = predictionAnalysisPattern.test(text) || broadRecommendation
  const isSportsQuery = sportsQueryPattern.test(text) || isSportsAnalysis
  const dateWide = dateWidePattern.test(text)
  const explicitlyOtherSport = otherSportPattern.test(text)
  const explicitlyFootball = footballPattern.test(text)
  const forceDailyFootballSlate =
    isSportsQuery &&
    dateWide &&
    !explicitlyOtherSport &&
    (broadRecommendation || explicitlyFootball || dateWideSchedulePattern.test(text))

  return {
    isSportsQuery,
    isSportsAnalysis,
    forceDailyFootballSlate,
    contract: createSportsAnalysisContract(isSportsAnalysis),
  }
}

function containsProbabilitySet(answer: string): boolean {
  const values = [...answer.matchAll(/(?:^|[^\d.,])(\d{1,3}(?:[.,]\d+)?)\s*%/gu)]
    .map((match) => Number(match[1].replace(",", ".")))
    .filter((value) => Number.isFinite(value) && value >= 0 && value <= 100)

  for (let size = 2; size <= Math.min(4, values.length); size++) {
    const visit = (start: number, remaining: number, sum: number): boolean => {
      if (remaining === 0) return sum >= 99 && sum <= 101
      for (let index = start; index <= values.length - remaining; index++) {
        if (visit(index + 1, remaining - 1, sum + values[index])) return true
      }
      return false
    }
    if (visit(0, size, 0)) return true
  }

  return false
}

function containsReasoning(answer: string): boolean {
  if (answer.trim().length < 180) return false
  const signals = answer.match(
    /(?:потому\s+что|так\s+как|за\s+сч[её]т|форма|состав|травм|контекст|рын(?:ок|очн)|марж|последн(?:ие|их)\s+матч|личн(?:ые|ых)\s+встреч|because|due\s+to|form|lineup|injur|context|market|margin|head[ -]to[ -]head|porque|debido\s+a|forma|alineaci[oó]n|lesi[oó]n|contexto|mercado|margen|[uú]ltimos?\s+partidos?|enfrentamientos?|weil|aufgrund|aufstellung|verletzung|kontext|markt|marge|letzten?\s+spiele|direkter?\s+vergleich|parce\s+que|en\s+raison|forme|composition|blessure|contexte|march[ée]|marge|derniers?\s+matchs?|face[- ]à[- ]face|devido\s+a|escala[cç][aã]o|les[aã]o|margem|[uú]ltimos?\s+jogos?|confronto\s+direto|çünkü|nedeniyle|kadro|sakatl[ıi]k|ba[ğg]lam|piyasa|marj|son\s+ma[çc]|ikili\s+rekabet)/giu,
  )
  return (signals?.length ?? 0) >= 2
}

function containsUncertainty(answer: string): boolean {
  return /(?:не\s+(?:является\s+)?гарант|ничего\s+не\s+гарант|риск|неопредел|низк(?:ая|ой)\s+уверенност|не\s+списывать|коэффициент\w*\s+(?:могут?|может)\s+измен|что\s+(?:может\s+решить|решит)\s+исход|решающ(?:ий|ая)\s+фактор|nothing\s+is\s+guaranteed|not\s+a\s+guarantee|odds\s+(?:can|may)\s+(?:move|change)|\brisk\b|uncertain|low\s+confidence|cannot\s+be\s+written\s+off|can't\s+be\s+written\s+off|what\s+(?:can\s+)?decides?|decisive\s+factor|no\s+(?:es\s+una\s+)?garant[ií]a|no\s+garantiza|riesgo|incertidumbre|cuotas?\s+pueden?\s+(?:cambiar|variar)|keine\s+garantie|nicht\s+garantiert|garantiert\s+nicht|risiko|unsicherheit|quoten\s+k[öo]nnen\s+sich\s+[äa]ndern|aucune\s+garantie|ne\s+garantit\s+pas|pas\s+garanti|risque|incertitude|cotes?\s+peuvent\s+(?:changer|[ée]voluer)|n[aã]o\s+(?:é|e)\s+(?:uma\s+)?garantia|n[aã]o\s+garante|risco|incerteza|(?:odds|cota[cç][oõ]es?)\s+podem\s+mudar|garanti\s+de[ğg]il|garanti\s+etmez|belirsizlik|oranlar\s+de[ğg]i[şs]ebilir)/iu.test(
    answer,
  )
}

/** Reject service narration and generic risk boilerplate before it reaches the user. */
function containsForecastBoilerplate(answer: string): boolean {
  return /(?:в\s+доступных\s+результатах\s+нет\s+признака|ссылки\s+прикреплены\s+ниже|сверил(?:а)?\s+свеж(?:ие|их)\s+публикаци|свеж(?:ие|их)\s+публикаци|(?:ключевой|главный)\s+риск|the\s+available\s+results\s+do\s+not|links\s+are\s+attached|checked\s+fresh\s+publications|fresh\s+publications|(?:key|main)\s+risk|(?:principal|main)\s+riesgo|haupt(?:risiko|risiko)|größte\s+risiko)/iu.test(
    answer,
  )
}

const firstPersonForecastPattern = /(?:(?:^|[^\p{L}])я\s+(?:считаю|думаю|оцениваю|выбираю|предсказываю)(?=$|[^\p{L}])|my\s+(?:own\s+)?(?:aicarry\s+)?(?:model\s+)?estimate|(?:^|[^\p{L}])i\s+(?:think|believe|rate|choose|predict)(?=$|[^\p{L}])|my\s+(?:own\s+)?model|mi\s+(?:propia\s+)?estimaci[oó]n|mi\s+modelo|meine\s+(?:eigene\s+)?einsch[aä]tzung|mein\s+modell|mon\s+(?:propre\s+)?mod[eè]le|mon\s+estimation|meu\s+(?:pr[oó]prio\s+)?modelo|minha\s+estimativa|benim\s+(?:kendi\s+)?modelim|benim\s+tahminim)/iu

function containsOwnModelAttribution(answer: string): boolean {
  const firstProbability = answer.search(/\d{1,3}\s*%/u)
  const ownershipSection = firstProbability >= 0 ? answer.slice(0, firstProbability) : answer
  return firstPersonForecastPattern.test(ownershipSection)
}

function containsImpersonalModelLabel(answer: string): boolean {
  return /(?:по\s+мо(?:ей|ей\s+собственной)\s+модел|моя\s+(?:собственная\s+)?оценк|модель\s+aicarry)/iu.test(answer)
}

function claimsMarketIsProbabilityBasis(answer: string): boolean {
  return /(?:рыночн\w*\s+оценк\w*[^.!?]{0,80}(?:баз|основ)|(?:баз|основ)\w*[^.!?]{0,80}рыночн\w*\s+оценк|по\s+данным\s+букмекер\w*[^.!?]{0,80}(?:вероят|оценк|процент)|market[^.!?]{0,80}(?:base|baseline|basis)|(?:base|baseline|basis)[^.!?]{0,80}market|based\s+on\s+(?:the\s+)?(?:bookmaker|betting\s+market)|mercado[^.!?]{0,80}(?:base|referencia\s+principal)|markt[^.!?]{0,80}(?:basis|grundlage)|march[eé][^.!?]{0,80}(?:base|r[eé]f[eé]rence\s+principale)|mercado[^.!?]{0,80}(?:base|refer[eê]ncia\s+principal)|piyasa[^.!?]{0,80}(?:temel|baz))/iu.test(answer)
}

function evidenceHasIndependentForecast(value: unknown, seen = new Set<object>()): boolean {
  if (!value || typeof value !== "object") return false
  if (seen.has(value)) return false
  seen.add(value)
  if (Array.isArray(value)) return value.some((item) => evidenceHasIndependentForecast(item, seen))
  const record = value as Record<string, unknown>
  if (
    record.formulaVersion === "AiCarry Independent Model v1" &&
    record.marketUsed === false &&
    typeof record.eventId === "string" &&
    typeof record.home === "string" &&
    typeof record.away === "string" &&
    record.probabilities &&
    typeof record.probabilities === "object"
  ) return true
  return Object.values(record).some((item) => evidenceHasIndependentForecast(item, seen))
}

interface IndependentForecastIdentity {
  eventId: string
  home: string
  away: string
}

function independentForecastIdentity(
  value: unknown,
  seen = new Set<object>(),
): IndependentForecastIdentity | null {
  if (!value || typeof value !== "object" || seen.has(value)) return null
  seen.add(value)
  if (Array.isArray(value)) {
    for (const item of value) {
      const identity = independentForecastIdentity(item, seen)
      if (identity) return identity
    }
    return null
  }
  const record = value as Record<string, unknown>
  if (
    record.formulaVersion === "AiCarry Independent Model v1" &&
    record.marketUsed === false &&
    typeof record.eventId === "string" &&
    typeof record.home === "string" &&
    typeof record.away === "string"
  ) return { eventId: record.eventId, home: record.home, away: record.away }
  for (const item of Object.values(record)) {
    const identity = independentForecastIdentity(item, seen)
    if (identity) return identity
  }
  return null
}

function independentForecastProbabilities(
  value: unknown,
  seen = new Set<object>(),
): Record<string, number> | null {
  if (!value || typeof value !== "object") return null
  if (seen.has(value)) return null
  seen.add(value)
  if (Array.isArray(value)) {
    for (const item of value) {
      const result = independentForecastProbabilities(item, seen)
      if (result) return result
    }
    return null
  }
  const record = value as Record<string, unknown>
  if (record.formulaVersion === "AiCarry Independent Model v1" && record.marketUsed === false) {
    const probabilities = record.probabilities
    if (probabilities && typeof probabilities === "object") {
      const entries = Object.entries(probabilities as Record<string, unknown>)
        .filter((entry): entry is [string, number] =>
          Boolean(entry[0].trim()) && typeof entry[1] === "number" && Number.isFinite(entry[1]),
        )
      if (entries.length >= 2) return Object.fromEntries(entries)
    }
  }
  for (const item of Object.values(record)) {
    const result = independentForecastProbabilities(item, seen)
    if (result) return result
  }
  return null
}

function normalizedOutcomeText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/\s+/gu, " ")
    .trim()
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/\s+/gu, "\\s+")
}

function outcomeAliases(label: string): string[] {
  if (normalizedOutcomeText(label) !== "draw") return [label]
  return [
    "Draw",
    "Ничья",
    "Empate",
    "Unentschieden",
    "Match nul",
    "Nul",
    "Beraberlik",
  ]
}

function answerContainsForecastProbabilities(answer: string, probabilities: Record<string, number>): boolean {
  const normalizedAnswer = normalizedOutcomeText(answer)
  return Object.entries(probabilities).every(([label, value]) => {
    const labelPattern =
      `(?<![\\p{L}\\p{N}])(?:${outcomeAliases(label)
        .map((alias) => escapeRegex(normalizedOutcomeText(alias)))
        .join("|")})(?![\\p{L}\\p{N}])`
    const numeric = String(value).replace(".", "[.,]")
    const valuePattern = `(?:^|[^\\d.,])${numeric}(?:[.,]0+)?\\s*%`
    return new RegExp(
      `(?:${labelPattern}[^%\\n.!?;]{0,32}${valuePattern}|${valuePattern}[^%\\n.!?;]{0,32}${labelPattern})`,
      "u",
    ).test(normalizedAnswer)
  })
}

function claimsNoMatches(answer: string): boolean {
  return /(?:нет\s+(?:запланированных\s+|предстоящих\s+)?(?:футбольных\s+)?матч|матч(?:ей|и)\s+(?:нет|отсутств)|не\s+(?:наш(?:[её]л|лось)|вижу)\s+(?:предстоящих\s+)?матч|there\s+(?:are|is)\s+no\s+(?:scheduled\s+|upcoming\s+)?(?:football\s+)?(?:matches|games)|no\s+(?:scheduled\s+|upcoming\s+)?(?:football\s+)?(?:matches|games)|no\s+hay\s+partidos?|ning[uú]n\s+partido|no\s+se\s+encontraron\s+partidos?|keine\s+(?:spiele|partien)|es\s+gibt\s+keine\s+(?:spiele|partien)|aucun\s+match|il\s+n['’]\s*y\s+a\s+pas\s+de\s+matchs?|n[aã]o\s+h[aá]\s+(?:jogos|partidas)|nenhum\s+(?:jogo|partida)|ma[çc]\s+yok|ma[çc]\s+bulunamad[ıi]|planlanm[ıi][şs]\s+ma[çc]\s+yok)/iu.test(
    answer,
  )
}

function evidenceHasUpcomingMatches(value: unknown, seen = new Set<object>()): boolean {
  if (!value || typeof value !== "object") return false
  if (seen.has(value)) return false
  seen.add(value)
  if (Array.isArray(value)) return value.some((item) => evidenceHasUpcomingMatches(item, seen))

  const record = value as Record<string, unknown>
  if (typeof record.upcomingFixtures === "number" && record.upcomingFixtures > 0) return true
  if (Array.isArray(record.upcomingFixtures) && record.upcomingFixtures.length > 0) return true
  if (record.isUpcoming === true) return true
  return Object.values(record).some((item) => evidenceHasUpcomingMatches(item, seen))
}

function evidenceLeavesAbsenceUnconfirmed(value: unknown, seen = new Set<object>()): boolean {
  if (!value || typeof value !== "object") return false
  if (seen.has(value)) return false
  seen.add(value)
  if (Array.isArray(value)) return value.some((item) => evidenceLeavesAbsenceUnconfirmed(item, seen))

  const record = value as Record<string, unknown>
  if (record.absenceConfirmed === false) return true
  return Object.values(record).some((item) => evidenceLeavesAbsenceUnconfirmed(item, seen))
}

export function inspectSportsAnalysisAnswer(
  answer: string,
  contract: SportsAnalysisContract,
  evidence: unknown[] = [],
): SportsAnalysisIssue[] {
  const issues: SportsAnalysisIssue[] = []
  const requiresIndependentModel = contract.requiresIndependentModel ?? contract.requiresProbabilities
  const noMatchClaimIsUnsupported = evidence.some(
    (value) => evidenceHasUpcomingMatches(value) || evidenceLeavesAbsenceUnconfirmed(value),
  )
  if (noMatchClaimIsUnsupported && claimsNoMatches(answer)) {
    issues.push("available-matches")
  }
  if (requiresIndependentModel && !evidence.some((value) => evidenceHasIndependentForecast(value))) {
    issues.push("independent-model")
  }
  const forecastEvidence = evidence
    .map((value) => independentForecastIdentity(value))
    .find((item): item is IndependentForecastIdentity => item !== null)
  if (
    requiresIndependentModel &&
    forecastEvidence &&
    !evidenceAuthorizesUpcomingForecast(evidence, forecastEvidence)
  ) {
    issues.push("forecast-evidence")
  }
  const expectedProbabilities = requiresIndependentModel
    ? evidence
        .map((value) => independentForecastProbabilities(value))
        .find((value): value is Record<string, number> => value !== null)
    : undefined
  if (expectedProbabilities && !answerContainsForecastProbabilities(answer, expectedProbabilities)) {
    issues.push("probability-mismatch")
  }
  if (requiresIndependentModel && claimsMarketIsProbabilityBasis(answer)) issues.push("market-derived-probabilities")
  if (
    requiresIndependentModel &&
    (!containsOwnModelAttribution(answer) || containsImpersonalModelLabel(answer))
  ) issues.push("model-attribution")
  if (contract.requiresProbabilities && !containsProbabilitySet(answer)) issues.push("probabilities")
  if (contract.requiresReasoning && !containsReasoning(answer)) issues.push("reasoning")
  if (contract.requiresUncertainty && !containsUncertainty(answer)) issues.push("uncertainty")
  if (containsForecastBoilerplate(answer)) issues.push("boilerplate")
  return issues
}

export function sportsAnalysisRepairInstructions(issues: SportsAnalysisIssue[]): string {
  const requirements: Record<SportsAnalysisIssue, string> = {
    "available-matches":
      "The evidence either contains upcoming matches or does not confirm that the schedule is empty. Use an eligible upcoming match when present; otherwise state that schedule coverage is currently incomplete, never that no matches exist.",
    "forecast-evidence":
      "The independent forecast must reference the exact event ID returned by an earlier non-market fixture or schedule result. Do not forecast a hypothetical or invented event.",
    "independent-model":
      "A prediction is valid only when verified evidence contains an AiCarry Independent Model v1 result. Use its probabilities exactly; never substitute bookmaker-implied numbers.",
    "market-derived-probabilities":
      "Never describe bookmaker odds or market consensus as the basis, baseline or source of your probabilities. AiCarry's forecast is calculated first from non-market sporting evidence; odds may only be mentioned afterward as a separate comparison.",
    "model-attribution":
      "Use first-person ownership in the user's language: write the local-language equivalent of 'I think', 'I rate the chances', 'I choose' or 'I predict'. Never attribute the pick to an impersonal model label such as 'По моей модели' or 'My model:'.",
    boilerplate:
      "Remove service narration and generic risk language. Do not mention that links, publications, APIs, providers or search results were checked or attached. Replace it with 2-4 concrete current sporting facts from the supplied evidence, stated directly as Carry's own reasons. Never write 'в доступных результатах...', 'Ключевой риск', 'key risk' or equivalent wording.",
    "probability-mismatch":
      "Copy every displayed percentage exactly from the AiCarry Independent Model v1 result. Do not recalculate, round differently or swap in market-implied percentages.",
    probabilities:
      "Give the independent AiCarry model probabilities for every mutually exclusive outcome; copy them exactly from the formula result and make the displayed percentages sum to 100%.",
    reasoning:
      "Explain the estimate using verified strength, form, efficiency, lineup/injury, rest/venue and matchup evidence when available; do not use bookmaker prices as sporting evidence.",
    uncertainty: "End with either one compact factual 'What decides the outcome' condition or a concise factual section explaining why the opponent cannot be written off. Never use generic risk boilerplate.",
  }
  return issues.map((issue) => requirements[issue]).join("\n")
}

/** Keep provider payloads bounded before passing them to the repair model. */
export function compactSportsEvidence(value: unknown, depth = 0): unknown {
  if (depth >= 6) return "[nested data omitted]"
  if (Array.isArray(value)) return value.slice(0, 16).map((item) => compactSportsEvidence(item, depth + 1))
  if (!value || typeof value !== "object") {
    return typeof value === "string" && value.length > 500 ? `${value.slice(0, 500)}…` : value
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      compactSportsEvidence(item, depth + 1),
    ]),
  )
}
