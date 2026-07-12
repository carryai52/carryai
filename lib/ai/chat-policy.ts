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
