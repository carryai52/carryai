import { createGoogleGenerativeAI, google } from "@ai-sdk/google"
import { generateText } from "ai"
import type { AnalysisMode } from "./types"

const MAX_RESEARCH_CHARS = 12_000
export const SPORTS_WEB_RESEARCH_BUDGET_MS = 8_000
const SPORTS_WEB_RESEARCH_ATTEMPT_MS = 5_000

export type SportsWebResearchQueryKind = "general" | "factual-sports" | "analysis"

export interface SportsWebResearchInput {
  locale: string
  localDate: string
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

interface SportsWebResearchDependencies {
  runGroundedSearch?: (prompt: string, signal?: AbortSignal) => Promise<GroundedSearchResult>
}

export function shouldRunSportsWebResearch(
  input: Pick<SportsWebResearchInput, "mode" | "queryKind">,
): boolean {
  return input.queryKind === "analysis" && (input.mode === "high" || input.mode === "full")
}

export function buildSportsWebResearchPrompt(input: SportsWebResearchInput): string {
  return `Research the sports request below using current public web sources. Return factual evidence only, not a prediction.

SOURCE PRIORITY:
1. official club, athlete, player, league, federation and tournament websites;
2. publicly accessible verified Instagram and Telegram pages, plus other official social accounts;
3. primary statistics, roster and injury sources;
4. reputable sports journalism;
5. named analysts only as secondary opinion, clearly labelled as opinion.

RESEARCH RULES:
- Verify the exact upcoming event, tournament, stage, participants and start time. Search the next 30 days when the request does not name a date.
- Find recent form, opponent quality, roster availability, confirmed injuries or suspensions, rest/travel, venue and matchup information when available.
- Prefer recent dated posts. Treat private, deleted, paywalled or unindexed social content as unavailable and never pretend it was read.
- Do not include bookmaker odds, implied probabilities, betting-market consensus or a win percentage. AiCarry calculates its own estimate later from independent sporting evidence.
- Attach a concrete URL and publication date to every time-sensitive claim. If a claim cannot be verified, omit it.
- Write in locale ${input.locale}. Keep the research compact and evidence-dense.

USER CONTEXT: local date ${input.localDate}; timezone ${input.timeZone}; analysis depth ${input.mode}.
REQUEST: ${input.query}`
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
        model: provider(process.env.GEMINI_RESEARCH_MODEL ?? "gemini-2.5-flash"),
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
  try {
    const result = await runWithResearchDeadline((signal) =>
      runGroundedSearch(buildSportsWebResearchPrompt(input), signal),
    )
    const seen = new Set<string>()
    const sources = result.sources.filter((source) => {
      if (seen.has(source.url)) return false
      seen.add(source.url)
      return true
    })
    return {
      summary: result.text.trim().slice(0, MAX_RESEARCH_CHARS),
      sources,
    }
  } catch (error) {
    console.warn("[aicarry:web-research] Grounded research unavailable", error instanceof Error ? error.message : error)
    return null
  }
}
