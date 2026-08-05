import { createGoogleGenerativeAI, google } from "@ai-sdk/google"
import { generateText } from "ai"
import { and, eq, gt, lt } from "drizzle-orm"
import { db } from "../db"
import { matchResearchCache } from "../db/schema"
import type { AnalysisMode } from "./types"

const MAX_RESEARCH_CHARS = 12_000
const MAX_RESEARCH_PASS_CHARS = 4_000
export const SPORTS_WEB_RESEARCH_BUDGET_MS = 8_000
const SPORTS_WEB_RESEARCH_ATTEMPT_MS = 5_000

const RESEARCH_PASSES = [
  {
    label: "OFFICIAL FIXTURE AND AVAILABILITY",
    focus: "Use official competition, club, federation and verified team accounts to verify the exact fixture, start time, venue, format, confirmed roster news, injuries and suspensions.",
  },
  {
    label: "FORM AND MATCHUP",
    focus: "Use primary statistics and reputable match coverage to establish recent opponent-adjusted form, scoring or efficiency trends, rest, travel, venue and matchup factors. Do not use market odds.",
  },
  {
    label: "BREAKING NEWS AND PUBLIC SOCIAL",
    focus: "Search recent reputable journalism plus publicly accessible verified social posts from teams, players, journalists and named insiders. Separate confirmed facts from unverified reports and omit anything that cannot be checked.",
  },
] as const

const researchInFlight = new Map<string, Promise<SportsWebResearch | null>>()

export type SportsWebResearchQueryKind = "general" | "factual-sports" | "analysis"

export interface SportsWebResearchInput {
  cacheKey?: string
  locale: string
  localDate: string
  matchContext?: string
  matchStartAt?: string
  mode: AnalysisMode
  query: string
  queryKind: SportsWebResearchQueryKind
  timeZone: string
}

export interface SportsWebSource {
  title: string
  url: string
}

export interface SportsWebResearch {
  summary: string
  sources: SportsWebSource[]
}

interface GroundedSearchResult {
  text: string
  sources: SportsWebSource[]
}

interface GroundedResearchPassResult {
  label: string
  result: GroundedSearchResult
}

interface SportsWebResearchDependencies {
  now?: () => Date
  readCachedResearch?: (cacheKey: string, now: Date) => Promise<SportsWebResearch | null>
  runGroundedSearch?: (prompt: string, signal?: AbortSignal) => Promise<GroundedSearchResult>
  writeCachedResearch?: (cacheKey: string, research: SportsWebResearch, expiresAt: Date) => Promise<void>
}

export function shouldRunSportsWebResearch(
  input: Pick<SportsWebResearchInput, "mode" | "queryKind">,
): boolean {
  // Every prediction needs current evidence. A factual schedule lookup already
  // has a dedicated live-data path and should not spend the research budget.
  return input.queryKind === "analysis"
}

export function buildSportsWebResearchPrompt(input: SportsWebResearchInput): string {
  const matchContext = input.matchContext ? `\nRESOLVED MATCH: ${input.matchContext}` : ""
  return `You are Carry's independent sports research desk. Research the request below using current public web sources. Return factual evidence only, never a prediction.

SOURCE PRIORITY:
1. official club, athlete, player, league, federation and tournament websites;
2. publicly accessible verified Instagram and Telegram pages, plus other official social accounts;
3. primary statistics, roster and injury sources;
4. reputable sports journalism;
5. named analysts only as secondary opinion, clearly labelled as opinion.

RESEARCH RULES:
- Verify the exact upcoming event, tournament, stage, participants and start time. Search the next 30 days when the request does not name a date.
- Do not rely on one website or one broad query. Before writing, make several distinct searches appropriate to this research pass and use independent sources whenever possible.
- Find recent form, opponent quality, roster availability, confirmed injuries or suspensions, rest/travel, venue and matchup information when available.
- Prefer recent dated posts. Treat private, deleted, paywalled or unindexed social content as unavailable and never pretend it was read.
- Do not include bookmaker odds, implied probabilities, betting-market consensus or a win percentage. AiCarry calculates its own estimate later from independent sporting evidence.
- Attach a concrete URL and publication date to every time-sensitive claim. If a claim cannot be verified, omit it.
- Write in locale ${input.locale}. Keep the research compact and evidence-dense.
- End with a short "CONFLICTS OR GAPS" section naming only material information that could not be verified.

USER CONTEXT: local date ${input.localDate}; timezone ${input.timeZone}; requested answer depth ${input.mode}.${matchContext}
REQUEST: ${input.query}`
}

function researchModel() {
  return process.env.GEMINI_RESEARCH_MODEL ?? process.env.GEMINI_ANALYSIS_MODEL ?? "gemini-2.5-flash"
}

function geminiKeys(): string[] {
  const values: string[] = []
  for (let index = 1; index <= 10; index++) {
    const key = process.env[index === 1 ? "GEMINI_API_KEY" : `GEMINI_API_KEY_${index}`]
    if (key) values.push(key)
  }
  return values
}

async function runGeminiGroundedSearch(prompt: string, signal?: AbortSignal): Promise<GroundedSearchResult> {
  let lastError: unknown = new Error("GEMINI_API_KEY is not configured")
  const deadline = Date.now() + SPORTS_WEB_RESEARCH_BUDGET_MS

  for (const apiKey of geminiKeys()) {
    if (signal?.aborted) break
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) break
    try {
      const provider = createGoogleGenerativeAI({ apiKey })
      const result = await generateText({
        model: provider(researchModel()),
        prompt,
        tools: {
          google_search: google.tools.googleSearch({ searchTypes: { webSearch: {} } }),
        },
        // Key rotation must not turn a temporary provider outage into a
        // multi-minute delay before the actual sports analysis starts.
        abortSignal: AbortSignal.any([
          ...(signal ? [signal] : []),
          AbortSignal.timeout(Math.min(SPORTS_WEB_RESEARCH_ATTEMPT_MS, remainingMs)),
        ]),
      })
      const sources = result.sources.flatMap((source): SportsWebSource[] => {
        const candidate = source as unknown as { title?: unknown; url?: unknown }
        return typeof candidate.url === "string" && /^https?:\/\//u.test(candidate.url)
          ? [{ title: typeof candidate.title === "string" ? candidate.title : new URL(candidate.url).hostname, url: candidate.url }]
          : []
      })
      return { text: result.text, sources }
    } catch (error) {
      lastError = error
    }
  }

  throw Date.now() >= deadline ? new Error("Grounded research timed out") : lastError
}

function dedupeSources(sources: SportsWebSource[]): SportsWebSource[] {
  const seen = new Set<string>()
  return sources.filter((source) => {
    if (!source.url || seen.has(source.url)) return false
    seen.add(source.url)
    return true
  })
}

function cachedSources(value: unknown): SportsWebSource[] {
  if (!Array.isArray(value)) return []
  return dedupeSources(value.flatMap((item): SportsWebSource[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return []
    const source = item as { title?: unknown; url?: unknown }
    return typeof source.url === "string" && /^https?:\/\//u.test(source.url)
      ? [{ title: typeof source.title === "string" ? source.title : new URL(source.url).hostname, url: source.url }]
      : []
  }))
}

async function readDatabaseCache(cacheKey: string, now: Date): Promise<SportsWebResearch | null> {
  const [cached] = await db
    .select({ summary: matchResearchCache.summary, sources: matchResearchCache.sources })
    .from(matchResearchCache)
    .where(and(eq(matchResearchCache.cacheKey, cacheKey), gt(matchResearchCache.expiresAt, now)))
    .limit(1)

  if (!cached?.summary.trim()) return null
  return { summary: cached.summary, sources: cachedSources(cached.sources) }
}

async function writeDatabaseCache(cacheKey: string, research: SportsWebResearch, expiresAt: Date): Promise<void> {
  const now = new Date()
  // Expired fixture dossiers are useful to nobody and must not grow the shared
  // cache indefinitely as new matches arrive.
  await db.delete(matchResearchCache).where(lt(matchResearchCache.expiresAt, now))
  await db
    .insert(matchResearchCache)
    .values({
      cacheKey,
      summary: research.summary,
      sources: research.sources,
      model: researchModel(),
      expiresAt,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: matchResearchCache.cacheKey,
      set: {
        summary: research.summary,
        sources: research.sources,
        model: researchModel(),
        expiresAt,
        updatedAt: now,
      },
    })
}

function cacheExpiry(input: SportsWebResearchInput, now: Date): Date {
  const startAt = input.matchStartAt ? Date.parse(input.matchStartAt) : Number.NaN
  const untilStart = Number.isFinite(startAt) ? startAt - now.getTime() : Number.POSITIVE_INFINITY
  const ttlMs = untilStart <= 6 * 60 * 60 * 1_000
    ? 5 * 60 * 1_000
    : untilStart <= 36 * 60 * 60 * 1_000
      ? 15 * 60 * 1_000
      : 60 * 60 * 1_000
  return new Date(now.getTime() + ttlMs)
}

function mergeResearchPasses(results: GroundedResearchPassResult[]): SportsWebResearch {
  const summary = results
    .map(({ label, result }) => {
      const text = result.text.trim().slice(0, MAX_RESEARCH_PASS_CHARS)
      return text ? `## ${label}\n${text}` : ""
    })
    .filter(Boolean)
    .join("\n\n")
    .slice(0, MAX_RESEARCH_CHARS)

  return {
    summary,
    sources: dedupeSources(results.flatMap(({ result }) => result.sources)),
  }
}

async function runWithResearchDeadline<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Grounded research timed out")
      reject(error)
      controller.abort(error)
    }, SPORTS_WEB_RESEARCH_BUDGET_MS)
  })

  try {
    return await Promise.race([run(controller.signal), deadline])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function researchSportsWebContext(
  input: SportsWebResearchInput,
  dependencies: SportsWebResearchDependencies = {},
): Promise<SportsWebResearch | null> {
  if (!shouldRunSportsWebResearch(input)) return null

  const runGroundedSearch = dependencies.runGroundedSearch ?? runGeminiGroundedSearch
  const now = dependencies.now?.() ?? new Date()
  const readCachedResearch = dependencies.readCachedResearch ?? readDatabaseCache
  const writeCachedResearch = dependencies.writeCachedResearch ?? writeDatabaseCache

  if (input.cacheKey) {
    try {
      const cached = await readCachedResearch(input.cacheKey, now)
      if (cached) return cached
    } catch (error) {
      console.warn("[aicarry:web-research] Match cache read unavailable", error instanceof Error ? error.message : error)
    }
  }

  const researchKey = input.cacheKey ? `${researchModel()}:${input.cacheKey}` : undefined
  if (researchKey) {
    const running = researchInFlight.get(researchKey)
    if (running) return running
  }

  const execute = async (): Promise<SportsWebResearch | null> => {
    try {
      const results = await runWithResearchDeadline(async (signal) => {
        const settled = await Promise.allSettled(
          RESEARCH_PASSES.map((pass) => runGroundedSearch(
            `${buildSportsWebResearchPrompt(input)}\n\nRESEARCH PASS: ${pass.label}\n${pass.focus}`,
            signal,
          )),
        )
        const fulfilled = settled.flatMap((result, index): GroundedResearchPassResult[] =>
          result.status === "fulfilled" ? [{ label: RESEARCH_PASSES[index].label, result: result.value }] : [],
        )
        if (fulfilled.length === 0) {
          const failure = settled.find((result) => result.status === "rejected")
          throw failure?.reason ?? new Error("Grounded research returned no usable passes")
        }
        return fulfilled
      })
      const research = mergeResearchPasses(results)
      if (!research.summary) return null

      if (input.cacheKey) {
        try {
          await writeCachedResearch(input.cacheKey, research, cacheExpiry(input, now))
        } catch (error) {
          console.warn("[aicarry:web-research] Match cache write unavailable", error instanceof Error ? error.message : error)
        }
      }
      return research
    } catch (error) {
      console.warn("[aicarry:web-research] Grounded research unavailable", error instanceof Error ? error.message : error)
      return null
    }
  }

  const pending = execute()
  if (researchKey) {
    researchInFlight.set(researchKey, pending)
    void pending.finally(() => {
      if (researchInFlight.get(researchKey) === pending) researchInFlight.delete(researchKey)
    })
  }

  return pending
}
