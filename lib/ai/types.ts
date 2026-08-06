import type { UIMessage } from "ai"

export type AnalysisMode = "instant" | "medium" | "high" | "full"

export type ClarificationOption =
  | { kind: "send"; label: string; value: string }
  | { kind: "input"; label: string; placeholder: string }

export interface ClarificationData {
  question: string
  options: ClarificationOption[]
}

export interface UsageData {
  remainingTokens: number
  charged: number
}

export interface SourceData {
  items: Array<{ title: string; url: string }>
}

export interface ProgressData {
  label: string
}

export interface MatchSummaryData {
  eventId: string
  sport?: string
  tournament?: string
  startTime?: string
  localStart?: string
  home: {
    name: string
    probability: number
    logo?: string
  }
  away: {
    name: string
    probability: number
    logo?: string
  }
  drawProbability?: number
  confidence: "low" | "medium" | "high"
}

export interface FollowUpsData {
  heading: string
  items: Array<{
    id: string
    label: string
    prompt: string
  }>
}

export type CarryUIMessage = UIMessage<
  never,
  {
    clarification: ClarificationData
    chatId: { chatId: number }
    usage: UsageData
    sources: SourceData
    progress: ProgressData
    matchSummary: MatchSummaryData
    followUps: FollowUpsData
  }
>
