import "server-only"

import { z } from "zod"
import { SOCIAL_CHARACTER_LIMITS } from "./content-generator"
import { SocialAgentError } from "./errors"
import type { SocialDraft, SocialPlatform } from "./types"

export const REQUIRED_SOCIAL_DISCLAIMER =
  "\u041f\u0440\u043e\u0433\u043d\u043e\u0437 \u043e\u0441\u043d\u043e\u0432\u0430\u043d \u043d\u0430 \u0434\u0430\u043d\u043d\u044b\u0445 \u0438 \u043d\u0435 \u0433\u0430\u0440\u0430\u043d\u0442\u0438\u0440\u0443\u0435\u0442 \u0440\u0435\u0437\u0443\u043b\u044c\u0442\u0430\u0442."

const MAX_EXTERNAL_COMMENT_LENGTH = 1_000
const MAX_AI_REPLY_LENGTH = SOCIAL_CHARACTER_LIMITS.threads
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu
const LINK_PATTERN =
  /(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)+(?:app|com|gg|io|kz|net|online|org|ru)\b)/iu
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/iu
const PHONE_PATTERN = /(?:\+?\d[\d\s().-]{5,}\d)/gu
const GUARANTEE_PATTERNS = [
  /\b(?:guaranteed|sure[- ]?win|cannot lose|can't lose|risk[- ]?free)\b/iu,
  /(?:\u0433\u0430\u0440\u0430\u043d\u0442\u0438\u0440\u043e\u0432\u0430\u043d\u043d(?:\u0430\u044f|\u044b\u0439|\u043e\u0435|\u043e)?|\u0431\u0435\u0437\s+\u0440\u0438\u0441\u043a\u0430)/iu,
  /(?:\u0442\u043e\u0447\u043d\u043e|\u043e\u0434\u043d\u043e\u0437\u043d\u0430\u0447\u043d\u043e)\s+(?:\u0432\u044b\u0438\u0433\u0440\u0430\u0435\u0442|\u043f\u043e\u0431\u0435\u0434\u0438\u0442|\u0437\u0430\u0439\u0434\u0435\u0442)/iu,
]
const ABUSE_ROOTS = [
  "fuck",
  "idiot",
  "moron",
  "shit",
  "\u0431\u043b\u044f\u0434",
  "\u0434\u0435\u0431\u0438\u043b",
  "\u0435\u0431\u0430\u043d",
  "\u0438\u0434\u0438\u043e\u0442",
  "\u043c\u0443\u0434\u0430\u043a",
  "\u043d\u0430\u0445\u0443\u0439",
]

const draftInputSchema = z
  .array(
    z.discriminatedUnion("platform", [
      z
        .object({
          platform: z.literal("x"),
          content: z.string().trim().min(1).max(SOCIAL_CHARACTER_LIMITS.x),
        })
        .strict(),
      z
        .object({
          platform: z.literal("threads"),
          content: z.string().trim().min(1).max(SOCIAL_CHARACTER_LIMITS.threads),
        })
        .strict(),
    ]),
  )
  .length(2)

const replyRequestSchema = z
  .object({
    platform: z.enum(["x", "threads"]),
    externalComment: z.string().trim().min(1).max(MAX_EXTERNAL_COMMENT_LENGTH),
  })
  .strict()

export type SocialReplyRequest = z.infer<typeof replyRequestSchema>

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
  return result.trimEnd() + "\u2026"
}

export function normalizeSocialDraftContent(input: string, platform: SocialPlatform) {
  const body = stripRequiredDisclaimer(normalizeText(input))
  if (!body || hasUnsafeContent(body, true)) throw new SocialAgentError("social_invalid_input")

  const suffix = "\n\n" + REQUIRED_SOCIAL_DISCLAIMER
  return truncateWithoutSplittingUnicode(body, SOCIAL_CHARACTER_LIMITS[platform] - suffix.length) + suffix
}

export function normalizeSocialDrafts(input: unknown): SocialDraft[] {
  const parsed = draftInputSchema.safeParse(input)
  if (!parsed.success || new Set(parsed.data.map((draft) => draft.platform)).size !== 2) {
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

  return { platform: parsed.data.platform, externalComment }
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
