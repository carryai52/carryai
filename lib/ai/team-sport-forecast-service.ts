import {
  calculateGenericRatingForecast,
  type AiCarryForecast,
  type HistoricalFootballMatch,
} from "./forecast-engine"
import type { SportProfileId } from "./sport-profiles"

export type TeamBaselineSport = "basketball" | "american-football" | "hockey" | "baseball" | "cricket" | "team-baseline"

export interface TeamSportForecastInput {
  eventId: string
  sport: TeamBaselineSport
  home: { id: string; name: string }
  away: { id: string; name: string }
  history: HistoricalFootballMatch[]
  sources: Array<{ source: string; detail: string }>
}

interface TeamBaselineConfig {
  homeAdvantage: number
  minimumTeamHistory: number
}

const CONFIG: Record<TeamBaselineSport, TeamBaselineConfig> = {
  basketball: { homeAdvantage: 28, minimumTeamHistory: 3 },
  "american-football": { homeAdvantage: 24, minimumTeamHistory: 3 },
  hockey: { homeAdvantage: 22, minimumTeamHistory: 3 },
  baseball: { homeAdvantage: 18, minimumTeamHistory: 3 },
  cricket: { homeAdvantage: 15, minimumTeamHistory: 3 },
  "team-baseline": { homeAdvantage: 20, minimumTeamHistory: 3 },
}

/**
 * A deliberately narrow bridge while a profile-specific provider is not
 * connected. It uses only confirmed completed team results and a
 * server-confirmed home side; unavailable sport-specific features do not get
 * fabricated values or weights.
 */
export class TeamSportForecastService {
  calculate(input: TeamSportForecastInput): AiCarryForecast {
    const config = CONFIG[input.sport]
    return calculateGenericRatingForecast({
      eventId: input.eventId,
      home: input.home,
      away: input.away,
      history: input.history,
      sources: input.sources,
      homeAdvantage: config.homeAdvantage,
      minimumTeamHistory: config.minimumTeamHistory,
      sportProfile: input.sport satisfies SportProfileId,
    })
  }
}

export class BasketballForecastService extends TeamSportForecastService {
  calculateBasketball(input: Omit<TeamSportForecastInput, "sport">): AiCarryForecast {
    return this.calculate({ ...input, sport: "basketball" })
  }
}

export class NflRegularForecastService extends TeamSportForecastService {
  calculateNfl(input: Omit<TeamSportForecastInput, "sport">): AiCarryForecast {
    return this.calculate({ ...input, sport: "american-football" })
  }
}

export class HockeyForecastService extends TeamSportForecastService {
  calculateHockey(input: Omit<TeamSportForecastInput, "sport">): AiCarryForecast {
    return this.calculate({ ...input, sport: "hockey" })
  }
}

export class BaseballForecastService extends TeamSportForecastService {
  calculateBaseball(input: Omit<TeamSportForecastInput, "sport">): AiCarryForecast {
    return this.calculate({ ...input, sport: "baseball" })
  }
}

export const basketballForecastService = new BasketballForecastService()
export const nflRegularForecastService = new NflRegularForecastService()
export const hockeyForecastService = new HockeyForecastService()
export const baseballForecastService = new BaseballForecastService()
