/**
 * Boundary for a future player-level tennis model.
 *
 * Tennis cannot share the generic team-Elo model: player Elo, surface Elo,
 * opponent-adjusted recent form, serve/return metrics, fatigue and confirmed
 * availability are required before a probability can be presented as a
 * statistical forecast.
 */
export interface TennisForecastRequest {
  eventId: string
  sport: string
  sportKey: string
  home: string
  away: string
  startTime: string
}

export class TennisForecastService {
  /**
   * No player-history provider is connected yet. Deliberately fail closed
   * instead of treating listing order as a home advantage.
   */
  async calculate(request: TennisForecastRequest): Promise<never> {
    void request
    throw new Error("tennis_statistical_data_unavailable")
  }
}

export const tennisForecastService = new TennisForecastService()
