export const PLATFORM_ROUTE_LIMIT_MS = 60_000
export const ANALYSIS_ROUTE_BUDGET_MS = 45_000
export const CLASSIFICATION_STAGE_BUDGET_MS = 8_000
export const MODEL_CANDIDATE_BUDGET_MS = 28_000
/** One bounded inference after the server has already frozen a forecast. */
export const FINAL_GENERATION_BUDGET_MS = 12_000
/** A repair is independent of the initial generation and gets its own budget. */
export const QUALITY_REPAIR_BUDGET_MS = 6_000

export function createAnalysisAbortSignal(
  requestSignal: AbortSignal,
  budgetMs = ANALYSIS_ROUTE_BUDGET_MS,
): AbortSignal {
  return AbortSignal.any([
    requestSignal,
    AbortSignal.timeout(budgetMs),
  ])
}
