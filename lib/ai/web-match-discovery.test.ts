import { afterEach, describe, expect, it, vi } from "vitest"
import { discoverUpcomingMatchOnWeb } from "./web-match-discovery"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("discoverUpcomingMatchOnWeb", () => {
  it("does not bind a nested unrelated event to teams named only by the page title", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "test-key")
    const future = new Date(Date.now() + 86_400_000).toISOString()
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("api.search.brave.com")) {
        return {
          ok: true,
          json: async () => ({ web: { results: [{
            title: "BIG vs Aurora upcoming match",
            url: "https://www.hltv.org/matches/example",
            description: "BIG and Aurora meet tomorrow",
          }] } }),
        }
      }
      return {
        ok: true,
        headers: new Headers({ "content-type": "text/html" }),
        text: async () => `<script type="application/ld+json">${JSON.stringify({
          "@type": "SportsEvent",
          name: "Spirit vs Vitality",
          startDate: future,
          homeTeam: { name: "Spirit" },
          awayTeam: { name: "Vitality" },
        })}</script>`,
      }
    }))

    const result = await discoverUpcomingMatchOnWeb({
      teams: ["BIG", "Aurora"],
      sport: "cs2",
      daysAhead: 30,
    })

    expect(result.events).toEqual([])
  })

  it("confirms a match from same-record application data when JSON-LD is absent", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "test-key")
    const future = new Date(Date.now() + 86_400_000).toISOString()
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes("api.search.brave.com")) {
        return {
          ok: true,
          json: async () => ({ web: { results: [{
            title: "BIG vs Aurora",
            url: "https://www.hltv.org/matches/1/big-vs-aurora",
            description: "BIG faces Aurora",
          }] } }),
        }
      }
      return {
        ok: true,
        headers: new Headers({ "content-type": "text/html" }),
        text: async () => `<script type="application/json">${JSON.stringify({ match: {
          sport: "cs2",
          startTime: future,
          home: { name: "BIG" },
          away: { name: "Aurora" },
        } })}</script>`,
      }
    }))

    const result = await discoverUpcomingMatchOnWeb({
      teams: ["Aurora", "BIG"],
      sport: "cs2",
      daysAhead: 30,
    })
    expect(result.events[0]).toMatchObject({
      home: "BIG",
      away: "Aurora",
      homeAwayConfirmed: true,
      sportKey: "esports_cs2",
    })
  })

  it("creates distinct fixture ids for simultaneous matches on one schedule page", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "test-key")
    const future = new Date(Date.now() + 86_400_000).toISOString()
    const matches = [
      { "@type": "SportsEvent", sport: "basketball", startDate: future, homeTeam: { name: "Alpha" }, awayTeam: { name: "Beta" } },
      { "@type": "SportsEvent", sport: "basketball", startDate: future, homeTeam: { name: "Gamma" }, awayTeam: { name: "Delta" } },
    ]
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input))
      if (url.hostname === "api.search.brave.com") {
        const query = url.searchParams.get("q") ?? ""
        return {
          ok: true,
          json: async () => ({ web: { results: [{
            title: query,
            url: "https://www.espn.com/basketball/schedule",
            description: query,
          }] } }),
        }
      }
      return {
        ok: true,
        headers: new Headers({ "content-type": "text/html" }),
        text: async () => `<script type="application/ld+json">${JSON.stringify(matches)}</script>`,
      }
    }))

    const first = await discoverUpcomingMatchOnWeb({ teams: ["Alpha", "Beta"], sport: "basketball", daysAhead: 30 })
    const second = await discoverUpcomingMatchOnWeb({ teams: ["Gamma", "Delta"], sport: "basketball", daysAhead: 30 })
    expect(first.events[0]?.eventId).toBeTruthy()
    expect(second.events[0]?.eventId).toBeTruthy()
    expect(first.events[0]?.eventId).not.toBe(second.events[0]?.eventId)
  })
})
