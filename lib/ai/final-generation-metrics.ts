import type { AnalysisMode } from "./types"

const WINDOW_MS = 24 * 60 * 60 * 1_000
const HOUR_MS = 60 * 60 * 1_000
const MAX_SAMPLES = 2_000

interface FinalGenerationSample {
  at: number
  fallbackRendererUsed: boolean
  mode: AnalysisMode
  sport: string
  provider: string
  attemptedProviders: string[]
}

export interface FinalGenerationMetrics {
  fallbackRate1h: number
  fallbackRate24h: number
  fallbackRateByProvider: Record<string, number>
  fallbackRateByMode: Record<AnalysisMode, number>
  fallbackRateBySport: Record<string, number>
}

// This is intentionally a bounded warm-instance rolling window. Every raw
// outcome is also emitted in structured Vercel logs, where production-wide
// dashboards can aggregate it across serverless instances.
const samples: FinalGenerationSample[] = []

function rate(values: readonly FinalGenerationSample[]): number {
  if (values.length === 0) return 0
  return Math.round((values.filter((sample) => sample.fallbackRendererUsed).length / values.length) * 10_000) / 100
}

function groupedRate(values: readonly FinalGenerationSample[], key: (sample: FinalGenerationSample) => string): Record<string, number> {
  const groups = new Map<string, FinalGenerationSample[]>()
  for (const value of values) {
    const groupKey = key(value)
    const group = groups.get(groupKey) ?? []
    group.push(value)
    groups.set(groupKey, group)
  }
  return Object.fromEntries([...groups.entries()].map(([groupKey, group]) => [groupKey, rate(group)]))
}

function providerGroupedRate(values: readonly FinalGenerationSample[]): Record<string, number> {
  const groups = new Map<string, FinalGenerationSample[]>()
  for (const value of values) {
    for (const provider of new Set(value.attemptedProviders.length > 0 ? value.attemptedProviders : [value.provider])) {
      const group = groups.get(provider) ?? []
      group.push(value)
      groups.set(provider, group)
    }
  }
  return Object.fromEntries([...groups.entries()].map(([provider, group]) => [provider, rate(group)]))
}

export function recordFinalGenerationOutcome(
  outcome: Omit<FinalGenerationSample, "at" | "attemptedProviders"> & { attemptedProviders?: readonly string[] },
  now = Date.now(),
): FinalGenerationMetrics {
  samples.push({
    ...outcome,
    at: now,
    attemptedProviders: [...new Set(outcome.attemptedProviders?.filter(Boolean) ?? [])],
  })
  const cutoff = now - WINDOW_MS
  while (samples.length > MAX_SAMPLES || samples[0]?.at < cutoff) samples.shift()
  const window = samples.filter((sample) => sample.at >= cutoff)
  const hourWindow = window.filter((sample) => sample.at >= now - HOUR_MS)
  const byMode = groupedRate(window, (sample) => sample.mode)
  return {
    fallbackRate1h: rate(hourWindow),
    fallbackRate24h: rate(window),
    fallbackRateByProvider: providerGroupedRate(window),
    fallbackRateByMode: {
      instant: byMode.instant ?? 0,
      medium: byMode.medium ?? 0,
      high: byMode.high ?? 0,
      full: byMode.full ?? 0,
    },
    fallbackRateBySport: groupedRate(window, (sample) => sample.sport),
  }
}
