import type {
  NflPreseasonContextFact,
  NflPreseasonContextFactType,
} from "./forecast-engine"
import type {
  NflPreseasonContext,
  NflPreseasonForecastRequest,
  NflPreseasonTeamContext,
} from "./nfl-forecast-service"
import {
  researchSportsWebContext,
  type SportsWebResearch,
  type SportsWebResearchInput,
} from "./web-research"

const MAX_NFL_CONTEXT_CACHE_ENTRIES = 100

export function nflPreseasonContextTtlMs(startTime: string, nowMs = Date.now()): number {
  const untilKickoff = Date.parse(startTime) - nowMs
  if (!Number.isFinite(untilKickoff)) return 15 * 60_000
  if (untilKickoff > 6 * 60 * 60_000) return 45 * 60_000
  if (untilKickoff > 60 * 60_000) return 20 * 60_000
  return 5 * 60_000
}

// Only maintained NFL/team properties count as an official source. A hostname
// merely containing a team name (for example, "patriots-news.example") must
// never turn an unverified search result into a model feature.
const OFFICIAL_NFL_TEAM_DOMAINS: Record<string, readonly string[]> = {
  "arizona cardinals": ["azcardinals.com"],
  "atlanta falcons": ["atlantafalcons.com"],
  "baltimore ravens": ["baltimoreravens.com"],
  "buffalo bills": ["buffalobills.com"],
  "carolina panthers": ["panthers.com"],
  "chicago bears": ["chicagobears.com"],
  "cincinnati bengals": ["bengals.com"],
  "cleveland browns": ["clevelandbrowns.com"],
  "dallas cowboys": ["dallascowboys.com"],
  "denver broncos": ["denverbroncos.com"],
  "detroit lions": ["detroitlions.com"],
  "green bay packers": ["packers.com"],
  "houston texans": ["houstontexans.com"],
  "indianapolis colts": ["colts.com"],
  "jacksonville jaguars": ["jaguars.com"],
  "kansas city chiefs": ["chiefs.com"],
  "las vegas raiders": ["raiders.com"],
  "los angeles chargers": ["chargers.com"],
  "los angeles rams": ["therams.com"],
  "miami dolphins": ["miamidolphins.com"],
  "minnesota vikings": ["vikings.com"],
  "new england patriots": ["patriots.com"],
  "new orleans saints": ["neworleanssaints.com"],
  "new york giants": ["giants.com"],
  "new york jets": ["newyorkjets.com"],
  "philadelphia eagles": ["philadelphiaeagles.com"],
  "pittsburgh steelers": ["steelers.com"],
  "san francisco 49ers": ["49ers.com"],
  "seattle seahawks": ["seahawks.com"],
  "tampa bay buccaneers": ["buccaneers.com"],
  "tennessee titans": ["titansonline.com"],
  "washington commanders": ["commanders.com"],
}

export interface NflPreseasonContextCollection extends NflPreseasonContext {
  facts: NflPreseasonContextFact[]
  coverage: number
  sources: Array<{ title: string; url: string }>
  externalFeedUsed: boolean
  collectionMs: number
}

export interface NflPreseasonContextCollectionInput extends NflPreseasonForecastRequest {
  locale?: string
  externalContext?: NflPreseasonContext | null
  externalSourceUrl?: string
}

export interface NflPreseasonContextDependencies {
  now?: () => Date
  research?: (input: SportsWebResearchInput) => Promise<SportsWebResearch | null>
}

interface SourceExcerpt {
  excerpt: string
  publishedAt?: string
  title: string
  url: string
}

interface CachedNflContext {
  expiresAt: number
  value: Omit<NflPreseasonContextCollection, "collectionMs">
}

const contextCache = new Map<string, CachedNflContext>()
const contextInFlight = new Map<string, Promise<Omit<NflPreseasonContextCollection, "collectionMs">>>()

function pruneContextCache(now: number): void {
  for (const [key, cached] of contextCache) {
    if (cached.expiresAt <= now) contextCache.delete(key)
  }
  while (contextCache.size > MAX_NFL_CONTEXT_CACHE_ENTRIES) {
    const oldest = [...contextCache.entries()]
      .sort((left, right) => left[1].expiresAt - right[1].expiresAt)[0]
    if (!oldest) break
    contextCache.delete(oldest[0])
  }
}

function normalized(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim()
}

function hasConfiguredBraveKey(): boolean {
  return Array.from({ length: 10 }, (_, index) => process.env[index === 0 ? "BRAVE_SEARCH_API_KEY" : `BRAVE_SEARCH_API_KEY_${index + 1}`]?.trim())
    .some(Boolean)
}

function sourceExcerpts(research: SportsWebResearch | null): SourceExcerpt[] {
  if (!research?.summary.trim()) return []
  const results: SourceExcerpt[] = []
  const blockPattern = /SOURCE:\s*([^\n]+)\nURL:\s*(https?:\/\/[^\s]+)\nEXCERPT:\s*([\s\S]*?)(?=\n\n(?:SOURCE:|##)|$)/gu
  for (const match of research.summary.matchAll(blockPattern)) {
    const [, title, rawUrl, rawExcerpt] = match
    try {
      const url = new URL(rawUrl).toString()
      const excerpt = rawExcerpt.replace(/\s+/gu, " ").trim().slice(0, 900)
      if (!excerpt) continue
      const date = excerpt.match(/\b(20\d{2}-\d{2}-\d{2})\b/u)?.[1]
      results.push({ title: title.trim().slice(0, 240), url, excerpt, ...(date ? { publishedAt: date } : {}) })
    } catch {
      // Search excerpts are untrusted and malformed URLs are not evidence.
    }
  }
  return results
}

function reliability(source: SourceExcerpt, teams: readonly string[]): "low" | "medium" | "high" {
  const host = new URL(source.url).hostname.toLocaleLowerCase("en")
  if (/(?:^|\.)nfl\.com$/u.test(host)) return "high"
  const isOfficialTeamHost = teams.some((team) =>
    (OFFICIAL_NFL_TEAM_DOMAINS[normalized(team)] ?? []).some((domain) => host === domain || host.endsWith(`.${domain}`)),
  )
  if (isOfficialTeamHost) return "high"
  if (/(?:^|\.)(?:espn\.com|nflnetwork\.com|apnews\.com|reuters\.com|theathletic\.com|cbssports\.com|foxsports\.com|nbcsports\.com)$/u.test(host)) return "medium"
  return "low"
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")
}

function teamAliases(team: string): string[] {
  const fullName = team.trim()
  const lastWord = fullName.split(/\s+/u).at(-1) ?? ""
  return [fullName, lastWord].filter((alias, index, aliases) => alias.length >= 4 && aliases.indexOf(alias) === index)
}

function mentionsForTeam(text: string, team: string): number[] {
  const mentions = new Set<number>()
  for (const alias of teamAliases(team)) {
    const pattern = new RegExp(`\\b${escapeRegExp(alias)}\\b`, "giu")
    for (const match of text.matchAll(pattern)) {
      if (match.index !== undefined) mentions.add(match.index)
    }
  }
  return [...mentions]
}

function subjectTeamForClaim(text: string, claimAt: number, input: NflPreseasonForecastRequest): string | undefined {
  const sentenceStart = Math.max(text.lastIndexOf(".", claimAt), text.lastIndexOf("!", claimAt), text.lastIndexOf("?", claimAt)) + 1
  const sentenceEndCandidates = [text.indexOf(".", claimAt), text.indexOf("!", claimAt), text.indexOf("?", claimAt)]
    .filter((index) => index >= 0)
  const sentenceEnd = sentenceEndCandidates.length > 0 ? Math.min(...sentenceEndCandidates) : text.length
  const sentence = text.slice(sentenceStart, sentenceEnd)
  const teamsInSentence = [input.home, input.away].filter((team) => mentionsForTeam(sentence, team).length > 0)
  if (teamsInSentence.length === 1) return teamsInSentence[0]

  // A direct subject such as "Patriots quarterback ..." or "... for the
  // Patriots" is safe even when a game headline mentions the opponent too.
  const local = text.slice(Math.max(0, claimAt - 180), Math.min(text.length, claimAt + 180))
  const directTeams = [input.home, input.away].filter((team) => {
    const aliases = teamAliases(team).map(escapeRegExp).join("|")
    return new RegExp(`(?:${aliases})\\s+(?:quarterback|qb|starter|starters|coach|roster|depth|won|lost|rest|travel)|(?:for|of|with)\\s+(?:the\\s+)?(?:${aliases})`, "iu").test(local)
  })
  return directTeams.length === 1 ? directTeams[0] : undefined
}

function firstMatch(text: string, pattern: RegExp): RegExpMatchArray | undefined {
  return text.match(pattern) ?? undefined
}

function playerName(text: string): string | undefined {
  const patterns = [
    /\b(?:quarterback|qb)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/u,
    /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\s+(?:will|is expected to|was named|is set to)\s+(?:start|play)/u,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match?.[1]) return match[1]
  }
  return undefined
}

function fact(
  type: NflPreseasonContextFactType,
  team: string,
  source: SourceExcerpt,
  confidence: NflPreseasonContextFact["confidence"],
  value: string,
  player?: string,
): NflPreseasonContextFact {
  return {
    type,
    team,
    ...(player ? { player } : {}),
    value: value.replace(/\s+/gu, " ").trim().slice(0, 320),
    confidence,
    sourceUrl: source.url,
    sourceTitle: source.title,
    ...(source.publishedAt ? { publishedAt: source.publishedAt } : {}),
    confirmed: confidence === "high",
  }
}

function extractSourceFacts(source: SourceExcerpt, input: NflPreseasonForecastRequest): NflPreseasonContextFact[] {
  const text = `${source.title}. ${source.excerpt}`.replace(/\s+/gu, " ").trim()
  if (/\b(?:odds|bookmaker|betting|moneyline|point spread|spread)\b/iu.test(text)) return []
  const confidence = reliability(source, [input.home, input.away])
  const facts: NflPreseasonContextFact[] = []
  const qbName = playerName(text)
  const addClaim = (type: NflPreseasonContextFactType, match: RegExpMatchArray | undefined, player?: string) => {
    if (match?.index === undefined) return
    const team = subjectTeamForClaim(text, match.index, input)
    if (team) facts.push(fact(type, team, source, confidence, text, player))
  }
  const qbUnavailable = firstMatch(text, /(?:quarterback|\bqb\b).{0,100}(?:out|will not play|won't play|will sit|not expected to play|rest)/iu)
  const qbStarter = firstMatch(text, /(?:quarterback|\bqb\b|starter).{0,100}(?:will start|named starter|set to start|confirmed to start|expected to start|likely to start)/iu)
  const snaps = firstMatch(text, /\b(\d{1,2})\s+(?:snaps|plays)\b/iu)
  addClaim("qb_situation", qbUnavailable ?? qbStarter, qbName)
  addClaim("qb_playing_time", snaps, qbName)
  addClaim("depth_chart", firstMatch(text, /(?:depth chart|second string|backup(?:s)?|roster depth)/iu))
  addClaim("injury", firstMatch(text, /(?:\bout\b|doubtful|questionable|injur(?:y|ies|ed)|will sit|rest(?:ing)? starters?)/iu), qbName)
  addClaim("coach_tendency", firstMatch(text, /(?:coach|head coach).{0,140}(?:starter|quarterback|\bqb\b|play|snap|rest|rotation)/iu))
  addClaim("roster", firstMatch(text, /(?:depth chart|signed|released|waived|roster move|new coach|rookie)/iu))
  addClaim("previous_season", firstMatch(text, /(?:last season|previous season|offensive|defensive).{0,100}(?:rank|efficien|top[- ]?\d|bottom[- ]?\d)/iu))
  addClaim("preseason_form", firstMatch(text, /(?:preseason.{0,100}(?:won|lost|form|record)|(?:won|lost|victory|defeat).{0,100}preseason)/iu))
  addClaim("rest", firstMatch(text, /(?:rest|days off|short week|travel)/iu))
  return facts
}

function confidenceScore(confidence: NflPreseasonContextFact["confidence"]): number {
  return confidence === "high" ? 3 : confidence === "medium" ? 2 : 1
}

function claimState(fact: NflPreseasonContextFact): string {
  const value = normalized(fact.value)
  if (fact.type === "qb_situation") return quarterbackStatusFor(value)
  if (fact.type === "qb_playing_time") return value.match(/\b(\d{1,2})\s+(?:snaps|plays)\b/u)?.[1] ?? "unspecified"
  if (fact.type === "injury") {
    if (containsAny(value, ["will not play", "will sit", " out"])) return "out"
    if (containsAny(value, ["doubtful"])) return "doubtful"
    if (containsAny(value, ["questionable"])) return "questionable"
    return "injury_unspecified"
  }
  if (fact.type === "depth_chart") {
    if (containsAny(value, ["thin", "depleted"])) return "thin"
    if (containsAny(value, ["stable", "settled", "deep", "strong depth"])) return "stable"
  }
  if (fact.type === "coach_tendency") {
    if (containsAny(value, ["rest", "will sit", "won t play"])) return "rest"
    if (containsAny(value, ["will play", "will start", "extended snaps", "more snaps"])) return "play"
  }
  if (fact.type === "roster") {
    if (containsAny(value, ["released", "waived", "thin"])) return "weaker"
    if (containsAny(value, ["stable", "deep", "returning core"])) return "stable"
  }
  if (fact.type === "previous_season") {
    if (containsAny(value, ["top", "improved", "efficient", "strong"])) return "strong"
    if (containsAny(value, ["bottom", "struggled", "poor"])) return "weak"
  }
  return normalized(fact.value).slice(0, 120)
}

function sourcePublisher(fact: NflPreseasonContextFact): string {
  try {
    return new URL(fact.sourceUrl).hostname.toLocaleLowerCase("en")
  } catch {
    return fact.sourceUrl
  }
}

function newestFirst(left: NflPreseasonContextFact, right: NflPreseasonContextFact): number {
  const confidenceDifference = confidenceScore(right.confidence) - confidenceScore(left.confidence)
  if (confidenceDifference !== 0) return confidenceDifference
  return Date.parse(right.publishedAt ?? "1970-01-01") - Date.parse(left.publishedAt ?? "1970-01-01")
}

function resolveFacts(candidates: readonly NflPreseasonContextFact[]): NflPreseasonContextFact[] {
  const groups = new Map<string, NflPreseasonContextFact[]>()
  for (const candidate of candidates) {
    const key = `${candidate.type}|${normalized(candidate.team)}|${normalized(candidate.player ?? "")}`
    const group = groups.get(key) ?? []
    group.push(candidate)
    groups.set(key, group)
  }
  return [...groups.values()].map((group) => {
    const byState = new Map<string, NflPreseasonContextFact[]>()
    for (const candidate of group) {
      const state = claimState(candidate)
      const stateGroup = byState.get(state) ?? []
      stateGroup.push(candidate)
      byState.set(state, stateGroup)
    }
    const stateGroups = [...byState.entries()].map(([state, records]) => ({
      state,
      records,
      selected: records.slice().sort(newestFirst)[0],
      publishers: new Set(records.map(sourcePublisher)).size,
      maxConfidence: Math.max(...records.map((item) => confidenceScore(item.confidence))),
    })).sort((left, right) => newestFirst(left.selected, right.selected))
    const selectedState = stateGroups[0]
    const highestConfidence = Math.max(...stateGroups.map((item) => item.maxConfidence))
    const sameStrengthConflicts = stateGroups.filter((item) => item.maxConfidence === highestConfidence && item.state !== selectedState.state)
    const isOfficiallyConfirmed = selectedState.maxConfidence === 3 && sameStrengthConflicts.length === 0
    const isMultiSourceConfirmed = selectedState.maxConfidence === 2
      && selectedState.publishers >= 2
      && sameStrengthConflicts.length === 0
    return {
      ...selectedState.selected,
      confirmed: isOfficiallyConfirmed || isMultiSourceConfirmed,
    }
  }).sort(newestFirst)
}

function containsAny(value: string, terms: readonly string[]): boolean {
  const lower = value.toLocaleLowerCase("en")
  return terms.some((term) => lower.includes(term))
}

function quarterbackSlot(value: string): "qb1" | "qb2" | "qb3" {
  if (/(?:\bqb\s*3\b|third[- ]string|third quarterback)/iu.test(value)) return "qb3"
  if (/(?:\bqb\s*2\b|second[- ]string|backup quarterback)/iu.test(value)) return "qb2"
  return "qb1"
}

function quarterbackStatusFor(value: string): "unstable" | "expected" | "confirmed" {
  if (containsAny(value, ["will not play", "won't play", "will sit", "not expected", " out"])) return "unstable"
  if (containsAny(value, ["will start", "named starter", "confirmed to start", "set to start"])) return "confirmed"
  return "expected"
}

function preseasonFormFor(value: string): number | undefined {
  if (containsAny(value, [" won", "wins", "victory"])) return 0.5
  if (containsAny(value, [" lost", "loss", "defeat"])) return -0.5
  return undefined
}

function restDaysFor(value: string): number | undefined {
  const match = value.match(/\b(\d{1,2})\s+days?\s+(?:of\s+)?(?:rest|off)\b/iu)
  return match ? Math.max(0, Math.min(21, Number(match[1]))) : undefined
}

function projectTeamContext(facts: readonly NflPreseasonContextFact[], team: string): NflPreseasonTeamContext | undefined {
  const confirmed = facts.filter((fact) => fact.confirmed && normalized(fact.team) === normalized(team))
  if (confirmed.length === 0) return undefined
  const first = (type: NflPreseasonContextFactType) => confirmed.find((fact) => fact.type === type)
  const quarterbackFacts = confirmed.filter((fact) => fact.type === "qb_situation")
  const playingTimeFacts = confirmed.filter((fact) => fact.type === "qb_playing_time")
  const quarterbacks: NonNullable<NflPreseasonTeamContext["quarterbacks"]> = {}
  for (const slot of ["qb1", "qb2", "qb3"] as const) {
    const situation = quarterbackFacts.find((fact) => quarterbackSlot(fact.value) === slot)
    const playingTime = playingTimeFacts.find((fact) => quarterbackSlot(fact.value) === slot)
    const snaps = playingTime?.value.match(/\b(\d{1,2})\s+(?:snaps|plays)\b/iu)?.[1]
    if (!situation && !snaps) continue
    quarterbacks[slot] = {
      ...(situation ? { status: quarterbackStatusFor(situation.value) } : {}),
      ...(snaps ? { projectedSnaps: Number(snaps) } : {}),
    }
  }
  const quarterback = quarterbacks.qb1
  const depth = first("depth_chart")
  const injuries = first("injury")
  const coach = first("coach_tendency")
  const roster = first("roster")
  const previousSeason = first("previous_season")
  const preseasonForm = first("preseason_form")
  const rest = first("rest")
  const quarterbackStatus = quarterback?.status ?? "unknown"
  const injuryImpact = injuries
    ? containsAny(injuries.value, [" out", "will not play", "will sit", "rest starters"])
      ? -0.55
      : containsAny(injuries.value, ["doubtful"])
        ? -0.35
        : containsAny(injuries.value, ["questionable", "injury", "injured"])
          ? -0.16
          : undefined
    : undefined
  const depthChartStatus = depth
    ? containsAny(depth.value, ["thin", "depleted"])
      ? "thin"
      : containsAny(depth.value, ["stable", "settled", "deep", "strong depth"])
        ? "stable"
        : undefined
    : undefined
  const coachPreseasonTendency = coach
    ? containsAny(coach.value, ["rest", "will sit", "won't play"])
      ? -0.28
      : containsAny(coach.value, ["will play", "will start", "extended snaps", "more snaps"])
        ? 0.28
        : undefined
    : undefined
  const rosterChangeScore = roster
    ? containsAny(roster.value, ["released", "waived", "thin", "injur"])
      ? -0.2
      : containsAny(roster.value, ["stable", "deep", "returning core"])
        ? 0.16
        : undefined
    : undefined
  const previousSeasonEfficiency = previousSeason
    ? containsAny(previousSeason.value, ["top", "improved", "efficient", "strong"])
      ? 0.2
      : containsAny(previousSeason.value, ["bottom", "struggled", "poor"])
        ? -0.2
        : undefined
    : undefined
  const confirmedPreseasonForm = preseasonForm ? preseasonFormFor(preseasonForm.value) : undefined
  const confirmedRestDays = rest ? restDaysFor(rest.value) : undefined
  const context: NflPreseasonTeamContext = {
    ...(Object.keys(quarterbacks).length > 0 ? {
      quarterbackStatus,
      quarterbacks,
    } : {}),
    ...(depthChartStatus ? { depthChart: depthChartStatus } : {}),
    ...(injuryImpact !== undefined ? { injuryImpact } : {}),
    ...(coachPreseasonTendency !== undefined ? { coachPreseasonTendency } : {}),
    ...(rosterChangeScore !== undefined ? { rosterChangeScore } : {}),
    ...(previousSeasonEfficiency !== undefined ? { previousSeasonEfficiency } : {}),
    ...(confirmedPreseasonForm !== undefined ? { preseasonForm: confirmedPreseasonForm } : {}),
    ...(confirmedRestDays !== undefined ? { restDays: confirmedRestDays } : {}),
  }
  return Object.keys(context).length > 0 ? context : undefined
}

function mergeTeamContext(
  external: NflPreseasonTeamContext | undefined,
  internal: NflPreseasonTeamContext | undefined,
): NflPreseasonTeamContext | undefined {
  if (!external && !internal) return undefined
  // Internal fields only exist after official/multi-source confirmation, so
  // they outrank an undated generic feed when the two disagree.
  return {
    ...external,
    ...internal,
    ...(external?.quarterbacks || internal?.quarterbacks ? {
      quarterbacks: { ...external?.quarterbacks, ...internal?.quarterbacks },
    } : {}),
  }
}

function nflContextCoverage(
  home: NflPreseasonTeamContext | undefined,
  away: NflPreseasonTeamContext | undefined,
): number {
  const sides = [home, away]
  const hasSigned = (field: keyof NflPreseasonTeamContext) => sides.some((side) => typeof side?.[field] === "number" && Number.isFinite(side[field] as number))
  const relevantSignals = [
    sides.some((side) => side?.quarterbacks && Object.values(side.quarterbacks).some((quarterback) => quarterback?.status || quarterback?.projectedSnaps !== undefined)),
    sides.some((side) => side?.depthChart === "thin" || side?.depthChart === "stable"),
    hasSigned("injuryImpact"),
    hasSigned("rosterChangeScore"),
    hasSigned("coachPreseasonTendency"),
    hasSigned("previousSeasonEfficiency"),
    hasSigned("strengthOfSchedule"),
    hasSigned("preseasonForm"),
    sides.some((side) => typeof side?.restDays === "number" && Number.isFinite(side.restDays)),
    hasSigned("rookieOrNewStaff"),
  ]
  return Math.round((relevantSignals.filter(Boolean).length / relevantSignals.length) * 1_000) / 1_000
}

function baseCollection(
  input: NflPreseasonContextCollectionInput,
  facts: NflPreseasonContextFact[],
  sources: Array<{ title: string; url: string }>,
): Omit<NflPreseasonContextCollection, "collectionMs"> {
  const internalHome = projectTeamContext(facts, input.home)
  const internalAway = projectTeamContext(facts, input.away)
  const external = input.externalContext ?? null
  const home = mergeTeamContext(external?.home, internalHome)
  const away = mergeTeamContext(external?.away, internalAway)
  const allSources = [
    ...sources,
    ...(external && input.externalSourceUrl ? [{ title: external.source?.trim() || "Optional NFL preseason context feed", url: input.externalSourceUrl }] : []),
  ].filter((source, index, all) => all.findIndex((candidate) => candidate.url === source.url) === index)
  return {
    ...(home ? { home } : {}),
    ...(away ? { away } : {}),
    source: [internalHome || internalAway ? "Brave NFL preseason research" : "", external?.source ?? ""].filter(Boolean).join(" + ") || undefined,
    facts,
    coverage: nflContextCoverage(home, away),
    sources: allSources,
    externalFeedUsed: Boolean(external),
  }
}

export async function collectNflPreseasonContext(
  input: NflPreseasonContextCollectionInput,
  dependencies: NflPreseasonContextDependencies = {},
): Promise<NflPreseasonContextCollection> {
  const startedAt = Date.now()
  const now = dependencies.now?.() ?? new Date()
  const key = `nfl-preseason:${input.eventId}:${input.externalContext ? "external" : "internal"}`
  pruneContextCache(now.getTime())
  const cached = contextCache.get(key)
  if (cached && cached.expiresAt > now.getTime()) return { ...cached.value, collectionMs: Date.now() - startedAt }

  const running = contextInFlight.get(key)
  if (running) return { ...(await running), collectionMs: Date.now() - startedAt }

  const pending = (async (): Promise<Omit<NflPreseasonContextCollection, "collectionMs">> => {
    const runResearch = dependencies.research ?? researchSportsWebContext
    const research = dependencies.research || hasConfiguredBraveKey()
      ? await runResearch({
        cacheKey: key,
        locale: input.locale ?? "en",
        localDate: now.toISOString().slice(0, 10),
        matchContext: `${input.home} vs ${input.away} NFL preseason`,
        matchStartAt: input.startTime,
        mode: "full",
        query: `${input.home} ${input.away} NFL preseason quarterback rotation starters injuries depth chart coach`,
        queryKind: "analysis",
        timeZone: "UTC",
      }).catch(() => null)
      : null
    const excerpts = sourceExcerpts(research)
    const facts = resolveFacts(excerpts.flatMap((source) => extractSourceFacts(source, input)))
    const sources = excerpts.map(({ title, url }) => ({ title, url }))
    const value = baseCollection(input, facts, sources)
    contextCache.set(key, { expiresAt: now.getTime() + nflPreseasonContextTtlMs(input.startTime, now.getTime()), value })
    pruneContextCache(now.getTime())
    return value
  })()
  contextInFlight.set(key, pending)
  try {
    return { ...(await pending), collectionMs: Date.now() - startedAt }
  } finally {
    if (contextInFlight.get(key) === pending) contextInFlight.delete(key)
  }
}
