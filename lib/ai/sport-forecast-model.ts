/**
 * Public boundary shared by every statistical sport model. Discovery and LLM
 * text never cross this boundary as numeric values: collectors return factual
 * data, builders create explicit features, and the model freezes probabilities.
 */
export interface SportModelEvent {
  eventId: string
  sport: string
  sportKey: string
  league?: string
  home: string
  away: string
  startTime: string
}

export type SportFeatureSourceType =
  | "historical-results"
  | "fixture"
  | "official-context"
  | "verified-context"
  | "unavailable"

export interface SportModelFeature<T = number> {
  id: string
  value?: T
  available: boolean
  confidence: number
  evidenceIds: string[]
  sourceType: SportFeatureSourceType
}

export interface SportModelSignal {
  id: string
  featureIds: string[]
  favoredSide: "home" | "away" | "neutral"
  strength: "tiny" | "small" | "moderate" | "strong"
}

export interface SportRawPrediction {
  probabilities: Record<string, number>
}

export interface SportForecast {
  eventId: string
  sportProfile: string
  probabilities: Record<string, number>
  rawProbabilities: Record<string, number>
  calibratedProbabilities: Record<string, number>
  modelVersion: string
  calibrationVersion: string
  coverage: number
  features: Record<string, unknown>
  signals: SportModelSignal[]
  evidenceIds: string[]
  createdAt: string
  dataSnapshotAt: string
}

export interface SportForecastModel<
  THistorical = unknown,
  TContext = unknown,
  TFeatures = Record<string, SportModelFeature<unknown>>,
  TRawPrediction extends SportRawPrediction = SportRawPrediction,
> {
  readonly id: string
  readonly modelVersion: string
  collectHistoricalData(event: SportModelEvent): Promise<THistorical>
  collectContext(event: SportModelEvent): Promise<TContext>
  buildFeatures(event: SportModelEvent, historical: THistorical, context: TContext): TFeatures
  predict(features: TFeatures): TRawPrediction
  calibrate(rawPrediction: TRawPrediction): SportRawPrediction | Promise<SportRawPrediction>
  buildSignals(features: TFeatures, prediction: SportRawPrediction): SportModelSignal[]
}

export function unavailableSportFeature<T = number>(id: string): SportModelFeature<T> {
  return {
    id,
    available: false,
    confidence: 0,
    evidenceIds: [],
    sourceType: "unavailable",
  }
}
