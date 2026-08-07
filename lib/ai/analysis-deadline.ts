export const PLATFORM_ROUTE_LIMIT_MS = 60_000
export const ANALYSIS_ROUTE_BUDGET_MS = 45_000
/** Server resolution, collection and statistical forecasting may not consume the final wording window. */
export const SERVER_PREPARATION_BUDGET_MS = 25_000
/** Reserved for the ordered final LLM provider chain after the forecast is frozen. */
export const FINAL_GENERATION_RESERVED_MS = 15_000
/** Reserve the tail of the route for validating, streaming and persisting the answer. */
export const PERSISTENCE_RENDER_RESERVE_MS = 2_000
export const CLASSIFICATION_STAGE_BUDGET_MS = 8_000
export const MODEL_CANDIDATE_BUDGET_MS = 28_000
/** One bounded inference after the server has already frozen a forecast. */
export const FINAL_GENERATION_BUDGET_MS = 12_000
/** A repair is independent of the initial generation and gets its own budget. */
export const QUALITY_REPAIR_BUDGET_MS = 6_000

/** Per-provider ceilings for one-shot frozen forecast reasoning. */
export const FINAL_PROVIDER_BUDGET_MS = {
  deepseek: 10_000,
  gemini: 8_000,
  groq: 7_000,
} as const
/** Keep the persistence window intact when OpenRouter gets the remaining final budget. */
export const FINAL_PROVIDER_REMAINING_RESERVE_MS = PERSISTENCE_RENDER_RESERVE_MS

export function createAnalysisAbortSignal(
  requestSignal: AbortSignal,
  budgetMs = ANALYSIS_ROUTE_BUDGET_MS,
): AbortSignal {
  return AbortSignal.any([
    requestSignal,
    AbortSignal.timeout(budgetMs),
  ])
}
