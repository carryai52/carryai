import { describe, expect, it } from "vitest"
import { formatOddsApiTimestamp, normalizeUpcomingEvents } from "./upcoming-events"

const sport = { key: "soccer_world_cup", title: "World Cup", group: "Soccer" }

describe("30-day upcoming event window", () => {
  it("uses the provider's second-precision timestamp format", () => {
    expect(formatOddsApiTimestamp(new Date("2026-07-16T12:34:56.789Z"))).toBe("2026-07-16T12:34:56Z")
  })

  it("includes the exact day-30 boundary and excludes day 31 and already-started events", () => {
    const now = new Date("2026-07-16T12:00:00.000Z")
    const events = normalizeUpcomingEvents(
      [
        { id: "past", commence_time: "2026-07-16T11:59:59.000Z", home_team: "A", away_team: "B" },
        { id: "day30", commence_time: "2026-08-15T12:00:00.000Z", home_team: "Argentina", away_team: "Spain" },
        { id: "day31", commence_time: "2026-08-16T12:00:00.000Z", home_team: "C", away_team: "D" },
      ],
      sport,
      { now, daysAhead: 30 },
    )

    expect(events.map((event) => event.id)).toEqual(["day30"])
  })

  it("finds a named team beyond the first five events", () => {
    const now = new Date("2026-07-16T12:00:00.000Z")
    const rows = Array.from({ length: 8 }, (_, index) => ({
      id: String(index),
      commence_time: new Date(now.getTime() + (index + 1) * 86_400_000).toISOString(),
      home_team: index === 7 ? "Argentina" : `Team ${index}`,
      away_team: index === 7 ? "Spain" : `Opponent ${index}`,
    }))

    expect(normalizeUpcomingEvents(rows, sport, { now, daysAhead: 30, teamFilter: "Argentina" })).toHaveLength(1)
  })
})
