import "server-only"

import { and, eq } from "drizzle-orm"
import { randomUUID } from "crypto"
import { db } from "@/lib/db"
import { socialAccount } from "@/lib/db/schema"
import { decryptSocialToken, encryptSocialToken } from "./crypto"
import { SocialAgentError } from "./errors"
import {
  exchangeLongLivedThreadsToken,
  exchangeThreadsCode,
  fetchThreadsProfile,
  getThreadsOAuthConfigStatus,
  publishThreadsText,
  refreshLongLivedThreadsToken,
  searchThreadsPosts,
} from "./threads-client"
import type { ThreadsConnectionStatus, ThreadsPublishResult, ThreadsSearchResult } from "./types"

const THREADS_PLATFORM = "threads"
const REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000

function expiresAtFromNow(seconds: number) {
  return new Date(Date.now() + seconds * 1000)
}

async function activeThreadsAccount() {
  const [account] = await db
    .select()
    .from(socialAccount)
    .where(eq(socialAccount.platform, THREADS_PLATFORM))
  return account ?? null
}

export async function getThreadsConnectionStatus(): Promise<ThreadsConnectionStatus> {
  const config = getThreadsOAuthConfigStatus()
  const account = await activeThreadsAccount()
  return {
    connected: account?.status === "active",
    username: account?.username ?? null,
    providerUserId: account?.providerUserId ?? null,
    accessTokenExpiresAt: account?.accessTokenExpiresAt?.toISOString() ?? null,
    configured: config.configured,
    publishEnabled: process.env.SOCIAL_PUBLISH_ENABLED === "true",
    redirectUri: config.redirectUri,
    deauthorizeCallbackUrl: config.deauthorizeCallbackUrl,
    dataDeletionCallbackUrl: config.dataDeletionCallbackUrl,
  }
}

export async function connectThreadsAccount(input: { code: string; connectedByUserId: string }) {
  const shortToken = await exchangeThreadsCode(input.code)
  const longToken = await exchangeLongLivedThreadsToken(shortToken.access_token)
  const profile = await fetchThreadsProfile(longToken.access_token)
  const now = new Date()

  await db
    .insert(socialAccount)
    .values({
      id: randomUUID(),
      platform: THREADS_PLATFORM,
      providerUserId: profile.id || shortToken.user_id,
      username: profile.username ?? null,
      accessTokenCiphertext: encryptSocialToken(longToken.access_token),
      scope: null,
      status: "active",
      connectedByUserId: input.connectedByUserId,
      accessTokenExpiresAt: expiresAtFromNow(longToken.expires_in),
      refreshedAt: now,
      lastError: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: socialAccount.platform,
      set: {
        providerUserId: profile.id || shortToken.user_id,
        username: profile.username ?? null,
        accessTokenCiphertext: encryptSocialToken(longToken.access_token),
        status: "active",
        connectedByUserId: input.connectedByUserId,
        accessTokenExpiresAt: expiresAtFromNow(longToken.expires_in),
        refreshedAt: now,
        lastError: null,
        updatedAt: now,
      },
    })
}

export async function disconnectThreadsAccount() {
  await db
    .update(socialAccount)
    .set({ status: "disconnected", updatedAt: new Date() })
    .where(eq(socialAccount.platform, THREADS_PLATFORM))
}

export async function disconnectThreadsAccountByProviderUserId(providerUserId: string) {
  await db
    .update(socialAccount)
    .set({ status: "disconnected", updatedAt: new Date() })
    .where(and(eq(socialAccount.platform, THREADS_PLATFORM), eq(socialAccount.providerUserId, providerUserId)))
}

async function validThreadsAccessToken() {
  const account = await activeThreadsAccount()
  if (!account || account.status !== "active") throw new SocialAgentError("threads_auth_required")

  const accessToken = decryptSocialToken(account.accessTokenCiphertext)
  const shouldRefresh = account.accessTokenExpiresAt.getTime() - Date.now() < REFRESH_WINDOW_MS
  if (!shouldRefresh) return accessToken

  try {
    const refreshed = await refreshLongLivedThreadsToken(accessToken)
    const encrypted = encryptSocialToken(refreshed.access_token)
    await db
      .update(socialAccount)
      .set({
        accessTokenCiphertext: encrypted,
        accessTokenExpiresAt: expiresAtFromNow(refreshed.expires_in),
        refreshedAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(socialAccount.platform, THREADS_PLATFORM))
    return refreshed.access_token
  } catch (error) {
    await db
      .update(socialAccount)
      .set({ lastError: error instanceof Error ? error.message : "threads_refresh_failed", updatedAt: new Date() })
      .where(eq(socialAccount.platform, THREADS_PLATFORM))
    throw error
  }
}

export async function searchThreadsKeyword(input: {
  query: string
  searchType: "TOP" | "RECENT"
  limit: number
}): Promise<ThreadsSearchResult[]> {
  const accessToken = await validThreadsAccessToken()
  return searchThreadsPosts({ accessToken, query: input.query, searchType: input.searchType, limit: input.limit })
}

export async function publishThreadsDraft(input: { content: string; replyToId?: string | null }): Promise<ThreadsPublishResult> {
  const accessToken = await validThreadsAccessToken()
  const result = await publishThreadsText({ accessToken, text: input.content, replyToId: input.replyToId })
  await db
    .update(socialAccount)
    .set({ lastPublishedPostId: result.postId, lastError: null, updatedAt: new Date() })
    .where(eq(socialAccount.platform, THREADS_PLATFORM))
  return { platform: THREADS_PLATFORM, postId: result.postId, permalink: result.permalink }
}
