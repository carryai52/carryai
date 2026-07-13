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

export type CarryUIMessage = UIMessage<
  never,
  {
    clarification: ClarificationData
    chatId: { chatId: number }
    usage: UsageData
    sources: SourceData
  }
>
