"use server"

import { requireAdminUser } from "@/lib/admin-auth"
import {
  SocialAgentError,
  toSafeSocialAgentError,
} from "@/lib/social/errors"
import { createSocialReplyDraft } from "@/lib/social/reply-generator"
import {
  assertSocialAgentEnabled,
  assertSocialPublishingEnabled,
  normalizeSocialDraftContent,
  parseSocialReplyRequest,
  parseThreadsPublishRequest,
  parseThreadsSearchRequest,
} from "@/lib/social/safety"
import {
  disconnectThreadsAccount,
  getThreadsConnectionStatus,
  publishThreadsDraft,
  searchThreadsKeyword,
} from "@/lib/social/threads-account"
import type { SocialDraft, ThreadsSearchResult } from "@/lib/social/types"

async function requireAdmin() {
  try {
    return await requireAdminUser()
  } catch (error) {
    const message = error instanceof Error ? error.message : "unauthorized"
    throw new SocialAgentError(message === "forbidden" ? "forbidden" : "unauthorized")
  }
}

export async function getSocialAgentState() {
  try {
    await requireAdmin()
    return getThreadsConnectionStatus()
  } catch (error) {
    throw toSafeSocialAgentError(error, "social_agent_failed")
  }
}

export async function searchThreadsKeywordPosts(input: unknown): Promise<ThreadsSearchResult[]> {
  try {
    await requireAdmin()
    assertSocialAgentEnabled()
    const request = parseThreadsSearchRequest(input)
    return await searchThreadsKeyword(request)
  } catch (error) {
    throw toSafeSocialAgentError(error, "threads_search_failed")
  }
}

export async function publishGeneratedThreadsDraft(input: unknown) {
  try {
    await requireAdmin()
    assertSocialAgentEnabled()
    assertSocialPublishingEnabled()
    const request = parseThreadsPublishRequest(input)
    const content = normalizeSocialDraftContent(request.content, "threads")
    return await publishThreadsDraft({ content, replyToId: request.replyToId })
  } catch (error) {
    throw toSafeSocialAgentError(error, "social_agent_failed")
  }
}

export async function disconnectThreads() {
  try {
    await requireAdmin()
    await disconnectThreadsAccount()
    return getThreadsConnectionStatus()
  } catch (error) {
    throw toSafeSocialAgentError(error, "social_agent_failed")
  }
}

/** Produces an editable draft only. It never publishes without a separate admin action. */
export async function generateSocialReplyDraft(input: unknown): Promise<SocialDraft> {
  try {
    await requireAdmin()
    assertSocialAgentEnabled()
    const request = parseSocialReplyRequest(input)
    return await createSocialReplyDraft(request)
  } catch (error) {
    throw toSafeSocialAgentError(error, "social_reply_generation_failed")
  }
}
