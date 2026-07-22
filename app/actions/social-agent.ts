"use server"

import { eq } from "drizzle-orm"
import { headers } from "next/headers"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { user } from "@/lib/db/schema"
import {
  SocialAgentError,
  toSafeSocialAgentError,
} from "@/lib/social/errors"
import { createPostizDrafts } from "@/lib/social/postiz-client"
import { createSocialReplyDraft } from "@/lib/social/reply-generator"
import {
  assertSocialAgentEnabled,
  assertSocialPublishingEnabled,
  normalizeSocialDrafts,
  parseSocialReplyRequest,
} from "@/lib/social/safety"
import type { SocialDraft } from "@/lib/social/types"

async function requireAdmin() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new SocialAgentError("unauthorized")

  const [me] = await db
    .select({ isAdmin: user.isAdmin })
    .from(user)
    .where(eq(user.id, session.user.id))
  if (!me?.isAdmin) throw new SocialAgentError("forbidden")
}

export async function sendSocialDraftsToPostiz(input: SocialDraft[]) {
  try {
    await requireAdmin()
    assertSocialAgentEnabled()
    return await createPostizDrafts(normalizeSocialDrafts(input))
  } catch (error) {
    throw toSafeSocialAgentError(error, "social_agent_failed")
  }
}
export async function publishSocialDraftsNow(input: SocialDraft[]) {
  try {
    await requireAdmin()
    assertSocialAgentEnabled()
    assertSocialPublishingEnabled()
    return await createPostizDrafts(normalizeSocialDrafts(input), "now")
  } catch (error) {
    throw toSafeSocialAgentError(error, "social_agent_failed")
  }
}

/**
 * Produces an editable draft only. It never calls Postiz or a social platform,
 * and therefore cannot publish or reply directly.
 */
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
