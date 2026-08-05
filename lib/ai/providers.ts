import { createDeepSeek } from "@ai-sdk/deepseek"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createGroq } from "@ai-sdk/groq"
import { createOpenRouter } from "@openrouter/ai-sdk-provider"
import type { LanguageModel } from "ai"
import { trackApiUsage } from "@/lib/ai/usage"
import { resolveOpenRouterModel } from "./provider-model"

/** Collects rotation keys: PREFIX, PREFIX_2, ... PREFIX_10. */
function collectKeys(prefix: string): string[] {
  const keys: string[] = []
  const base = process.env[prefix]
  if (base) keys.push(base)
  for (let i = 2; i <= 10; i++) {
    const key = process.env[`${prefix}_${i}`]
    if (key) keys.push(key)
  }
  return keys
}

export interface ModelCandidate {
  label: string
  model: LanguageModel
}

/**
 * - structured: internal entity/intent extraction
 * - tools: final user-facing analysis with sports tools
 */
export type ModelTask = "structured" | "tools"

const GROQ_MODEL_BY_TASK: Record<ModelTask, string> = {
  structured: process.env.GROQ_STRUCTURED_MODEL ?? "openai/gpt-oss-120b",
  tools: process.env.GROQ_TOOLS_MODEL ?? "llama-3.3-70b-versatile",
}

const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL ?? "deepseek-v4-flash"

/**
 * Direct DeepSeek is the preferred provider when configured. The existing
 * providers remain fail-open fallbacks: they are used only when DeepSeek
 * itself fails or has not yet been configured.
 */
export function getModelCandidates(task: ModelTask): ModelCandidate[] {
  const deepseekCandidates: ModelCandidate[] = collectKeys("DEEPSEEK_API_KEY").map((key, index) => {
    const deepseek = createDeepSeek({ apiKey: key })
    return { label: `deepseek-key${index + 1}`, model: deepseek(DEEPSEEK_MODEL) }
  })

  const groqCandidates: ModelCandidate[] = collectKeys("GROQ_API_KEY").map((key, index) => {
    const groq = createGroq({ apiKey: key })
    return { label: `groq-key${index + 1}`, model: groq(GROQ_MODEL_BY_TASK[task]) }
  })

  const geminiCandidates: ModelCandidate[] = collectKeys("GEMINI_API_KEY").map((key, index) => {
    const google = createGoogleGenerativeAI({ apiKey: key })
    return { label: `gemini-key${index + 1}`, model: google(process.env.GEMINI_ANALYSIS_MODEL ?? "gemini-2.5-flash") }
  })

  const openrouterCandidates: ModelCandidate[] = collectKeys("OPENROUTER_API_KEY").map((key, index) => {
    const openrouter = createOpenRouter({ apiKey: key })
    return {
      label: `openrouter-key${index + 1}`,
      model: openrouter.chat(resolveOpenRouterModel()),
    }
  })

  return task === "tools"
    ? [...deepseekCandidates, ...geminiCandidates, ...groqCandidates, ...openrouterCandidates]
    : [...deepseekCandidates, ...groqCandidates, ...geminiCandidates, ...openrouterCandidates]
}

/** Runs fn with each model candidate until one succeeds. */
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
