export const PLATFORM_ROUTE_LIMIT_MS = 60_000
export const ANALYSIS_ROUTE_BUDGET_MS = 40_000
export const CLASSIFICATION_STAGE_BUDGET_MS = 8_000
export const MODEL_CANDIDATE_BUDGET_MS = 24_000

export function createAnalysisAbortSignal(
  requestSignal: AbortSignal,
  budgetMs = ANALYSIS_ROUTE_BUDGET_MS,
): AbortSignal {
  return AbortSignal.any([
    requestSignal,
    AbortSignal.timeout(budgetMs),
  ])
}
