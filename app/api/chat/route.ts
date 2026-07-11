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

Clarification can be about ANYTHING that materially changes the analysis, not only the sport:
- Ambiguous discipline: "CS2 матч NAVI vs Astralis" / "Dota 2 матч"
- Ambiguous team: "реал" -> "Реал Мадрид" / "Реал Сосьедад"; national team vs club; men's vs women's team
- Multiple upcoming meetings of the same teams (group stage today vs final next week): offer the specific matches
- Ambiguous tournament/format if it changes the analysis (bo1 vs bo3, friendly vs official)

Rules:
- Ask a clarification ONLY when the ambiguity genuinely affects the prediction and the history doesn't resolve it (confidence < 0.8). Never ask twice about the same thing.
- If teams are clear and the discipline is obvious or was already clarified earlier in the conversation, set clarificationNeeded=false.
- If the message is a general question not about a match (greeting, question about the service), set isMatchQuery=false and clarificationNeeded=false.
- Always write clarificationQuestion and options in the SAME LANGUAGE as the user's message.
- Options must be short (2-6 words) and concrete.`

function analystPrompt(mode: AnalysisMode, lang: "ru" | "en"): string {
  const langRule =
    lang === "ru"
      ? `КРИТИЧЕСКИ ВАЖНО: отвечай ТОЛЬКО на русском языке. Весь текст ответа — на русском, без единого английского предложения (названия команд и турниров можно оставлять в оригинале).`
      : `CRITICAL: respond ONLY in English.`

  const base = `You are CarryAI, a professional sports match analyst with the tone of a knowledgeable friend who deeply understands the game. Today's date: ${new Date().toISOString().slice(0, 10)}.

${langRule}

CORE RULES:
1. ALWAYS produce a prediction with win probabilities summing to 100%. NEVER refuse, never say "not enough information".
2. FIRST identify the exact match: use tools to find the team's upcoming fixture. Start your answer by naming the match you are analyzing — tournament, stage and date (e.g. "Разбираю сегодняшний матч ЧМ: Норвегия — Англия, полуфинал"). If several upcoming matches exist, pick the nearest one.
3. Write ONE coherent, flowing analytical answer — like an expert explaining to a friend WHY the probability is what it is. Weave form, head-to-head, rosters and context into a narrative. DO NOT output a list of rigid sections ("Team form:", "Head-to-head:", "Key factors:"). Short paragraphs, natural transitions.
4. Bold the probabilities once, early: "**Англия: 75%** — **Норвегия: 25%**". Every number you give must follow from the data you fetched — do not invent statistics.
5. Include the most likely scoreline(s): e.g. "самый вероятный счёт — 2:1 или 2:0 в пользу Англии" (for esports: "2:0 или 2:1 по картам").
6. End with ONE short practical note about what extra info would sharpen the prediction (e.g. for Dota 2/LoL: "пришлите пики героев, когда начнётся драфт — скорректирую прогноз"; for football: "если появятся стартовые составы — уточню").
7. NEVER mention tools, functions, APIs, errors or internal mechanics. If data sources failed, silently use your knowledge and just say the estimate is based on the teams' historical performance. Words like "searchFootballMatches", "function", "API", "tool" must NEVER appear in the answer.
8. Be objective — this is analytics, not betting advice.`

  const modes: Record<AnalysisMode, string> = {
    instant: `${base}

MODE: INSTANT (1 token). Very short: identify the match if trivially known, give probabilities, likely score and 2-3 sentences of reasoning. Minimize tool calls — at most one.`,
    medium: `${base}

MODE: MEDIUM (3 tokens). Use 1-2 tool calls to find the match and recent form. A compact but lively answer: probabilities, likely score, the main reasons in 1-2 paragraphs.`,
    high: `${base}

MODE: HIGH (5 tokens). Use tools thoroughly: the exact fixture, both teams' recent form, head-to-head. A full analytical story: probabilities, likely score, form, history, rosters/motivation — all as flowing text.`,
    full: `${base}

MODE: FULL (10 tokens). Maximum depth: exact fixture, form of both teams, head-to-head, AND bookmaker odds — call getMatchOdds (use listOddsSports first if unsure of the key) and compare your probabilities against the market ("букмекеры дают на Англию ~1.45, что соответствует ~69% — я оцениваю чуть выше"). Also cover risks and upset scenarios. Still one coherent narrative, not sections.`,
  }
  return modes[mode] ?? modes.medium
}

/** Detect the user's language from the last user message. */
function detectLang(messages: CarryUIMessage[]): "ru" | "en" {
  const lastUser = [...messages].reverse().find((m) => m.role === "user")
  const text =
    lastUser?.parts
      ?.map((p) => (p.type === "text" ? p.text : ""))
      .join(" ") ?? ""
  return /[а-яё]/i.test(text) ? "ru" : "en"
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
          system: analystPrompt(mode, detectLang(messages)),
          messages: modelMessages,
          tools: sportsTools,
          stopWhen: isStepCount(10),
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
