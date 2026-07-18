export const FORECAST_FACTOR_WEIGHTS = {
  longTermStrength: 0.4,
  recentForm: 0.2,
  efficiency: 0.15,
  availability: 0.1,
  context: 0.1,
  matchup: 0.05,
} as const

export const FIXTURE_IDENTITY_EVIDENCE_SOURCE = "AiCarry fixture registry" as const

export type ForecastFactorKey = keyof typeof FORECAST_FACTOR_WEIGHTS

export interface ForecastEvidenceRef {
  source: string
  detail: string
  evidencePath?: string
}

export interface ForecastFactor {
  key: ForecastFactorKey
  home: number
  away: number
  quality: number
  note: string
  evidenceRefs: ForecastEvidenceRef[]
}

export interface ForecastInput {
  eventId: string
  format: "two_way" | "football_1x2"
  home: string
  away: string
  factors: ForecastFactor[]
}

export interface AiCarryForecast {
  eventId: string
  home: string
  away: string
  formulaVersion: "AiCarry Independent Model v1"
  marketUsed: false
  probabilities: Record<string, number>
  confidence: "low" | "medium" | "high"
  coverage: number
  contributions: Array<ForecastFactor & { baseWeight: number; weightedEdge: number }>
}

const forbiddenMarketEvidencePattern =
  /(?:\bodds?|\bbookmaker|\bbookie|\bbetting|\bmarket|\bsportsbook|\bmoneyline|\boverround\b|\bvig\b|\bimplied\s+probabilit|\bbet(?:ting)?\s+line\b|\b(?:home|away|draw|decimal)\s+price\b|\bprice\s+\d|\bfavo(?:u)?rite\s+(?:at|@)\s*\d|\bpinnacle\b|\bwilliam\s+hill\b|\bcaesars\b|\b888sport\b|\bbet(?:365|fair|fred|mgm|sson|way|victor|ano|clic|city|online)\b|\bdraftkings\b|\bfanduel\b|\bunibet\b|\bbwin\b|\b1xbet\b|\bstake\.com\b|букмек|коэффиц|ставк|рыночн|рынок|линия\s+став|cuotas?|apuestas?|mercado|quoten?|wetten?|markt|cotes?|pari(?:s)?|march[ée]|cota[cç][oõ]es?|apostas?|piyasa|oranlar|bahis)/iu
const genericEvidenceSourcePattern = /^(?:source|web(?:\s+research)?|research|data|unknown|none|n\/?a)$/iu
const toolFactorEvidencePaths: Readonly<
  Record<string, Partial<Record<ForecastFactorKey, readonly string[]>>>
> = {
  searchUpcomingEvents: { context: ["events"] },
  searchEsportsMatches: { context: ["["] },
  searchFootballMatches: {
    longTermStrength: ["recentResults"],
    recentForm: ["recentResults"],
    efficiency: ["recentResults"],
    context: ["upcomingFixtures"],
  },
  getFootballDailySchedule: { context: ["matches"] },
  getEsportsTeamStats: {
    longTermStrength: ["recentMatches"],
    recentForm: ["recentMatches"],
    efficiency: ["recentMatches"],
  },
  getFootballMatchContext: {
    availability: ["reportedInjuries", "lineups"],
    efficiency: ["statistics"],
    context: ["localStart", "venue", "referee"],
  },
  getFootballHeadToHead: { matchup: ["matches"] },
  searchAnyTeam: {
    longTermStrength: ["recentEvents"],
    recentForm: ["recentEvents"],
    efficiency: ["recentEvents"],
  },
}
const fixtureResolverTools = new Set([
  "searchUpcomingEvents",
  "searchEsportsMatches",
  "searchFootballMatches",
  "getFootballDailySchedule",
])
const factorEvidenceLeafFields: Readonly<Record<ForecastFactorKey, readonly string[]>> = {
  longTermStrength: ["score", "intHomeScore", "intAwayScore", "winner", "result", "outcome", "wins", "losses", "draws", "winRate", "position", "rank", "rating", "points"],
  recentForm: ["score", "intHomeScore", "intAwayScore", "winner", "result", "outcome", "wins", "losses", "draws", "winRate", "rating", "points"],
  efficiency: ["score", "intHomeScore", "intAwayScore", "goals", "points", "kills", "deaths", "assists", "rating", "value"],
  availability: ["player", "type", "reason", "confirmedStartXI", "name", "formation"],
  context: ["id", "eventId", "fixtureId", "matchId", "startTime", "localStart", "date", "time", "dateTime", "timeZone", "tournament", "league", "round", "venue", "name", "city", "referee", "home", "away", "status"],
  matchup: ["score", "winner", "result", "outcome", "home", "away", "date", "tournament"],
}
const webFactorSignals: Readonly<Record<ForecastFactorKey, RegExp>> = {
  longTermStrength: /(?:season|standing|rank|rating|record|wins?|losses|points|performance|сезон|таблиц|рейтинг|побед|поражен|очк)/iu,
  recentForm: /(?:recent|last\s+\d|form|won|lost|drawn|streak|последн|форм|выиграл|проиграл|ничь)/iu,
  efficiency: /(?:goal|score|points|xg|attack|defen|efficien|rating|гол|сч[её]т|очк|атак|защит|эффектив)/iu,
  availability: /(?:injur|lineup|squad|roster|available|suspend|miss|травм|состав|заявк|дисквалиф|пропуст)/iu,
  context: /(?:venue|rest|travel|weather|altitude|surface|стадион|отдых|перел[её]т|погод|высот|покрыти)/iu,
  matchup: /(?:head.to.head|previous\s+meeting|matchup|style|series|личн.*встреч|предыдущ.*матч|стил|серия)/iu,
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function roundToHundred(values: Array<{ key: string; value: number }>): Record<string, number> {
  const floors = values.map((item) => ({ ...item, floor: Math.floor(item.value), fraction: item.value - Math.floor(item.value) }))
  let remainder = 100 - floors.reduce((sum, item) => sum + item.floor, 0)
  floors.sort((left, right) => right.fraction - left.fraction)
  for (let index = 0; index < floors.length && remainder > 0; index++, remainder--) floors[index].floor += 1
  return Object.fromEntries(floors.map((item) => [item.key, item.floor]))
}

function normalizeEvidenceRef(ref: ForecastEvidenceRef): ForecastEvidenceRef {
  const source = ref.source.trim().slice(0, 160)
  const detail = ref.detail.trim().slice(0, 240)
  const evidencePath = ref.evidencePath?.trim().slice(0, 180) ?? ""
  if (source.length < 3 || genericEvidenceSourcePattern.test(source)) {
    throw new Error("forecast_factor_evidence_source_required")
  }
  if (detail.length < 6 || !/[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(detail)) {
    throw new Error("forecast_factor_evidence_detail_required")
  }
  if (forbiddenMarketEvidencePattern.test(source) || forbiddenMarketEvidencePattern.test(detail)) {
    throw new Error("forecast_factor_market_evidence_forbidden")
  }
  if (!evidencePath || !/^(?:[A-Za-z][A-Za-z0-9_]*|\[\d+\])(?:\.[A-Za-z][A-Za-z0-9_]*|\[\d+\])*$/u.test(evidencePath)) {
    throw new Error("forecast_factor_evidence_path_required")
  }
  return { source, detail, evidencePath }
}

function valueContainsEvidenceSource(value: unknown, normalizedSource: string, seen = new Set<object>()): boolean {
  if (!value || typeof value !== "object" || seen.has(value)) return false
  seen.add(value)
  if (Array.isArray(value)) return value.some((item) => valueContainsEvidenceSource(item, normalizedSource, seen))
  return Object.entries(value as Record<string, unknown>).some(([key, item]) => {
    if (
      ["source", "url", "provider", "forecastEvidenceSource"].includes(key) &&
      typeof item === "string" &&
      item.trim().toLocaleLowerCase("en") === normalizedSource
    ) return true
    return valueContainsEvidenceSource(item, normalizedSource, seen)
  })
}

function normalizedText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/\s+/gu, " ")
    .trim()
}

function resolveEvidencePath(value: unknown, path: string): unknown {
  const segments = [...path.matchAll(/([A-Za-z][A-Za-z0-9_]*)|\[(\d+)\]/gu)]
    .map((match) => match[1] ?? Number(match[2]))
  let current = value
  for (const segment of segments) {
    if (typeof segment === "number") {
      if (!Array.isArray(current) || segment < 0 || segment >= current.length) return undefined
      current = current[segment]
      continue
    }
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined
    if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

function evidencePathSupportsDetail(output: unknown, path: string, detail: string): boolean {
  const value = resolveEvidencePath(output, path)
  if (!["string", "number", "boolean"].includes(typeof value)) return false
  const normalizedValue = normalizedText(value)
  return normalizedValue.length > 0 &&
    normalizedText(detail) === normalizedText(`${path}=${String(value)}`)
}

function evidencePathMatchesPrefix(path: string, prefix: string): boolean {
  if (prefix === "[") return path.startsWith("[")
  return path === prefix || path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}[`)
}

function evidencePathHasAllowedLeaf(path: string, factorKey: ForecastFactorKey): boolean {
  const fields = [...path.matchAll(/[A-Za-z][A-Za-z0-9_]*/gu)].map((match) => match[0])
  const leaf = fields.at(-1)
  return Boolean(leaf && factorEvidenceLeafFields[factorKey].includes(leaf))
}

function webDetailSupportsFactor(detail: string, factorKey: ForecastFactorKey): boolean {
  const words = normalizedText(detail).match(/[\p{L}\p{N}]+/gu) ?? []
  return words.length >= 3 && webFactorSignals[factorKey].test(detail)
}

export function isForecastEvidenceSourceGrounded(
  ref: ForecastEvidenceRef,
  factorKey: ForecastFactorKey,
  evidence: unknown[],
): boolean {
  const normalizedSource = ref.source.trim().toLocaleLowerCase("en")
  const evidencePath = ref.evidencePath?.trim() ?? ""
  if (!normalizedSource || !evidencePath) return false

  return evidence.some((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false
    const record = value as Record<string, unknown>
    if (typeof record.toolName === "string" && "output" in record) {
      const prefixes = toolFactorEvidencePaths[record.toolName]?.[factorKey] ?? []
      if (
        factorKey === "context" &&
        fixtureResolverTools.has(record.toolName) &&
        normalizedSource !== FIXTURE_IDENTITY_EVIDENCE_SOURCE.toLocaleLowerCase("en")
      ) return false
      return prefixes.some((prefix) => evidencePathMatchesPrefix(evidencePath, prefix)) &&
        evidencePathHasAllowedLeaf(evidencePath, factorKey) &&
        valueContainsEvidenceSource(record.output, normalizedSource) &&
        evidencePathSupportsDetail(record.output, evidencePath, ref.detail)
    }
    // Public web research can support any factor, but only a concrete URL
    // present in its structured sources list counts as provenance.
    return evidencePath === "webResearch" &&
      typeof record.webResearch === "string" &&
      Array.isArray(record.sources) &&
      valueContainsEvidenceSource(record.sources, normalizedSource) &&
      normalizedText(record.webResearch).includes(normalizedText(ref.detail)) &&
      webDetailSupportsFactor(ref.detail, factorKey)
  })
}

export function forecastEvidenceReferencesAreGrounded(value: unknown, evidence: unknown[]): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.formulaVersion !== "AiCarry Independent Model v1" || record.marketUsed !== false) return false
  if (!Array.isArray(record.contributions) || record.contributions.length === 0) return false

  return record.contributions.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false
    const contribution = item as Record<string, unknown>
    const key = contribution.key
    if (typeof key !== "string" || !(key in FORECAST_FACTOR_WEIGHTS)) return false
    const factorKey = key as ForecastFactorKey
    const refs = contribution.evidenceRefs
    if (!Array.isArray(refs) || refs.length === 0) return false
    return refs.every((ref) => {
      if (!ref || typeof ref !== "object" || Array.isArray(ref)) return false
      const reference = ref as Record<string, unknown>
      return typeof reference.source === "string" &&
        typeof reference.detail === "string" &&
        typeof reference.evidencePath === "string" &&
        isForecastEvidenceSourceGrounded(reference as unknown as ForecastEvidenceRef, factorKey, evidence)
    })
  })
}

export function calculateAiCarryForecast(input: ForecastInput): AiCarryForecast {
  if (!input.eventId.trim()) throw new Error("forecast_event_id_required")
  if (!input.home.trim() || !input.away.trim() || input.home.trim() === input.away.trim()) {
    throw new Error("forecast_participants_invalid")
  }
  if (!Array.isArray(input.factors) || input.factors.length === 0) {
    throw new Error("forecast_factor_evidence_required")
  }

  const unique = new Map<ForecastFactorKey, ForecastFactor>()
  for (const factor of input.factors) {
    if (!unique.has(factor.key)) {
      const note = factor.note.trim().slice(0, 240)
      if (note.length < 3) throw new Error("forecast_factor_note_required")
      if (forbiddenMarketEvidencePattern.test(note)) {
        throw new Error("forecast_factor_market_evidence_forbidden")
      }
      if (!Array.isArray(factor.evidenceRefs) || factor.evidenceRefs.length === 0) {
        throw new Error("forecast_factor_evidence_refs_required")
      }
      const evidenceRefs = factor.evidenceRefs.slice(0, 5).map(normalizeEvidenceRef)
      const uniqueEvidenceRefs = [...new Map(
        evidenceRefs.map((ref) => [
          `${ref.source.toLocaleLowerCase("en")}|${ref.evidencePath?.toLocaleLowerCase("en")}`,
          ref,
        ]),
      ).values()]
      for (const ref of uniqueEvidenceRefs) {
        if (ref.source.toLocaleLowerCase("en") !== FIXTURE_IDENTITY_EVIDENCE_SOURCE.toLocaleLowerCase("en")) continue
        if (factor.key !== "context") throw new Error("forecast_fixture_identity_ref_scope_invalid")
        const normalizedDetail = ref.detail.toLocaleLowerCase("en")
        const namesMatch =
          normalizedDetail.includes(input.home.trim().toLocaleLowerCase("en")) &&
          normalizedDetail.includes(input.away.trim().toLocaleLowerCase("en"))
        if (!normalizedDetail.includes(input.eventId.trim().toLocaleLowerCase("en")) && !namesMatch) {
          throw new Error("forecast_fixture_identity_ref_detail_invalid")
        }
      }
      const fixtureIdentityPresent = uniqueEvidenceRefs.some(
        (ref) => ref.source.toLocaleLowerCase("en") === FIXTURE_IDENTITY_EVIDENCE_SOURCE.toLocaleLowerCase("en"),
      )
      const rawHome = clamp(factor.home, 0, 1)
      const rawAway = clamp(factor.away, 0, 1)
      const midpoint = (rawHome + rawAway) / 2
      const maximumGap = Math.min(0.5, 0.05 + uniqueEvidenceRefs.length * 0.15)
      const cappedGap = clamp(rawHome - rawAway, -maximumGap, maximumGap)
      unique.set(factor.key, {
        ...factor,
        home: fixtureIdentityPresent ? 0.5 : clamp(midpoint + cappedGap / 2, 0, 1),
        away: fixtureIdentityPresent ? 0.5 : clamp(midpoint - cappedGap / 2, 0, 1),
        quality: fixtureIdentityPresent
          ? Math.min(clamp(factor.quality, 0, 1), 0.2)
          : Math.min(clamp(factor.quality, 0, 1), 0.25 + uniqueEvidenceRefs.length * 0.15),
        note: uniqueEvidenceRefs.map((ref) => ref.detail).join("; ").slice(0, 240),
        evidenceRefs: uniqueEvidenceRefs,
      })
    }
  }

  const contributions = [...unique.values()].map((factor) => {
    const baseWeight = FORECAST_FACTOR_WEIGHTS[factor.key]
    return {
      ...factor,
      baseWeight,
      weightedEdge: Math.round(baseWeight * factor.quality * (factor.home - factor.away) * 10_000) / 10_000,
    }
  })
  const coverage = contributions.reduce((sum, factor) => sum + factor.baseWeight * factor.quality, 0)
  const rawEdge = contributions.reduce((sum, factor) => sum + factor.weightedEdge, 0)
  // Sparse evidence is deliberately shrunk toward a neutral prior.
  const edge = rawEdge * clamp(coverage, 0, 1)
  const homeShare = clamp(1 / (1 + Math.exp(-3.2 * edge)), 0.08, 0.92)

  const probabilities = input.format === "football_1x2"
    ? (() => {
        const draw = clamp(0.28 - Math.abs(edge) * 0.18, 0.16, 0.3)
        const decisive = 1 - draw
        return roundToHundred([
          { key: input.home, value: decisive * homeShare * 100 },
          { key: "Draw", value: draw * 100 },
          { key: input.away, value: decisive * (1 - homeShare) * 100 },
        ])
      })()
    : roundToHundred([
        { key: input.home, value: homeShare * 100 },
        { key: input.away, value: (1 - homeShare) * 100 },
      ])

  return {
    eventId: input.eventId.trim(),
    home: input.home.trim(),
    away: input.away.trim(),
    formulaVersion: "AiCarry Independent Model v1",
    marketUsed: false,
    probabilities,
    confidence: coverage >= 0.72 ? "high" : coverage >= 0.42 ? "medium" : "low",
    coverage: Math.round(coverage * 1000) / 1000,
    contributions,
  }
}
