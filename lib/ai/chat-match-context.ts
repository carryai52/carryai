import type { MatchSummaryData } from "./types"

function normalizeParticipantSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

export function isFollowUpForMatch(text: string, summary: MatchSummaryData | null): boolean {
  if (!summary) return false
  const normalized = normalizeParticipantSearchText(text)
  const home = normalizeParticipantSearchText(summary.home.name)
  const away = normalizeParticipantSearchText(summary.away.name)
  return Boolean(home && away && normalized.includes(home) && normalized.includes(away))
}

export function matchResolutionContext(input: {
  classifiedTeams?: readonly string[]
  isFollowUpRequest: boolean
  previousMatchSummary: MatchSummaryData | null
}): {
  resolverTeams: string[]
  shouldResolvePreviousEvent: boolean
} {
  const canInheritPreviousMatch = input.isFollowUpRequest && Boolean(input.previousMatchSummary)
  const inheritedTeams = canInheritPreviousMatch && input.previousMatchSummary
    ? [input.previousMatchSummary.home.name, input.previousMatchSummary.away.name]
    : []
  return {
    resolverTeams: input.classifiedTeams && input.classifiedTeams.length >= 2
      ? [...input.classifiedTeams]
      : inheritedTeams,
    shouldResolvePreviousEvent: Boolean(canInheritPreviousMatch && input.previousMatchSummary?.sportKey),
  }
}
