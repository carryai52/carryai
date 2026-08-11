import { describe, expect, it } from "vitest"
import { isFollowUpForMatch, matchResolutionContext } from "./chat-match-context"
import type { MatchSummaryData } from "./types"

const previousNflMatch: MatchSummaryData = {
  eventId: "patriots-colts",
  sport: "American Football",
  sportKey: "americanfootball_nfl_preseason",
  home: { name: "New England Patriots", probability: 75 },
  away: { name: "Indianapolis Colts", probability: 25 },
}

describe("chat match context", () => {
  it("does not reuse the previous NFL fixture for a new BIG versus AURORA question", () => {
    const text = "кто выиграет BIG или AURORA"
    const isFollowUpRequest = isFollowUpForMatch(text, previousNflMatch)

    expect(isFollowUpRequest).toBe(false)
    expect(matchResolutionContext({
      classifiedTeams: ["BIG", "AURORA"],
      isFollowUpRequest,
      previousMatchSummary: previousNflMatch,
    })).toEqual({
      resolverTeams: ["BIG", "AURORA"],
      shouldResolvePreviousEvent: false,
    })
    expect(matchResolutionContext({
      classifiedTeams: [],
      isFollowUpRequest,
      previousMatchSummary: previousNflMatch,
    }).resolverTeams).toEqual([])
  })

  it("still reuses the fixture for an explicit follow-up naming both participants", () => {
    const text = "Дай прогноз по очкам для New England Patriots — Indianapolis Colts"
    const isFollowUpRequest = isFollowUpForMatch(text, previousNflMatch)

    expect(isFollowUpRequest).toBe(true)
    expect(matchResolutionContext({
      classifiedTeams: [],
      isFollowUpRequest,
      previousMatchSummary: previousNflMatch,
    })).toEqual({
      resolverTeams: ["New England Patriots", "Indianapolis Colts"],
      shouldResolvePreviousEvent: true,
    })
  })
})
