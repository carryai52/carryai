import { createGroq } from "@ai-sdk/groq"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenRouter } from "@openrouter/ai-sdk-provider"
import type { LanguageModel } from "ai"
import { trackApiUsage } from "@/lib/ai/usage"
import { resolveOpenRouterModel } from "./provider-model"

/**
 * Collects all rotation keys for a given env prefix:
 * PREFIX, PREFIX_2, ... PREFIX_10
 */
function collectKeys(prefix: string): string[] {
  const keys: string[] = []
  const base = process.env[prefix]
  if (base) keys.push(base)
  for (let i = 2; i <= 10; i++) {
    const k = process.env[`${prefix}_${i}`]
    if (k) keys.push(k)
  }
  return keys
}

export interface ModelCandidate {
  label: string
  model: LanguageModel
}

/**
 * Task types have different model requirements on Groq:
 * - "structured": needs json_schema support -> openai/gpt-oss-120b
 * - "tools": needs reliable multi-step tool calling -> llama-3.3-70b-versatile
 *   (gpt-oss models on Groq break tool calling with phantom 'commentary' tool calls)
 */
export type ModelTask = "structured" | "tools"

const GROQ_MODEL_BY_TASK: Record<ModelTask, string> = {
  structured: process.env.GROQ_STRUCTURED_MODEL ?? "openai/gpt-oss-120b",
  tools: process.env.GROQ_TOOLS_MODEL ?? "llama-3.3-70b-versatile",
}

/**
 * Builds the full fallback chain. Every API key of every provider becomes a
 * separate candidate, so hitting a rate limit on one key moves to the next.
 *
 * Order depends on the task:
 * - "tools" (final user-facing answer): Gemini FIRST — llama on Groq degrades
 *   badly in Russian (mixes in Chinese/Portuguese tokens). Gemini writes clean
 *   multilingual prose. Groq is the fallback, OpenRouter last.
 * - "structured" (internal classifier, output is JSON): Groq first (fastest,
 *   biggest limits — language quality does not matter for JSON).
 */
export function getModelCandidates(task: ModelTask): ModelCandidate[] {
  const groqCandidates: ModelCandidate[] = collectKeys("GROQ_API_KEY").map((key, i) => {
    const groq = createGroq({ apiKey: key })
    return { label: `groq-key${i + 1}`, model: groq(GROQ_MODEL_BY_TASK[task]) }
  })

  const geminiCandidates: ModelCandidate[] = collectKeys("GEMINI_API_KEY").map((key, i) => {
    const google = createGoogleGenerativeAI({ apiKey: key })
    return { label: `gemini-key${i + 1}`, model: google(process.env.GEMINI_ANALYSIS_MODEL ?? "gemini-2.5-flash") }
  })

  const openrouterCandidates: ModelCandidate[] = collectKeys("OPENROUTER_API_KEY").map((key, i) => {
    const openrouter = createOpenRouter({ apiKey: key })
    return {
      label: `openrouter-key${i + 1}`,
      model: openrouter.chat(resolveOpenRouterModel()),
    }
  })

  return task === "tools"
    ? [...geminiCandidates, ...groqCandidates, ...openrouterCandidates]
    : [...groqCandidates, ...geminiCandidates, ...openrouterCandidates]
}

/**
 * Runs `fn` with each model candidate until one succeeds.
 * Rate-limited / failed keys are skipped automatically.
 */
export async function withModelFallback<T>(
  task: ModelTask,
  fn: (model: LanguageModel, label: string) => Promise<T>,
  options: { abortSignal?: AbortSignal } = {},
): Promise<T> {
  const candidates = getModelCandidates(task)
  if (candidates.length === 0) {
    throw new Error("No AI provider keys configured")
  }

  let lastError: unknown
  for (const candidate of candidates) {
    if (options.abortSignal?.aborted) {
      throw options.abortSignal.reason ?? new Error("model_fallback_aborted")
    }
    const provider = candidate.label.split("-key")[0]
    try {
      const result = await fn(candidate.model, candidate.label)
      trackApiUsage({ provider, keyLabel: candidate.label })
      return result
    } catch (error) {
      lastError = error
      const message = error instanceof Error ? error.message : String(error)
      const rateLimited = /429|rate.?limit|quota|exhausted/i.test(message)
      trackApiUsage({ provider, keyLabel: candidate.label, error: true, rateLimited })
      console.error(`[aicarry] Model candidate ${candidate.label} failed:`, message)
      if (options.abortSignal?.aborted) throw error
    }
  }
  throw lastError
}
