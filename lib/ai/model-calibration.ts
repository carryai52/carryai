export interface CalibrationSample {
  probabilities: Record<string, number>
  actualOutcome: string
}

export interface CalibrationMetrics {
  sampleSize: number
  logLoss: number | null
  brierScore: number | null
  calibrationError: number | null
  accuracy: number | null
  temperature: number
  calibration: {
    bins: Array<{ lower: number; upper: number; count: number; predicted: number; observed: number }>
  }
}

function normalize(probabilities: Record<string, number>): Array<[string, number]> {
  const entries = Object.entries(probabilities)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] >= 0)
  const total = entries.reduce((sum, [, value]) => sum + value, 0)
  if (total <= 0) return []
  return entries.map(([label, value]) => [label, value / total])
}

export function applyTemperatureCalibration(probabilities: Record<string, number>, temperature: number): Record<string, number> {
  const normalized = normalize(probabilities)
  const safeTemperature = Number.isFinite(temperature) ? Math.min(Math.max(temperature, 0.5), 2) : 1
  if (normalized.length < 2 || safeTemperature === 1) return Object.fromEntries(normalized)
  const adjusted = normalized.map(([label, value]) => [label, Math.max(1e-9, value) ** (1 / safeTemperature)] as const)
  const total = adjusted.reduce((sum, [, value]) => sum + value, 0)
  return Object.fromEntries(adjusted.map(([label, value]) => [label, value / total]))
}

function logLoss(samples: CalibrationSample[], temperature: number): number {
  let total = 0
  for (const sample of samples) {
    const calibrated = applyTemperatureCalibration(sample.probabilities, temperature)
    total += -Math.log(Math.max(1e-9, calibrated[sample.actualOutcome] ?? 1e-9))
  }
  return total / samples.length
}

function rounded(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

/**
 * Fits one transparent temperature parameter on settled forecasts. It is not
 * enabled for sparse data, avoiding fake historical confidence claims.
 */
export function calculateCalibrationMetrics(samples: CalibrationSample[]): CalibrationMetrics {
  const valid = samples.filter((sample) => normalize(sample.probabilities).some(([label]) => label === sample.actualOutcome))
  if (valid.length === 0) {
    return { sampleSize: 0, logLoss: null, brierScore: null, calibrationError: null, accuracy: null, temperature: 1, calibration: { bins: [] } }
  }

  let temperature = 1
  if (valid.length >= 100) {
    let bestLoss = Number.POSITIVE_INFINITY
    for (let candidate = 0.5; candidate <= 2.0001; candidate += 0.05) {
      const candidateLoss = logLoss(valid, candidate)
      if (candidateLoss < bestLoss) {
        bestLoss = candidateLoss
        temperature = Math.round(candidate * 100) / 100
      }
    }
  }

  const bins = Array.from({ length: 10 }, (_, index) => ({
    lower: index / 10,
    upper: (index + 1) / 10,
    count: 0,
    predictedTotal: 0,
    observedTotal: 0,
  }))
  let brier = 0
  let correct = 0
  for (const sample of valid) {
    const calibrated = applyTemperatureCalibration(sample.probabilities, temperature)
    const entries = normalize(calibrated)
    const predicted = entries.reduce((best, entry) => entry[1] > best[1] ? entry : best)
    if (predicted[0] === sample.actualOutcome) correct += 1
    let sampleBrier = 0
    for (const [label, probability] of entries) {
      const actual = label === sample.actualOutcome ? 1 : 0
      sampleBrier += (probability - actual) ** 2
      const index = Math.min(9, Math.floor(probability * 10))
      const bucket = bins[index]
      bucket.count += 1
      bucket.predictedTotal += probability
      bucket.observedTotal += actual
    }
    brier += sampleBrier / entries.length
  }
  const calibration = bins
    .filter((bin) => bin.count > 0)
    .map((bin) => ({
      lower: bin.lower,
      upper: bin.upper,
      count: bin.count,
      predicted: bin.predictedTotal / bin.count,
      observed: bin.observedTotal / bin.count,
    }))
  const calibrationError = calibration.reduce((sum, bin) => sum + Math.abs(bin.predicted - bin.observed) * bin.count, 0) /
    bins.reduce((sum, bin) => sum + bin.count, 0)

  return {
    sampleSize: valid.length,
    logLoss: rounded(logLoss(valid, temperature)),
    brierScore: rounded(brier / valid.length),
    calibrationError: rounded(calibrationError),
    accuracy: rounded(correct / valid.length),
    temperature,
    calibration: { bins: calibration.map((bin) => ({ ...bin, predicted: rounded(bin.predicted), observed: rounded(bin.observed) })) },
  }
}
