import "server-only"

import { z } from "zod"
import { SocialAgentError } from "./errors"
import { assertSocialAgentEnabled, normalizeSocialDrafts } from "./safety"
import type { PostizDraftResult, SocialDraft, SocialPlatform } from "./types"

const DEFAULT_POSTIZ_API_URL = "https://api.postiz.com/public/v1"
const DEFAULT_POSTIZ_TIMEOUT_MS = 10_000
const postizResponseSchema = z.array(
  z
    .object({
      postId: z.string().trim().min(1).max(500),
      integration: z.string().trim().min(1).max(500),
    })
    .strict(),
)

function getPostizTimeoutMs() {
  const configured = process.env.POSTIZ_TIMEOUT_MS
  if (!configured) return DEFAULT_POSTIZ_TIMEOUT_MS

  const value = Number(configured)
  if (!Number.isInteger(value) || value < 1_000 || value > 30_000) {
    throw new SocialAgentError("postiz_invalid_configuration")
  }
  return value
}

function getAllowedPostizHosts() {
  const configured = process.env.POSTIZ_ALLOWED_HOSTS?.trim() || "api.postiz.com"
  const hosts = configured
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)

  if (hosts.length === 0) throw new SocialAgentError("postiz_invalid_configuration")

  for (const host of hosts) {
    if (!/^[a-z0-9.-]+(?::[1-9]\d{0,4})?$/u.test(host)) {
      throw new SocialAgentError("postiz_invalid_configuration")
    }
    try {
      const parsed = new URL("https://" + host)
      if (parsed.host !== host || Number(parsed.port || 443) > 65_535) {
        throw new SocialAgentError("postiz_invalid_configuration")
      }
    } catch {
      throw new SocialAgentError("postiz_invalid_configuration")
    }
  }

  return new Set(hosts)
}

function getPostizApiUrl() {
  const configured = process.env.POSTIZ_API_URL?.trim()
  let url: URL
  try {
    url = new URL(configured || DEFAULT_POSTIZ_API_URL)
  } catch {
    throw new SocialAgentError("postiz_invalid_configuration")
  }

  const isAllowedHttpsApi =
    url.protocol === "https:" &&
    getAllowedPostizHosts().has(url.host.toLowerCase())
  const isExplicitLocalDevelopment =
    Boolean(configured) &&
    process.env.NODE_ENV === "development" &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  const hasUnexpectedUrlParts =
    Boolean(url.username || url.password || url.search || url.hash) ||
    url.pathname.replace(/\/+$/u, "") !== "/public/v1"

  if ((!isAllowedHttpsApi && !isExplicitLocalDevelopment) || hasUnexpectedUrlParts) {
    throw new SocialAgentError("postiz_invalid_configuration")
  }

  return url.origin + "/public/v1"
}

function requiredEnvironmentValue(name: string) {
  const value = process.env[name]?.trim()
  if (!value) throw new SocialAgentError("postiz_not_configured")
  return value
}

function errorForPostizStatus(status: number) {
  if (status === 401 || status === 403) return new SocialAgentError("postiz_auth_failed")
  if (status === 429) return new SocialAgentError("postiz_rate_limited")
  if (status >= 400 && status < 500) return new SocialAgentError("postiz_request_rejected")
  return new SocialAgentError("postiz_unavailable")
}

export async function createPostizDrafts(drafts: SocialDraft[], mode: "draft" | "now" = "draft"): Promise<PostizDraftResult[]> {
  assertSocialAgentEnabled()

  const normalizedDrafts = normalizeSocialDrafts(drafts)
  const apiUrl = getPostizApiUrl()
  const apiKey = requiredEnvironmentValue("POSTIZ_API_KEY")
  const integrations: Record<SocialPlatform, string> = {
    x: requiredEnvironmentValue("POSTIZ_X_INTEGRATION_ID"),
    threads: requiredEnvironmentValue("POSTIZ_THREADS_INTEGRATION_ID"),
  }
  if (integrations.x === integrations.threads) {
    throw new SocialAgentError("postiz_invalid_configuration")
  }

  const posts = normalizedDrafts.map((draft) => ({
    integration: { id: integrations[draft.platform] },
    value: [{ content: draft.content, image: [] }],
    settings:
      draft.platform === "x"
        ? { __type: "x", who_can_reply_post: "everyone", made_with_ai: true }
        : { __type: "threads" },
  }))

  const signal = AbortSignal.timeout(getPostizTimeoutMs())
  let response: Response
  try {
    response = await fetch(apiUrl + "/posts", {
      method: "POST",
      headers: { Authorization: apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        type: mode,
        date: new Date().toISOString(),
        shortLink: false,
        tags: [],
        posts,
      }),
      cache: "no-store",
      redirect: "error",
      signal,
    })
  } catch {
    throw new SocialAgentError(signal.aborted ? "postiz_timeout" : "postiz_unavailable")
  }

  if (!response.ok) throw errorForPostizStatus(response.status)

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new SocialAgentError(signal.aborted ? "postiz_timeout" : "postiz_invalid_response")
  }

  const parsed = postizResponseSchema.safeParse(payload)
  if (!parsed.success || parsed.data.length !== normalizedDrafts.length) {
    throw new SocialAgentError("postiz_invalid_response")
  }

  const platformByIntegration = new Map<string, SocialPlatform>([
    [integrations.x, "x"],
    [integrations.threads, "threads"],
  ])
  const seenPostIds = new Set<string>()
  const seenIntegrations = new Set<string>()

  return parsed.data.map((item) => {
    const platform = platformByIntegration.get(item.integration)
    if (!platform || seenPostIds.has(item.postId) || seenIntegrations.has(item.integration)) {
      throw new SocialAgentError("postiz_invalid_response")
    }
    seenPostIds.add(item.postId)
    seenIntegrations.add(item.integration)
    return { platform, postId: item.postId, integrationId: item.integration }
  })
}
