import "server-only"

import { z } from "zod"
import { SocialAgentError, type SocialAgentErrorCode } from "./errors"
import type { ThreadsSearchResult } from "./types"

const DEFAULT_THREADS_API_BASE_URL = "https://graph.threads.net"
const DEFAULT_THREADS_AUTHORIZE_URL = "https://threads.net/oauth/authorize"
const DEFAULT_PUBLIC_BASE_URL = "https://aicarry.online"
const THREADS_TIMEOUT_MS = 15_000
const THREADS_SCOPES = [
  "threads_basic",
  "threads_content_publish",
  "threads_read_replies",
  "threads_manage_replies",
  "threads_keyword_search",
]
const THREADS_SEARCH_FIELDS = "id,permalink,username,text,timestamp,shortcode,has_replies,is_quote_post"

const shortTokenSchema = z.object({ access_token: z.string().min(1), user_id: z.string().min(1) }).passthrough()
const longTokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().int().positive() }).passthrough()
const profileSchema = z.object({ id: z.string().min(1), username: z.string().optional().nullable() }).passthrough()
const containerSchema = z.object({ id: z.string().min(1) }).passthrough()
const publishedPostSchema = z.object({ id: z.string().min(1) }).passthrough()
const publishedPostDetailsSchema = z.object({ id: z.string().min(1), permalink: z.string().url().optional().nullable() }).passthrough()
const threadsSearchResultSchema = z
  .object({
    id: z.string().min(1),
    permalink: z.string().url().optional().nullable(),
    username: z.string().optional().nullable(),
    text: z.string().optional().nullable(),
    timestamp: z.string().optional().nullable(),
    shortcode: z.string().optional().nullable(),
  })
  .passthrough()
const threadsSearchSchema = z.object({ data: z.array(threadsSearchResultSchema).optional().default([]) }).passthrough()

function publicBaseUrl() {
  const value = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.APP_URL?.trim() || DEFAULT_PUBLIC_BASE_URL
  try {
    const url = new URL(value)
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
      return DEFAULT_PUBLIC_BASE_URL
    }
    return url.toString().replace(/\/+$/u, "")
  } catch {
    return DEFAULT_PUBLIC_BASE_URL
  }
}

function requiredEnvironmentValue(name: string) {
  const value = process.env[name]?.trim()
  if (!value) throw new SocialAgentError("threads_not_configured")
  return value
}

function configuredUrl(name: string, fallback: string) {
  const value = process.env[name]?.trim() || fallback
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new SocialAgentError("threads_invalid_configuration")
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new SocialAgentError("threads_invalid_configuration")
  }
  return url.toString().replace(/\/+$/u, "")
}

function threadsApiBaseUrl() {
  const url = configuredUrl("THREADS_API_BASE_URL", DEFAULT_THREADS_API_BASE_URL)
  const host = new URL(url).hostname
  if (host !== "graph.threads.net") throw new SocialAgentError("threads_invalid_configuration")
  return url
}

function threadsGraphRootUrl() {
  const url = new URL(threadsApiBaseUrl())
  return `${url.protocol}//${url.host}`
}

function threadsAuthorizeUrl() {
  const url = configuredUrl("THREADS_AUTHORIZE_URL", DEFAULT_THREADS_AUTHORIZE_URL)
  const host = new URL(url).hostname
  if (host !== "threads.net" && host !== "www.threads.net") throw new SocialAgentError("threads_invalid_configuration")
  return url
}

export function getThreadsRedirectUri() {
  return process.env.THREADS_REDIRECT_URI?.trim() || `${publicBaseUrl()}/api/social/threads/oauth/callback`
}

export function getThreadsDeauthorizeCallbackUrl() {
  return `${publicBaseUrl()}/api/social/threads/deauthorize`
}

export function getThreadsDataDeletionCallbackUrl() {
  return `${publicBaseUrl()}/api/social/threads/data-deletion`
}

export function getThreadsOAuthConfigStatus() {
  try {
    requiredEnvironmentValue("THREADS_APP_ID")
    requiredEnvironmentValue("THREADS_APP_SECRET")
    new URL(getThreadsRedirectUri())
    new URL(getThreadsDeauthorizeCallbackUrl())
    new URL(getThreadsDataDeletionCallbackUrl())
    threadsApiBaseUrl()
    threadsAuthorizeUrl()
    return {
      configured: true,
      redirectUri: getThreadsRedirectUri(),
      deauthorizeCallbackUrl: getThreadsDeauthorizeCallbackUrl(),
      dataDeletionCallbackUrl: getThreadsDataDeletionCallbackUrl(),
    }
  } catch {
    return {
      configured: false,
      redirectUri: getThreadsRedirectUri() || null,
      deauthorizeCallbackUrl: getThreadsDeauthorizeCallbackUrl(),
      dataDeletionCallbackUrl: getThreadsDataDeletionCallbackUrl(),
    }
  }
}

export function buildThreadsAuthorizationUrl(state: string) {
  const url = new URL(threadsAuthorizeUrl())
  url.searchParams.set("client_id", requiredEnvironmentValue("THREADS_APP_ID"))
  url.searchParams.set("redirect_uri", getThreadsRedirectUri())
  url.searchParams.set("scope", THREADS_SCOPES.join(","))
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)
  return url.toString()
}

async function threadsFetch(url: string, init: RequestInit, timeoutCode: SocialAgentErrorCode = "threads_timeout") {
  const signal = AbortSignal.timeout(THREADS_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, cache: "no-store", redirect: "error", signal })
  } catch {
    throw new SocialAgentError(signal.aborted ? timeoutCode : "threads_unavailable")
  }
}

async function parseJson<T>(response: Response, schema: z.ZodType<T>) {
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new SocialAgentError("threads_auth_failed")
    if (response.status === 429) throw new SocialAgentError("threads_rate_limited")
    if (response.status >= 400 && response.status < 500) throw new SocialAgentError("threads_request_rejected")
    throw new SocialAgentError("threads_unavailable")
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new SocialAgentError("threads_invalid_response")
  }
  const parsed = schema.safeParse(payload)
  if (!parsed.success) throw new SocialAgentError("threads_invalid_response")
  return parsed.data
}

export async function exchangeThreadsCode(code: string) {
  const url = new URL("https://graph.threads.net/oauth/access_token")
  url.searchParams.set("client_id", requiredEnvironmentValue("THREADS_APP_ID"))
  url.searchParams.set("client_secret", requiredEnvironmentValue("THREADS_APP_SECRET"))
  url.searchParams.set("code", code)
  url.searchParams.set("grant_type", "authorization_code")
  url.searchParams.set("redirect_uri", getThreadsRedirectUri())

  const response = await threadsFetch(url.toString(), { method: "POST" })
  return parseJson(response, shortTokenSchema)
}

export async function exchangeLongLivedThreadsToken(shortLivedToken: string) {
  const url = new URL("https://graph.threads.net/access_token")
  url.searchParams.set("grant_type", "th_exchange_token")
  url.searchParams.set("client_secret", requiredEnvironmentValue("THREADS_APP_SECRET"))
  url.searchParams.set("access_token", shortLivedToken)
  const response = await threadsFetch(url.toString(), { method: "GET" })
  return parseJson(response, longTokenSchema)
}

export async function refreshLongLivedThreadsToken(accessToken: string) {
  const url = new URL("https://graph.threads.net/refresh_access_token")
  url.searchParams.set("grant_type", "th_refresh_token")
  url.searchParams.set("access_token", accessToken)
  const response = await threadsFetch(url.toString(), { method: "GET" })
  return parseJson(response, longTokenSchema)
}

export async function fetchThreadsProfile(accessToken: string) {
  const url = new URL(threadsApiBaseUrl() + "/me")
  url.searchParams.set("fields", "id,username")
  const response = await threadsFetch(url.toString(), {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  return parseJson(response, profileSchema)
}

export async function searchThreadsPosts(input: {
  accessToken: string
  query: string
  searchType: "TOP" | "RECENT"
  limit: number
}): Promise<ThreadsSearchResult[]> {
  const url = new URL(threadsGraphRootUrl() + "/keyword_search")
  url.searchParams.set("q", input.query)
  url.searchParams.set("search_type", input.searchType)
  url.searchParams.set("search_mode", "KEYWORD")
  url.searchParams.set("limit", String(input.limit))
  url.searchParams.set("fields", THREADS_SEARCH_FIELDS)

  const response = await threadsFetch(
    url.toString(),
    {
      method: "GET",
      headers: { Authorization: `Bearer ${input.accessToken}` },
    },
    "threads_timeout",
  )
  const payload = await parseJson(response, threadsSearchSchema)
  return payload.data.map((item) => ({
    id: item.id,
    permalink: item.permalink ?? null,
    username: item.username ?? null,
    text: item.text ?? null,
    timestamp: item.timestamp ?? null,
    shortcode: item.shortcode ?? null,
  }))
}

export async function publishThreadsText(input: { accessToken: string; text: string; replyToId?: string | null }) {
  const body = new URLSearchParams({ media_type: "TEXT", text: input.text })
  if (input.replyToId) body.set("reply_to_id", input.replyToId)

  const containerResponse = await threadsFetch(threadsApiBaseUrl() + "/me/threads", {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  })
  const container = await parseJson(containerResponse, containerSchema)

  const publishUrl = new URL(threadsApiBaseUrl() + "/me/threads_publish")
  publishUrl.searchParams.set("creation_id", container.id)
  const publishResponse = await threadsFetch(publishUrl.toString(), {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}` },
  })
  const published = await parseJson(publishResponse, publishedPostSchema)

  try {
    const detailsUrl = new URL(threadsApiBaseUrl() + "/" + encodeURIComponent(published.id))
    detailsUrl.searchParams.set("fields", "id,permalink")
    const detailsResponse = await threadsFetch(detailsUrl.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${input.accessToken}` },
    })
    const details = await parseJson(detailsResponse, publishedPostDetailsSchema)
    return { postId: published.id, permalink: details.permalink ?? undefined }
  } catch {
    return { postId: published.id }
  }
}
