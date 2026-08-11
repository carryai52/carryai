import { describe, expect, it } from "vitest"
import { selectUniqueUpcomingEventByTeams } from "./confirmed-event-selection"

describe("selectUniqueUpcomingEventByTeams", () => {
  it("requires exact team identities instead of partial names", () => {
    const result = selectUniqueUpcomingEventByTeams({
      events: [{ isUpcoming: true, home: "Los Angeles", away: "New York" }],
    }, ["Los Angeles Lakers", "New York Knicks"])
    expect(result).toBeNull()
  })

  it("fails closed when the same pair has multiple upcoming fixtures", () => {
    const events = [
      { id: "first", isUpcoming: true, home: "Team A", away: "Team B" },
      { id: "second", isUpcoming: true, home: "Team B", away: "Team A" },
    ]
    expect(selectUniqueUpcomingEventByTeams({ events }, ["Team A", "Team B"])).toBeNull()
  })

  it("returns one exact upcoming fixture", () => {
    const event = { id: "unique", isUpcoming: true, home: { name: "Team A" }, away: { name: "Team B" } }
    expect(selectUniqueUpcomingEventByTeams({ events: [event] }, ["Team B", "Team A"])).toBe(event)
  })
})
