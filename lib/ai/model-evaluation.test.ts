import { describe, expect, it } from "vitest"
import { chronologicalEvaluationSplit, evaluateForecastSamples, promotionDecision } from "./model-evaluation"

const samples = Array.from({ length: 20 }, (_, index) => ({
  probabilities: { A: 60, B: 40 },
  actualOutcome: index % 3 === 0 ? "B" : "A",
  completedAt: new Date(Date.UTC(2030, 0, index + 1)).toISOString(),
}))

describe("historical model evaluation", () => {
  it("uses chronological train/validation/test windows rather than a random split", () => {
    const split = chronologicalEvaluationSplit([...samples].reverse())
    expect(split.train.at(-1)!.completedAt < split.validation[0]!.completedAt).toBe(true)
    expect(split.validation.at(-1)!.completedAt < split.test[0]!.completedAt).toBe(true)
    expect(split.train.length + split.validation.length + split.test.length).toBe(samples.length)
  })

  it("reports proper scoring, accuracy and probability buckets", () => {
    const metrics = evaluateForecastSamples(samples)
    expect(metrics.sampleSize).toBe(20)
    expect(metrics.brierScore).toBeTypeOf("number")
    expect(metrics.logLoss).toBeTypeOf("number")
    expect(metrics.accuracy).toBeGreaterThan(0)
    expect(metrics.probabilityBuckets.length).toBeGreaterThan(0)
  })

  it("promotes only when a proper score improves without material calibration harm", () => {
    expect(promotionDecision(
      { brierScore: 0.19, logLoss: 0.61, calibrationError: 0.04, sampleSize: 300 },
      { brierScore: 0.22, logLoss: 0.64, calibrationError: 0.04, sampleSize: 300 },
    ).promote).toBe(true)
    expect(promotionDecision(
      { brierScore: 0.19, logLoss: 0.61, calibrationError: 0.12, sampleSize: 300 },
      { brierScore: 0.22, logLoss: 0.64, calibrationError: 0.04, sampleSize: 300 },
    ).promote).toBe(false)
  })
})
