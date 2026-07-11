import type { UIMessage } from "ai"

export type AnalysisMode = "instant" | "medium" | "high" | "full"

export interface ClarificationData {
  question: string
  options: string[]
}

export type CarryUIMessage = UIMessage<
  never,
  {
    clarification: ClarificationData
    chatId: { chatId: number }
  }
>
