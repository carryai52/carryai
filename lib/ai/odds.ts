interface OddsOutcome {
  name?: string
  price?: number
}

interface OddsMarket {
  key?: string
  outcomes?: OddsOutcome[]
}

interface Bookmaker {
  last_update?: string
  markets?: OddsMarket[]
}

export interface MarketConsensus {
  bookmakers: number
  probabilities: Record<string, number>
  averageOverround: number
  lastUpdated: string | null
}

/** Convert decimal H2H odds into vig-free probabilities and average books. */
export function summarizeH2HMarket(bookmakers: Bookmaker[]): MarketConsensus | null {
  const samples: Array<{ probabilities: Record<string, number>; overround: number }> = []
  let lastUpdated: string | null = null

  for (const bookmaker of bookmakers) {
    const outcomes = bookmaker.markets?.find((market) => market.key === "h2h")?.outcomes ?? []
    const valid = outcomes.filter(
      (outcome): outcome is Required<Pick<OddsOutcome, "name" | "price">> =>
        typeof outcome.name === "string" && typeof outcome.price === "number" && outcome.price > 1,
    )
    if (valid.length < 2) continue

    const implied = valid.map((outcome) => ({ name: outcome.name, value: 1 / outcome.price }))
    const overround = implied.reduce((sum, outcome) => sum + outcome.value, 0)
    if (overround <= 0) continue

    samples.push({
      probabilities: Object.fromEntries(implied.map((outcome) => [outcome.name, outcome.value / overround])),
      overround,
    })

    if (bookmaker.last_update && (!lastUpdated || bookmaker.last_update > lastUpdated)) {
      lastUpdated = bookmaker.last_update
    }
  }

  if (samples.length === 0) return null

  const teams = new Set(samples.flatMap((sample) => Object.keys(sample.probabilities)))
  const probabilities: Record<string, number> = {}
  for (const team of teams) {
    const values = samples.map((sample) => sample.probabilities[team]).filter((value) => value !== undefined)
    probabilities[team] = Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 1000) / 10
  }

  return {
    bookmakers: samples.length,
    probabilities,
    averageOverround:
      Math.round((samples.reduce((sum, sample) => sum + sample.overround, 0) / samples.length) * 1000) / 10,
    lastUpdated,
  }
}
