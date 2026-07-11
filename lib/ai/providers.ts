import { createGroq } from "@ai-sdk/groq"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenRouter } from "@openrouter/ai-sdk-provider"
import type { LanguageModel } from "ai"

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
 * Builds the full fallback chain:
 * Groq (fast, generous limits) -> Gemini -> OpenRouter (free models).
 * Every API key of every provider becomes a separate candidate,
 * so hitting a rate limit on one key automatically moves to the next.
 */
export function getModelCandidates(): ModelCandidate[] {
  const candidates: ModelCandidate[] = []

  for (const [i, key] of collectKeys("GROQ_API_KEY").entries()) {
    const groq = createGroq({ apiKey: key })
    candidates.push({
      label: `groq-key${i + 1}`,
      // gpt-oss-120b supports both structured outputs (json_schema) and tool calling on Groq
      model: groq("openai/gpt-oss-120b"),
    })
  }

  for (const [i, key] of collectKeys("GEMINI_API_KEY").entries()) {
    const google = createGoogleGenerativeAI({ apiKey: key })
    candidates.push({
      label: `gemini-key${i + 1}`,
      model: google("gemini-2.5-flash"),
    })
  }

  for (const [i, key] of collectKeys("OPENROUTER_API_KEY").entries()) {
    const openrouter = createOpenRouter({ apiKey: key })
    candidates.push({
      label: `openrouter-key${i + 1}`,
      model: openrouter.chat("meta-llama/llama-3.3-70b-instruct:free"),
    })
  }

  return candidates
}

/**
 * Runs `fn` with each model candidate until one succeeds.
 * Rate-limited / failed keys are skipped automatically.
 */
export async function withModelFallback<T>(fn: (model: LanguageModel, label: string) => Promise<T>): Promise<T> {
  const candidates = getModelCandidates()
  if (candidates.length === 0) {
    throw new Error("No AI provider keys configured")
  }

  let lastError: unknown
  for (const candidate of candidates) {
    try {
      return await fn(candidate.model, candidate.label)
    } catch (error) {
      lastError = error
      console.error(`[v0] Model candidate ${candidate.label} failed:`, error instanceof Error ? error.message : error)
    }
  }
  throw lastError
}
