import "server-only"

import { z } from "zod"
import { SOCIAL_CHARACTER_LIMITS } from "./content-generator"
import { SocialAgentError } from "./errors"
import type { SocialDraft, SocialPlatform } from "./types"

export const REQUIRED_SOCIAL_DISCLAIMER =
  "Прогноз основан на данных и не гарантирует результат."

const MAX_EXTERNAL_COMMENT_LENGTH = 1_000
const MAX_AI_REPLY_LENGTH = SOCIAL_CHARACTER_LIMITS.threads
const MAX_SEARCH_QUERY_LENGTH = 120
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu
const LINK_PATTERN =
  /(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)+(?:app|com|gg|io|kz|net|online|org|ru)\b)/iu
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/iu
const PHONE_PATTERN = /(?:\+?\d[\d\s().-]{5,}\d)/gu
const THREADS_POST_ID_PATTERN = /^\d{5,40}$/u
const GUARANTEE_PATTERNS = [
  /\b(?:guaranteed|sure[- ]?win|cannot lose|can't lose|risk[- ]?free)\b/iu,
  /(?:гарантированн(?:ая|ый|ое|о)?|без\s+риска)/iu,
  /(?:точно|однозначно)\s+(?:выиграет|победит|зайд[её]т)/iu,
]
const ABUSE_ROOTS = [
  "fuck",
  "idiot",
  "moron",
  "shit",
  "бляд",
  "дебил",
  "ебан",
  "идиот",
  "мудак",
  "нахуй",
]

const predictionContextSchema = z
  .object({
    sport: z.string().trim().max(80).optional().default(""),
    league: z.string().trim().max(120).optional().default(""),
    homeTeam: z.string().trim().max(120).optional().default(""),
    awayTeam: z.string().trim().max(120).optional().default(""),
    startsAt: z.string().trim().max(80).optional().default(""),
    prediction: z.string().trim().max(180).optional().default(""),
    probability: z.number().min(0).max(1).optional(),
    reasons: z.array(z.string().trim().min(1).max(180)).max(6).optional().default([]),
  })
  .strict()

const draftInputSchema = z
  .array(
    z
      .object({
        platform: z.literal("threads"),
        content: z.string().trim().min(1).max(SOCIAL_CHARACTER_LIMITS.threads),
      })
      .strict(),
  )
  .length(1)

const replyRequestSchema = z
  .object({
    platform: z.literal("threads"),
    externalComment: z.string().trim().min(1).max(MAX_EXTERNAL_COMMENT_LENGTH),
    prediction: predictionContextSchema.optional(),
  })
  .strict()

const threadsPublishRequestSchema = z
  .object({
    content: z.string().trim().min(1).max(SOCIAL_CHARACTER_LIMITS.threads),
    replyToId: z.string().trim().optional().nullable(),
  })
  .strict()

const threadsSearchRequestSchema = z
  .object({
    query: z.string().trim().min(2).max(MAX_SEARCH_QUERY_LENGTH),
    searchType: z.enum(["TOP", "RECENT"]).default("RECENT"),
    limit: z.number().int().min(1).max(20).default(10),
  })
  .strict()

const threadsReplyDiscoveryRequestSchema = z
  .object({
    query: z.string().trim().max(MAX_SEARCH_QUERY_LENGTH).optional().default(""),
    prediction: predictionContextSchema.optional(),
    limit: z.number().int().min(1).max(5).default(3),
  })
  .strict()

export type SocialPredictionContext = z.infer<typeof predictionContextSchema>
export type SocialReplyRequest = z.infer<typeof replyRequestSchema>
export type ThreadsPublishRequest = z.infer<typeof threadsPublishRequestSchema>
export type ThreadsSearchRequest = z.infer<typeof threadsSearchRequestSchema>
export type ThreadsReplyDiscoveryRequest = z.infer<typeof threadsReplyDiscoveryRequestSchema>

export function assertSocialAgentEnabled() {
  if (process.env.SOCIAL_AGENT_ENABLED !== "true") {
    throw new SocialAgentError("social_agent_disabled")
  }
}
export function assertSocialPublishingEnabled() {
  if (process.env.SOCIAL_PUBLISH_ENABLED !== "true") {
    throw new SocialAgentError("social_publishing_disabled")
  }
}

function normalizeText(input: string) {
  return input
    .normalize("NFKC")
    .replace(/\r\n?/gu, "\n")
    .replace(CONTROL_CHARACTERS, "")
    .trim()
}

function containsPhoneNumber(input: string) {
  for (const candidate of input.matchAll(PHONE_PATTERN)) {
    if (candidate[0].replace(/\D/gu, "").length >= 7) return true
  }
  return false
}

function containsAbuse(input: string) {
  const tokens = input.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u)
  return tokens.some((token) => ABUSE_ROOTS.some((root) => token === root || token.startsWith(root)))
}

function hasUnsafeContent(input: string, includeGuarantees: boolean) {
  if (LINK_PATTERN.test(input) || EMAIL_PATTERN.test(input) || containsPhoneNumber(input) || containsAbuse(input)) {
    return true
  }
  return includeGuarantees && GUARANTEE_PATTERNS.some((pattern) => pattern.test(input))
}

function stripRequiredDisclaimer(input: string) {
  let body = input.trim()
  while (body.endsWith(REQUIRED_SOCIAL_DISCLAIMER)) {
    body = body.slice(0, -REQUIRED_SOCIAL_DISCLAIMER.length).trimEnd()
  }
  return body
}

function truncateWithoutSplittingUnicode(input: string, maxLength: number) {
  if (input.length <= maxLength) return input
  let result = ""
  for (const character of input) {
    if ((result + character).length > maxLength - 1) break
    result += character
  }
  return result.trimEnd() + "…"
}

function normalizePredictionContext(input: SocialPredictionContext | undefined) {
  if (!input) return undefined
  const context = {
    sport: normalizeText(input.sport ?? ""),
    league: normalizeText(input.league ?? ""),
    homeTeam: normalizeText(input.homeTeam ?? ""),
    awayTeam: normalizeText(input.awayTeam ?? ""),
    startsAt: normalizeText(input.startsAt ?? ""),
    prediction: normalizeText(input.prediction ?? ""),
    probability: input.probability,
    reasons: (input.reasons ?? []).map(normalizeText).filter(Boolean).slice(0, 6),
  }
  const hasContext = [context.sport, context.league, context.homeTeam, context.awayTeam, context.prediction, ...context.reasons].some(Boolean)
  return hasContext ? context : undefined
}

export function normalizeSocialDraftContent(input: string, platform: SocialPlatform) {
  const body = stripRequiredDisclaimer(normalizeText(input))
  if (!body || hasUnsafeContent(body, true)) throw new SocialAgentError("social_invalid_input")

  const suffix = "\n\n" + REQUIRED_SOCIAL_DISCLAIMER
  return truncateWithoutSplittingUnicode(body, SOCIAL_CHARACTER_LIMITS[platform] - suffix.length) + suffix
}

export function normalizeSocialDrafts(input: unknown): SocialDraft[] {
  const parsed = draftInputSchema.safeParse(input)
  if (!parsed.success) {
    throw new SocialAgentError("social_invalid_input")
  }

  return parsed.data.map((draft) => ({
    platform: draft.platform,
    content: normalizeSocialDraftContent(draft.content, draft.platform),
  }))
}

export function parseSocialReplyRequest(input: unknown): SocialReplyRequest {
  const parsed = replyRequestSchema.safeParse(input)
  if (!parsed.success) throw new SocialAgentError("social_invalid_input")

  const externalComment = normalizeText(parsed.data.externalComment)
  if (
    !externalComment ||
    externalComment.length > MAX_EXTERNAL_COMMENT_LENGTH ||
    hasUnsafeContent(externalComment, false)
  ) {
    throw new SocialAgentError("social_external_comment_rejected")
  }

  return { platform: parsed.data.platform, externalComment, prediction: normalizePredictionContext(parsed.data.prediction) }
}

export function parseThreadsPublishRequest(input: unknown): ThreadsPublishRequest {
  const parsed = threadsPublishRequestSchema.safeParse(input)
  if (!parsed.success) throw new SocialAgentError("social_invalid_input")

  const content = normalizeText(parsed.data.content)
  const replyToId = normalizeText(parsed.data.replyToId ?? "")
  if (!content || hasUnsafeContent(stripRequiredDisclaimer(content), true)) throw new SocialAgentError("social_invalid_input")
  if (replyToId && !THREADS_POST_ID_PATTERN.test(replyToId)) throw new SocialAgentError("social_invalid_input")
  return { content, replyToId: replyToId || null }
}

export function parseThreadsSearchRequest(input: unknown): ThreadsSearchRequest {
  const parsed = threadsSearchRequestSchema.safeParse(input)
  if (!parsed.success) throw new SocialAgentError("social_invalid_input")

  const query = normalizeText(parsed.data.query).replace(/\s+/gu, " ")
  if (!query || query.length < 2 || query.length > MAX_SEARCH_QUERY_LENGTH) {
    throw new SocialAgentError("social_invalid_input")
  }
  return { query, searchType: parsed.data.searchType, limit: parsed.data.limit }
}

export function parseThreadsReplyDiscoveryRequest(input: unknown): ThreadsReplyDiscoveryRequest {
  const parsed = threadsReplyDiscoveryRequestSchema.safeParse(input)
  if (!parsed.success) throw new SocialAgentError("social_invalid_input")

  const query = normalizeText(parsed.data.query).replace(/\s+/gu, " ")
  const prediction = normalizePredictionContext(parsed.data.prediction)
  if (!query && !prediction) throw new SocialAgentError("social_invalid_input")

  return { query, prediction, limit: parsed.data.limit }
}

export function normalizeGeneratedReplyDraft(platform: SocialPlatform, reply: string): SocialDraft {
  const normalizedReply = normalizeText(reply)
  if (
    !normalizedReply ||
    normalizedReply.length > MAX_AI_REPLY_LENGTH ||
    hasUnsafeContent(normalizedReply, true)
  ) {
    throw new SocialAgentError("social_reply_rejected")
  }

  return {
    platform,
    content: normalizeSocialDraftContent(normalizedReply, platform),
  }
}
