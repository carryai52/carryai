import { describe, expect, it } from "vitest"
import { summarizeH2HMarket } from "./odds"

describe("summarizeH2HMarket", () => {
  it("removes bookmaker margin before averaging probabilities", () => {
    const result = summarizeH2HMarket([
      {
        last_update: "2026-07-12T10:00:00Z",
        markets: [
          {
            key: "h2h",
            outcomes: [
              { name: "Alpha", price: 1.8 },
              { name: "Beta", price: 2.2 },
            ],
          },
        ],
      },
    ])

    expect(result?.bookmakers).toBe(1)
    expect(result?.probabilities.Alpha).toBeCloseTo(55, 0)
    expect(result?.probabilities.Beta).toBeCloseTo(45, 0)
    expect(result?.lastUpdated).toBe("2026-07-12T10:00:00Z")
  })

  it("ignores incomplete markets", () => {
    expect(summarizeH2HMarket([{ markets: [{ key: "h2h", outcomes: [{ name: "Alpha", price: 1.5 }] }] }])).toBeNull()
  })
})
