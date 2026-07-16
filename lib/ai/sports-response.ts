export interface SportsAnalysisIntent {
  isSportsQuery: boolean
  isSportsAnalysis: boolean
  forceDailyFootballSlate: boolean
  contract: SportsAnalysisContract
}

export type SportsAnalysisIssue = "available-matches" | "probabilities" | "reasoning" | "uncertainty"

export interface SportsAnalysisContract {
  requiresProbabilities: boolean
  requiresReasoning: boolean
  requiresUncertainty: boolean
}

export function createSportsAnalysisContract(required: boolean): SportsAnalysisContract {
  return {
    requiresProbabilities: required,
    requiresReasoning: required,
    requiresUncertainty: required,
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
  return /(?:не\s+(?:является\s+)?гарант|ничего\s+не\s+гарант|риск|неопредел|низк(?:ая|ой)\s+уверенност|коэффициент\w*\s+(?:могут?|может)\s+измен|nothing\s+is\s+guaranteed|not\s+a\s+guarantee|odds\s+(?:can|may)\s+(?:move|change)|\brisk\b|uncertain|low\s+confidence|no\s+(?:es\s+una\s+)?garant[ií]a|no\s+garantiza|riesgo|incertidumbre|cuotas?\s+pueden?\s+(?:cambiar|variar)|keine\s+garantie|nicht\s+garantiert|garantiert\s+nicht|risiko|unsicherheit|quoten\s+k[öo]nnen\s+sich\s+[äa]ndern|aucune\s+garantie|ne\s+garantit\s+pas|pas\s+garanti|risque|incertitude|cotes?\s+peuvent\s+(?:changer|[ée]voluer)|n[aã]o\s+(?:é|e)\s+(?:uma\s+)?garantia|n[aã]o\s+garante|risco|incerteza|(?:odds|cota[cç][oõ]es?)\s+podem\s+mudar|garanti\s+de[ğg]il|garanti\s+etmez|belirsizlik|oranlar\s+de[ğg]i[şs]ebilir)/iu.test(
    answer,
  )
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
  const noMatchClaimIsUnsupported = evidence.some(
    (value) => evidenceHasUpcomingMatches(value) || evidenceLeavesAbsenceUnconfirmed(value),
  )
  if (noMatchClaimIsUnsupported && claimsNoMatches(answer)) {
    issues.push("available-matches")
  }
  if (contract.requiresProbabilities && !containsProbabilitySet(answer)) issues.push("probabilities")
  if (contract.requiresReasoning && !containsReasoning(answer)) issues.push("reasoning")
  if (contract.requiresUncertainty && !containsUncertainty(answer)) issues.push("uncertainty")
  return issues
}

export function sportsAnalysisRepairInstructions(issues: SportsAnalysisIssue[]): string {
  const requirements: Record<SportsAnalysisIssue, string> = {
    "available-matches":
      "The evidence either contains upcoming matches or does not confirm that the schedule is empty. Use an eligible upcoming match when present; otherwise state that schedule coverage is currently incomplete, never that no matches exist.",
    probabilities:
      "Give vig-free or explicitly calibrated probabilities for every mutually exclusive outcome; the displayed percentages must sum to 100%.",
    reasoning:
      "Explain the estimate using the supplied market, form, lineup/injury, head-to-head and match-context evidence when each is available; do not merely list odds.",
    uncertainty: "Name the main risk or uncertainty and state briefly that the estimate is not guaranteed and odds can move.",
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
