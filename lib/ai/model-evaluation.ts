export interface DatedForecastSample {
  probabilities: Record<string, number>
  actualOutcome: string
  completedAt: string
}

export interface EvaluationMetrics {
  sampleSize: number
  brierScore: number | null
  logLoss: number | null
  calibrationError: number | null
  accuracy: number | null
  probabilityBuckets: Array<{ lower: number; upper: number; count: number; predicted: number; observed: number }>
}

function rounded(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function normalized(probabilities: Record<string, number>): Array<[string, number]> {
  const entries = Object.entries(probabilities).filter((entry): entry is [string, number] => Number.isFinite(entry[1]) && entry[1] >= 0)
  const total = entries.reduce((sum, [, value]) => sum + value, 0)
  return total > 0 ? entries.map(([label, value]) => [label, value / total]) : []
}

/** Oldest observations train, the next window validates, and newest hold out. */
export function chronologicalEvaluationSplit<T extends { completedAt: string }>(samples: readonly T[]): {
  train: T[]
  validation: T[]
  test: T[]
} {
  const ordered = samples
    .filter((sample) => Number.isFinite(Date.parse(sample.completedAt)))
    .slice()
    .sort((left, right) => Date.parse(left.completedAt) - Date.parse(right.completedAt))
  const trainEnd = Math.floor(ordered.length * 0.7)
  const validationEnd = Math.floor(ordered.length * 0.85)
  return {
    train: ordered.slice(0, trainEnd),
    validation: ordered.slice(trainEnd, validationEnd),
    test: ordered.slice(validationEnd),
  }
}

export function evaluateForecastSamples(samples: readonly DatedForecastSample[]): EvaluationMetrics {
  const valid = samples.flatMap((sample) => {
    const probabilities = normalized(sample.probabilities)
    return probabilities.some(([label]) => label === sample.actualOutcome) ? [{ ...sample, probabilities }] : []
  })
  if (valid.length === 0) {
    return { sampleSize: 0, brierScore: null, logLoss: null, calibrationError: null, accuracy: null, probabilityBuckets: [] }
  }
  const buckets = Array.from({ length: 10 }, (_, index) => ({
    lower: index / 10,
    upper: (index + 1) / 10,
    count: 0,
    predictedTotal: 0,
    observedTotal: 0,
  }))
  let brier = 0
  let logLoss = 0
  let correct = 0
  for (const sample of valid) {
    const predicted = sample.probabilities.reduce((best, entry) => entry[1] > best[1] ? entry : best)
    if (predicted[0] === sample.actualOutcome) correct += 1
    logLoss += -Math.log(Math.max(1e-9, sample.probabilities.find(([label]) => label === sample.actualOutcome)?.[1] ?? 1e-9))
    for (const [label, probability] of sample.probabilities) {
      const observed = label === sample.actualOutcome ? 1 : 0
      brier += (probability - observed) ** 2 / sample.probabilities.length
      const bucket = buckets[Math.min(9, Math.floor(probability * 10))]
      bucket.count += 1
      bucket.predictedTotal += probability
      bucket.observedTotal += observed
    }
  }
  const probabilityBuckets = buckets.filter((bucket) => bucket.count > 0).map((bucket) => ({
    lower: bucket.lower,
    upper: bucket.upper,
    count: bucket.count,
    predicted: rounded(bucket.predictedTotal / bucket.count),
    observed: rounded(bucket.observedTotal / bucket.count),
  }))
  const observations = probabilityBuckets.reduce((sum, bucket) => sum + bucket.count, 0)
  const calibrationError = probabilityBuckets.reduce(
    (sum, bucket) => sum + Math.abs(bucket.predicted - bucket.observed) * bucket.count,
    0,
  ) / observations
  return {
    sampleSize: valid.length,
    brierScore: rounded(brier / valid.length),
    logLoss: rounded(logLoss / valid.length),
    calibrationError: rounded(calibrationError),
    accuracy: rounded(correct / valid.length),
    probabilityBuckets,
  }
}

export function promotionDecision(
  candidate: Pick<EvaluationMetrics, "sampleSize" | "brierScore" | "logLoss" | "calibrationError">,
  baseline: Pick<EvaluationMetrics, "sampleSize" | "brierScore" | "logLoss" | "calibrationError">,
  options: { minimumSample?: number; maximumCalibrationRegression?: number } = {},
): { promote: boolean; reason: string } {
  const minimumSample = options.minimumSample ?? 200
  const maximumCalibrationRegression = options.maximumCalibrationRegression ?? 0.02
  if (candidate.sampleSize < minimumSample || baseline.sampleSize < minimumSample) return { promote: false, reason: "insufficient_holdout_sample" }
  if (candidate.brierScore === null || candidate.logLoss === null || candidate.calibrationError === null || baseline.brierScore === null || baseline.logLoss === null || baseline.calibrationError === null) {
    return { promote: false, reason: "incomplete_holdout_metrics" }
  }
  const properScoreImproved = candidate.brierScore < baseline.brierScore || candidate.logLoss < baseline.logLoss
  if (!properScoreImproved) return { promote: false, reason: "no_proper_score_improvement" }
  if (candidate.calibrationError - baseline.calibrationError > maximumCalibrationRegression) {
    return { promote: false, reason: "calibration_regressed" }
  }
  return { promote: true, reason: "holdout_improved" }
}
