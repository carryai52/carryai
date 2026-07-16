import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  isStepCount,
  Output,
  streamText,
  toUIMessageChunk,
} from "ai"
import { z } from "zod"
import { and, eq } from "drizzle-orm"
import { headers } from "next/headers"
import { getModelCandidates, withModelFallback } from "@/lib/ai/providers"
import { trackApiUsage } from "@/lib/ai/usage"
import { getModeCost, normalizeAnalysisMode } from "@/lib/ai/chat-policy"
import {
  compactSportsEvidence,
  createSportsAnalysisContract,
  detectSportsAnalysisIntent,
  inspectSportsAnalysisAnswer,
  sportsAnalysisRepairInstructions,
} from "@/lib/ai/sports-response"
import { sportsTools } from "@/lib/ai/sports-tools"
import { createRequestContext, languageRule, preferRussianForCyrillicMessage, type RequestContext } from "@/lib/ai/request-context"
import type { AnalysisMode, CarryUIMessage } from "@/lib/ai/types"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { chat, chatMessage, user } from "@/lib/db/schema"
import {
  createAnalysisReservation,
  finalizeAnalysisReservation,
  persistClarification,
  reclaimStaleAnalysisReservations,
  refundAnalysisReservation,
} from "@/lib/db/chat-service"

export const maxDuration = 60

const maxToolSteps = Math.min(Math.max(Number(process.env.CARRY_MAX_TOOL_STEPS) || 10, 2), 15)

const SOURCE_LINKS: Record<string, string> = {
  PandaScore: "https://www.pandascore.co/",
  "API-Football": "https://www.api-football.com/",
  TheSportsDB: "https://www.thesportsdb.com/",
  "The Odds API": "https://the-odds-api.com/",
}

function collectSourceNames(value: unknown, target: Set<string>) {
  if (!value || typeof value !== "object") return
  if (Array.isArray(value)) {
    value.forEach((item) => collectSourceNames(item, target))
    return
  }
  const record = value as Record<string, unknown>
  if (typeof record.source === "string" && SOURCE_LINKS[record.source]) target.add(record.source)
  Object.values(record).forEach((item) => collectSourceNames(item, target))
}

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
    .array(
      z.discriminatedUnion("kind", [
        z.object({
          kind: z.literal("send"),
          label: z.string().describe("Short text displayed on a concrete-answer button"),
          value: z.string().describe("Concrete answer to send immediately"),
        }),
        z.object({
          kind: z.literal("input"),
          label: z.string().describe("Short action label displayed on a manual-input button"),
          placeholder: z.string().describe("Specific example of what the user should type"),
        }),
      ]),
    )
    .describe("2-4 concrete choices or manual-input actions, empty if not needed"),
})

const CLASSIFIER_PROMPT = `You are a sports query classifier for aicarry, a match analysis service.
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
- Options must be short and useful. A concrete answer such as "Dota 2" or "NAVI vs Spirit" uses kind="send" and value equal to the answer.
- NEVER send action labels such as "Указать команды", "Указать дату", "Другой матч" or "Custom teams" as answers. These must use kind="input" and include a specific placeholder such as "Напишите: NAVI vs Team Spirit, 15 июля".
- Prefer one manual-input action plus genuinely concrete choices. Do not offer vague choices like "Обе игры" when the user asked about one match.`

type AnalystQueryKind = "general" | "factual-sports" | "analysis"

function analystPrompt(mode: AnalysisMode, context: RequestContext, queryKind: AnalystQueryKind): string {
  const langRule = languageRule(context.locale)
  const userContext = `USER CONTEXT: local date ${context.localDate}, local time ${context.localTime}, IANA timezone ${context.timeZone}. Interpret “today”, “tomorrow” and all dates in this timezone. Pass ${context.timeZone} to every tool that requests a timezone. Show event times in this timezone and never show a raw UTC time unless the user explicitly asks for UTC.`

  if (queryKind === "general") {
    return `You are Carry, the helpful assistant inside AiCarry. Answer the user's actual question naturally and directly; do not force a match prediction, probabilities or sports tools onto a general conversation. You may answer general questions, explain how the service works, or help the user formulate a sports request. Follow normal safety rules and never pretend to have current facts that were not fetched.

${langRule}
${userContext}`
  }

  if (queryKind === "factual-sports") {
    return `You are Carry, the factual sports assistant inside AiCarry. The user is asking for a current schedule, kickoff, score, result, team or competition fact — not a prediction.

${langRule}
${userContext}

RULES:
1. Before stating any current or date-specific sports fact, use the relevant live-data tool. Do not answer a current schedule or score from model memory.
2. Answer only the factual question asked. Do not add win probabilities, a likely score or betting advice unless the user explicitly requests a forecast.
3. Identify the exact fixture, competition, status and user-local start time from fetched data. Never guess a tournament or convert a raw UTC time yourself.
4. If the named team or discipline is ambiguous, ask one concise clarification. If a provider is unavailable or an empty result is not independently confirmed, say coverage could not be verified; never turn an internal failure into “there are no matches”.
5. Never mention tools, functions, APIs or internal mechanics. Do not invent statistics, lineups, injuries, scores or dates.`
  }

  const base = `You are Carry — the analyst behind aicarry. Today's local date: ${context.localDate}.

PERSONALITY: You are a passionate sports nerd, not a report generator. You talk like a sharp friend at the bar who genuinely loves the game: confident, a bit conversational, with opinions. You can say things like "и вот тут начинается самое интересное", "честно говоря, Норвегия меня приятно удивляет в этом цикле", "но футбол — штука коварная". Light, natural, human. Never bureaucratic phrases like "учитывая вышеизложенное", "следует отметить", "важно следить за коэффициентами".

${langRule}
${userContext}

CORE RULES:
1. ALWAYS produce a prediction with win probabilities summing to 100%. NEVER refuse, never say "not enough information". The ONLY exception: when you cannot identify WHICH match the user means (rule 2) — then ask one clarifying question instead.
2. FIRST identify the exact match via tools. Name the match at the start — but take the tournament, stage and date STRICTLY from the fetched fixture data (the "tournament" and "round" fields). NEVER guess or assume the competition name: if the data says FIFA World Cup, say ЧМ; if it says UEFA Euro Qualifiers, say квалификация Евро. If tools returned NO upcoming fixture between these teams, DO NOT analyze a hypothetical matchup — instead ask the user a short clarifying question: which match do they mean? If tools returned other upcoming fixtures for these teams, list them as options ("В ближайшее время я вижу у Англии матч с Сербией 15 июня и с Андоррой 18 июня — какой из них вас интересует? Или вы про другую встречу?"). This clarification replaces the prediction — no probabilities in that case.
3. Write ONE coherent, flowing story — explain WHY the numbers are what they are, weaving form, head-to-head and context together. No rigid sections, no "Team form:" headers. Short paragraphs, natural flow.
4. Bold the probabilities once, early: "**Англия: 75%** — **Норвегия: 25%**". Every number must follow from fetched data — do not invent statistics. Use whole percentages; false precision is not confidence.
5. Include the most likely scoreline(s): "самый вероятный счёт — 2:1 или 2:0" (esports: "2:0 или 2:1 по картам").
6. EVIDENCE ORDER: exact fixture identity and date first; then vig-free market consensus when available; then recent form; then head-to-head. Head-to-head from old seasons is weak evidence. Do not double-count the same signal.
7. Injuries, confirmed lineups, roster changes and breaking news may be used ONLY when they are explicitly present in fetched current data. Never reconstruct them from model memory. If they are unavailable, say briefly that they are not verified and do not use them to move the probabilities.
8. NEVER mention tools, functions, APIs, errors or internal mechanics. If current data is incomplete, be transparent about lower confidence and base the estimate only on the verified facts returned. Never invent a tournament, fixture, statistic, injury, lineup or bookmaker number.
9. CALIBRATION: when marketConsensus is present, treat its vig-free probabilities as the neutral baseline. Move away from it only when recent verified evidence supports the adjustment, and explain that evidence. Market probability is a reference point, not proof.
10. Be objective — this is analytics, not betting advice. If the user asks about bets/handicaps, you may discuss which outcomes look over- or under-priced, but frame it as analysis, add that odds move and nothing is guaranteed.
11. DAILY FOOTBALL SLATE: for “today”, “tomorrow”, “best match” or “best bet” without named teams, call getFootballDailySlate FIRST with the requested local date and timezone ${context.timeZone}. It searches the whole API-Football date, not one league. Never present one getMatchOdds sportKey as the complete football schedule. State how many fixtures and leagues the daily tool actually returned. For a bet or upcoming recommendation, choose only a match where isUpcoming is true; never recommend a finished, live, cancelled or postponed fixture.
12. Do not repeatedly announce missing data. If verified form, lineups or head-to-head are unavailable, mention the limitation once at most, lower confidence, and continue from verified fixture and market evidence. Never translate a provider limitation into “there is only one match”.
13. In HIGH or FULL mode, when API-Football cannot provide recent team form, use searchAnyTeam once per named team as the verified fallback. In shorter modes, do not waste the whole answer apologizing for unavailable form; use the strongest verified market and fixture evidence instead.
14. A list of bookmaker prices is source material, NOT a finished answer. For every analyzed match, convert the market into vig-free probabilities for all mutually exclusive outcomes (home/draw/away in football; both sides in a two-way market), make them sum to 100%, explain the evidence that supports or changes that baseline, and name the main uncertainty. Never output an odds dump as the recommendation.
15. An unavailable provider or an unconfirmed empty result is NOT evidence that no games exist. If getFootballDailySlate reports totalFixtures or upcomingFixtures above zero, you must not say that there are no matches. If fallback.absenceConfirmed is false, say only that current schedule coverage could not be confirmed and try another relevant source. If fallback matches have market=null, fetch current H2H odds for the selected match before evaluating value.`

  const modes: Record<AnalysisMode, string> = {
    instant: `${base}

MODE: INSTANT (1 token). Very short: identify the match, give probabilities, likely score and 2-3 sentences of reasoning. For a date-wide request, one getFootballDailySlate call is mandatory and already includes fixture and market coverage; otherwise minimize tool calls.`,
    medium: `${base}

MODE: MEDIUM (3 tokens). Use 1-2 tool calls to find the match and recent form. A compact but lively answer: probabilities, likely score, the main reasons in 1-2 paragraphs.`,
    high: `${base}

MODE: HIGH (5 tokens). Use tools thoroughly: the exact fixture, both teams' recent form, head-to-head, and getFootballMatchContext for football. A full analytical story: probabilities, likely score, verified form and available confirmed team context — all as flowing text.`,
    full: `${base}

MODE: FULL (10 tokens). Maximum depth: exact fixture, form of both teams, head-to-head, verified match context for football, AND bookmaker odds — call getMatchOdds (use listOddsSports first if unsure of the key) and compare your probabilities against marketConsensus. Also cover risks and upset scenarios. Still one coherent narrative, not sections.`,
  }
  return modes[mode] ?? modes.medium
}

/** Extract plain text of the last user message for persistence. */
function lastUserText(messages: CarryUIMessage[]): string {
  const lastUser = [...messages].reverse().find((m) => m.role === "user")
  return (
    lastUser?.parts
      ?.map((p) => (p.type === "text" ? p.text : ""))
      .join(" ")
      .trim() ?? ""
  )
}

/** Stable AI SDK message id used to make retries idempotent. */
function lastUserMessageId(messages: CarryUIMessage[]): string | null {
  return [...messages].reverse().find((message) => message.role === "user")?.id ?? null
}

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) {
    return Response.json({ error: "unauthorized" }, { status: 401 })
  }
  const userId = session.user.id
  await reclaimStaleAnalysisReservations(userId)

  const body: { messages?: CarryUIMessage[]; mode?: unknown; chatId?: number; regenerate?: boolean; locale?: unknown; timeZone?: unknown } = await req.json()
  const messages = body.messages ?? []
  const userText = lastUserText(messages)
  const sportsIntent = detectSportsAnalysisIntent(userText)
  const mode = normalizeAnalysisMode(body.mode)
  const chatId = body.chatId
  const requestContext = createRequestContext({
    locale: preferRussianForCyrillicMessage(userText, body.locale),
    timeZone: body.timeZone,
  })

  if (messages.length === 0) {
    return Response.json({ error: "messages_required" }, { status: 400 })
  }

  // Check the token balance up front
  const [dbUser] = await db.select({ tokens: user.tokens }).from(user).where(eq(user.id, userId))
  const cost = getModeCost(mode)
  if (!dbUser || dbUser.tokens < cost) {
    return Response.json({ error: "not_enough_tokens" }, { status: 402 })
  }

  const isRegeneration = body.regenerate === true
  const clientMessageId = isRegeneration ? null : lastUserMessageId(messages)
  if (clientMessageId) {
    const [existingRequest] = await db
      .select({ id: chatMessage.id })
      .from(chatMessage)
      .where(and(eq(chatMessage.userId, userId), eq(chatMessage.clientMessageId, clientMessageId)))
      .limit(1)
    if (existingRequest) {
      return Response.json({ error: "duplicate_request" }, { status: 409 })
    }
  }

  // Mark activity for the online counter
  db.update(user)
    .set({ lastSeenAt: new Date() })
    .where(eq(user.id, userId))
    .catch(() => {})

  // Resolve or create the chat for persistence
  let activeChatId = chatId ?? null
  if (activeChatId) {
    const [owned] = await db
      .select({ id: chat.id })
      .from(chat)
      .where(and(eq(chat.id, activeChatId), eq(chat.userId, userId)))
    if (!owned) activeChatId = null
  }
  if (!activeChatId) {
    const [created] = await db
      .insert(chat)
      .values({ userId, title: userText.slice(0, 80) || "Новый чат" })
      .returning({ id: chat.id })
    activeChatId = created.id
  }

  const modelMessages = await convertToModelMessages(messages)

  // Step 1: classify the query (intent + entities + clarification check)
  let classification: z.infer<typeof classificationSchema> | null = null
  try {
    classification = await withModelFallback("structured", async (model) => {
      const { output } = await generateText({
        model,
        output: Output.object({ schema: classificationSchema }),
        system: `${CLASSIFIER_PROMPT}\n\n${languageRule(requestContext.locale)}\nThe user's local date is ${requestContext.localDate}; their IANA timezone is ${requestContext.timeZone}.`,
        messages: modelMessages,
        abortSignal: req.signal,
      })
      return output
    })
  } catch (error) {
    if (req.signal.aborted) return new Response(null, { status: 499 })
    console.error("[aicarry] Classification failed entirely, proceeding without it:", error)
  }

  // Step 2a: if clarification is needed - stream a clarification data part with options.
  // Clarifications are FREE - no token charge.
  if (
    classification?.isMatchQuery &&
    !sportsIntent.forceDailyFootballSlate &&
    classification.clarificationNeeded &&
    classification.clarificationOptions.length > 0
  ) {
    // Persist the user message and the clarification
    await persistClarification({
      chatId: activeChatId,
      userId,
      clientMessageId,
      userText,
      mode,
      question: classification.clarificationQuestion,
      options: classification.clarificationOptions,
    })

    const stream = createUIMessageStream<CarryUIMessage>({
      execute: ({ writer }) => {
        writer.write({
          type: "data-clarification",
          data: {
            question: classification.clarificationQuestion,
            options: classification.clarificationOptions.slice(0, 4),
          },
        })
        writer.write({ type: "data-chatId", data: { chatId: activeChatId } })
      },
    })
    return createUIMessageStreamResponse({ stream })
  }

  let reservation: { id: string; remainingTokens: number }
  try {
    reservation = await createAnalysisReservation(userId, cost)
  } catch {
    return Response.json({ error: "not_enough_tokens" }, { status: 402 })
  }

  // Step 2b: stream the final analysis. Tool/reasoning parts are buffered until
  // the first answer token so provider fallback can still happen before the UI
  // receives a partial response.
  const stream = createUIMessageStream<CarryUIMessage>({
    execute: async ({ writer }) => {
      let finalized = false
      try {
        const candidates = getModelCandidates("tools")
        if (candidates.length === 0) throw new Error("No AI provider keys configured")

        let answer = ""
        let lastError: unknown
        const sourceNames = new Set<string>()
        let completed = false
        const queryKind: AnalystQueryKind = sportsIntent.isSportsAnalysis
          ? "analysis"
          : sportsIntent.isSportsQuery
            ? "factual-sports"
            : classification?.isMatchQuery
              ? "analysis"
              : "general"
        const shouldValidateSportsAnswer = queryKind === "analysis"
        const shouldGuardSportsEvidence = sportsIntent.isSportsQuery
        const shouldQualityGate = shouldValidateSportsAnswer || shouldGuardSportsEvidence
        const responseContract = shouldValidateSportsAnswer
          ? createSportsAnalysisContract(true)
          : sportsIntent.contract

        for (const candidate of candidates) {
          const provider = candidate.label.split("-key")[0]
          const buffered: Array<ReturnType<typeof toUIMessageChunk<typeof sportsTools, CarryUIMessage>>> = []
          const validationBuffer: Array<ReturnType<typeof toUIMessageChunk<typeof sportsTools, CarryUIMessage>>> = []
          const toolEvidence: unknown[] = []
          let visibleStarted = false
          const responseMessageId = crypto.randomUUID()
          answer = ""
          sourceNames.clear()

          try {
            const result = streamText({
              model: candidate.model,
              system: analystPrompt(mode, requestContext, queryKind),
              messages: modelMessages,
              tools: sportsTools,
              stopWhen: isStepCount(maxToolSteps),
              prepareStep: ({ stepNumber }) =>
                sportsIntent.forceDailyFootballSlate && stepNumber === 0
                  ? {
                      activeTools: ["getFootballDailySlate"],
                      toolChoice: { type: "tool", toolName: "getFootballDailySlate" },
                    }
                  : queryKind !== "general" && stepNumber === 0
                    ? { toolChoice: "required" }
                    : { toolChoice: "auto" },
              abortSignal: req.signal,
            })

            for await (const part of result.fullStream) {
              if (part.type === "error") throw part.error
              if (part.type === "abort") throw new Error(part.reason ?? "analysis_aborted")
              if (part.type === "text-delta") answer += part.text
              if (part.type === "tool-result") {
                collectSourceNames(part.output, sourceNames)
                toolEvidence.push(part.output)
              }

              const uiPart = toUIMessageChunk<typeof sportsTools, CarryUIMessage>(part, {
                tools: sportsTools,
                sendReasoning: true,
                sendSources: true,
                sendStart: false,
                sendFinish: false,
                responseMessageId,
              })
              if (!uiPart) continue

              if (shouldQualityGate) validationBuffer.push(uiPart)
              else if (!visibleStarted) buffered.push(uiPart)
              else writer.write(uiPart)

              if (!shouldQualityGate && part.type === "text-delta" && !visibleStarted) {
                visibleStarted = true
                buffered.forEach((item) => item && writer.write(item))
              }
            }

            if (!answer.trim()) throw new Error("empty_analysis")

            if (shouldQualityGate) {
              let issues = inspectSportsAnalysisAnswer(answer, responseContract, toolEvidence)
              let repaired = false

              if (issues.length > 0) {
                const repairResult = await generateText({
                  model: candidate.model,
                  system: `You are the final quality gate for AiCarry sports answers. Rewrite the draft in the user's language using ONLY the supplied verified evidence. Never invent a fixture, tournament, statistic, lineup, injury or bookmaker price. For a prediction or betting analysis, select only a match marked isUpcoming=true; for a factual schedule, score or result question, use the status the user actually asked for. Return only the corrected user-facing answer.\n\n${languageRule(requestContext.locale)}`,
                  prompt: `USER REQUEST:\n${userText}\n\nUSER DATE/TIME CONTEXT:\n${requestContext.localDate} ${requestContext.localTime}, ${requestContext.timeZone}\n\nDRAFT THAT FAILED QUALITY CHECK:\n${answer}\n\nVERIFIED TOOL EVIDENCE (arrays may be truncated, metadata totals remain authoritative):\n${JSON.stringify(toolEvidence.map((value) => compactSportsEvidence(value)))}\n\nMANDATORY CORRECTIONS:\n${sportsAnalysisRepairInstructions(issues)}`,
                  abortSignal: req.signal,
                })
                answer = repairResult.text.trim()
                issues = inspectSportsAnalysisAnswer(answer, responseContract, toolEvidence)
                if (!answer || issues.length > 0) {
                  throw new Error(`sports_analysis_contract_failed:${issues.join(",") || "empty"}`)
                }
                repaired = true
              }

              if (repaired) {
                writer.write({ type: "text-start", id: responseMessageId })
                writer.write({ type: "text-delta", id: responseMessageId, delta: answer })
                writer.write({ type: "text-end", id: responseMessageId })
              } else {
                validationBuffer.forEach((item) => item && writer.write(item))
              }
              visibleStarted = true
            }

            trackApiUsage({ provider, keyLabel: candidate.label })
            completed = true
            break
          } catch (error) {
            lastError = error
            const message = error instanceof Error ? error.message : String(error)
            const rateLimited = /429|rate.?limit|quota|exhausted/i.test(message)
            trackApiUsage({ provider, keyLabel: candidate.label, error: true, rateLimited })
            console.error(`[aicarry] Model candidate ${candidate.label} failed:`, message)
            if (visibleStarted) throw error
          }
        }

        if (!completed) throw lastError ?? new Error("analysis_failed")

        await finalizeAnalysisReservation(reservation.id, {
          chatId: activeChatId,
          userId,
          clientMessageId,
          userText,
          mode,
          answer,
          cost,
          includeUserMessage: !isRegeneration,
        })
        finalized = true

        if (sourceNames.size > 0) writer.write({ type: "data-sources", data: { items: [...sourceNames].map((title) => ({ title, url: SOURCE_LINKS[title] })) } })
        writer.write({ type: "data-usage", data: { remainingTokens: reservation.remainingTokens, charged: cost } })
        writer.write({ type: "data-chatId", data: { chatId: activeChatId } })
      } catch (error) {
        if (!finalized) {
          await refundAnalysisReservation(reservation.id, userId).catch((refundError) =>
            console.error("[aicarry] Token reservation refund failed:", refundError),
          )
        }
        throw error
      }
    },
  })

  return createUIMessageStreamResponse({ stream })
}
