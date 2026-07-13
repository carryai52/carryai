import type { AnalysisMode } from "./types"

export const MODE_COST: Readonly<Record<AnalysisMode, number>> = {
  instant: 1,
  medium: 3,
  high: 5,
  full: 10,
}

export function normalizeAnalysisMode(value: unknown): AnalysisMode {
  return typeof value === "string" && value in MODE_COST ? (value as AnalysisMode) : "medium"
}

export function getModeCost(mode: AnalysisMode): number {
  return MODE_COST[mode]
}

/** Keep the requested depth when possible, otherwise use the best affordable mode. */
export function selectAffordableMode(balance: number, preferred: AnalysisMode): AnalysisMode | null {
  if (MODE_COST[preferred] <= balance) return preferred

  const modesByDepth: AnalysisMode[] = ["full", "high", "medium", "instant"]
  return modesByDepth.find((mode) => MODE_COST[mode] <= balance) ?? null
}
