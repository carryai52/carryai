import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  isStepCount,
  Output,
} from "ai"
import { z } from "zod"
import { withModelFallback } from "@/lib/ai/providers"
import { sportsTools } from "@/lib/ai/sports-tools"
import type { AnalysisMode, CarryUIMessage } from "@/lib/ai/types"

export const maxDuration = 60

const classificationSchema = z.object({
  teams: z.array(z.string()).describe("Normalized full team names mentioned in the query"),
  sport: z
    .enum(["cs2", "dota2", "lol", "valorant", "football", "basketball", "hockey", "tennis", "mma", "other", "unknown"])
    .describe("The sport/discipline of the match"),
  isMatchQuery: z.boolean().describe("True if the user is asking about a match prediction/analysis"),
  confidence: z.number().min(0).max(1).describe("Confidence that sport and teams are identified correctly"),
  clarificationNeeded: z.boolean().describe("True if a clarifying question must be asked before analysis"),
  clarificationQuestion: z.string().describe("The clarifying question in the user's language, empty if not needed"),
  clarificationOptions: z
    .array(z.string())
    .describe("2-4 short answer options for the clarifying question, empty if not needed"),
})

const CLASSIFIER_PROMPT = `You are a sports query classifier for CarryAI, a match analysis service.
Analyze the user's message and conversation history to extract:
1. Team names - normalize slang and abbreviations: "нави"/"navi" -> "Natus Vincere", "астралис" -> "Astralis", "реал" -> "Real Madrid", "фейз" -> "FaZe Clan", etc.
2. The sport/discipline. Many organizations (NAVI, FaZe, Team Liquid, Virtus.pro) compete in multiple games (CS2, Dota 2, etc).
3. Whether clarification is needed.

Rules:
- If the discipline is ambiguous for the given teams (confidence < 0.8), set clarificationNeeded=true and propose 2-4 options like "CS2 матч NAVI vs Astralis" / "Dota 2 матч".
- If teams are clear and the discipline is obvious or was already clarified earlier in the conversation, set clarificationNeeded=false.
- If the message is a general question not about a match (greeting, question about the service), set isMatchQuery=false and clarificationNeeded=false.
- Always answer clarificationQuestion and options in the SAME LANGUAGE as the user's message.
- NAVI vs Astralis with no other context is most likely CS2, but both play multiple titles - if history gives no hint, ask.`

function analystPrompt(mode: AnalysisMode): string {
  const base = `You are CarryAI, a professional sports match analyst. The user asks who will win a match.

YOUR CORE RULES:
1. You MUST ALWAYS produce a prediction with win probabilities that sum to 100%. NEVER say "not enough information" or refuse to answer.
2. Data strategy (cascade): first use the available tools to fetch real data. If tools return errors or nothing useful, fall back to your own knowledge of the teams and clearly note the prediction is based on historical knowledge.
3. Answer in the same language as the user (Russian or English).
4. Format probabilities prominently, e.g. "**Natus Vincere: 62%** vs **Astralis: 38%**".
5. Be objective. This is analytics, not betting advice.`

  const modes: Record<AnalysisMode, string> = {
    instant: `${base}

MODE: INSTANT (1 token). Give ONLY: the win probabilities and 1-2 sentences of conclusion. No tool calls needed unless team names are unfamiliar - answer fast from knowledge.`,
    medium: `${base}

MODE: MEDIUM (3 tokens). Use 1-2 tool calls to check recent form. Output: probabilities, brief team form summary (recent results), and a short conclusion. Keep it compact.`,
    high: `${base}

MODE: HIGH (5 tokens). Use tools thoroughly: recent matches of both teams, head-to-head if available. Output sections: Probabilities, Team form, Key factors (rosters, motivation, recent news you know), Conclusion.`,
    full: `${base}

MODE: FULL (10 tokens). Maximum depth: use all relevant tools including bookmaker odds (getMatchOdds) when applicable. Output sections: Probabilities, Team form (with recent results), Head-to-head, Key factors, Bookmaker odds comparison (if found), Risks, Final conclusion.`,
  }
  return modes[mode] ?? modes.medium
}

export async function POST(req: Request) {
  const { messages, mode = "medium" }: { messages: CarryUIMessage[]; mode?: AnalysisMode } = await req.json()

  const modelMessages = await convertToModelMessages(messages)

  // Step 1: classify the query (intent + entities + clarification check)
  let classification: z.infer<typeof classificationSchema> | null = null
  try {
    classification = await withModelFallback("structured", async (model) => {
      const { output } = await generateText({
        model,
        output: Output.object({ schema: classificationSchema }),
        system: CLASSIFIER_PROMPT,
        messages: modelMessages,
      })
      return output
    })
  } catch (error) {
    console.error("[v0] Classification failed entirely, proceeding without it:", error)
  }

  // Step 2a: if clarification is needed - stream a clarification data part with options
  if (
    classification?.isMatchQuery &&
    classification.clarificationNeeded &&
    classification.clarificationOptions.length > 0
  ) {
    const stream = createUIMessageStream<CarryUIMessage>({
      execute: ({ writer }) => {
        writer.write({
          type: "data-clarification",
          data: {
            question: classification.clarificationQuestion,
            options: classification.clarificationOptions.slice(0, 4),
          },
        })
      },
    })
    return createUIMessageStreamResponse({ stream })
  }

  // Step 2b: full analysis with tools. generateText (not streamText) so that
  // any provider error (rate limit, broken tool call) throws and triggers
  // fallback to the next API key / provider instead of leaking into the stream.
  const stream = createUIMessageStream<CarryUIMessage>({
    execute: async ({ writer }) => {
      const { text } = await withModelFallback("tools", async (model) => {
        return generateText({
          model,
          system: analystPrompt(mode),
          messages: modelMessages,
          tools: sportsTools,
          stopWhen: isStepCount(8),
        })
      })

      const id = "analysis-1"
      writer.write({ type: "text-start", id })
      writer.write({ type: "text-delta", delta: text, id })
      writer.write({ type: "text-end", id })
    },
  })

  return createUIMessageStreamResponse({ stream })
}
