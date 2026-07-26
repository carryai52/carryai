"use server"

import { requireAdminUser } from "@/lib/admin-auth"
import {
  SocialAgentError,
  toSafeSocialAgentError,
} from "@/lib/social/errors"
import { generateThreadsDiscoveryQueries } from "@/lib/social/content-generator"
import { createSocialReplyDraft } from "@/lib/social/reply-generator"
import {
  assertSocialAgentEnabled,
  assertSocialPublishingEnabled,
  normalizeSocialDraftContent,
  parseSocialReplyRequest,
  parseThreadsPublishRequest,
  parseThreadsReplyDiscoveryRequest,
  parseThreadsSearchRequest,
} from "@/lib/social/safety"
import {
  disconnectThreadsAccount,
  getThreadsConnectionStatus,
  publishThreadsDraft,
  searchThreadsKeyword,
} from "@/lib/social/threads-account"
import type { SocialDraft, ThreadsReplyDraftCandidate, ThreadsSearchResult } from "@/lib/social/types"

async function requireAdmin() {
  try {
    return await requireAdminUser()
  } catch (error) {
    const message = error instanceof Error ? error.message : "unauthorized"
    throw new SocialAgentError(message === "forbidden" ? "forbidden" : "unauthorized")
  }
}

function resultContext(result: ThreadsSearchResult) {
  return [
    result.username ? `@${result.username}` : "Threads post",
    result.timestamp ? `Time: ${result.timestamp}` : "",
    result.text ?? "",
  ].filter(Boolean).join("\n\n")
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

export async function findThreadsReplyDraftCandidates(input: unknown): Promise<ThreadsReplyDraftCandidate[]> {
  try {
    await requireAdmin()
    assertSocialAgentEnabled()
    const request = parseThreadsReplyDiscoveryRequest(input)
    const queries = generateThreadsDiscoveryQueries(request.prediction ?? {}, request.query, 8)
    const seenIds = new Set<string>()
    const found: Array<{ post: ThreadsSearchResult; searchQuery: string }> = []
    let lastSearchError: unknown = null

    for (const query of queries) {
      for (const searchType of ["RECENT", "TOP"] as const) {
        try {
          const results = await searchThreadsKeyword({ query, searchType, limit: 10 })
          for (const post of results) {
            if (seenIds.has(post.id)) continue
            seenIds.add(post.id)
            found.push({ post, searchQuery: query })
            if (found.length >= request.limit) break
          }
        } catch (error) {
          lastSearchError = error
        }
        if (found.length >= request.limit) break
      }
      if (found.length >= request.limit) break
    }

    if (found.length === 0) {
      if (lastSearchError) throw lastSearchError
      return []
    }

    const candidates: ThreadsReplyDraftCandidate[] = []
    for (const item of found.slice(0, request.limit)) {
      const draft = await createSocialReplyDraft({
        platform: "threads",
        externalComment: resultContext(item.post),
        prediction: request.prediction,
      })
      candidates.push({ ...item, draft })
    }
    return candidates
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
