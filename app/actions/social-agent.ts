"use server"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { user } from "@/lib/db/schema"
import { createPostizDrafts } from "@/lib/social/postiz-client"
import type { SocialDraft } from "@/lib/social/types"
import { eq } from "drizzle-orm"
import { headers } from "next/headers"
import { z } from "zod"

const draftSchema = z.array(z.discriminatedUnion("platform", [
  z.object({ platform: z.literal("x"), content: z.string().trim().min(1).max(280) }),
  z.object({ platform: z.literal("threads"), content: z.string().trim().min(1).max(500) }),
])).length(2).refine((drafts) => new Set(drafts.map((draft) => draft.platform)).size === 2, "One draft per platform is required")
export async function sendSocialDraftsToPostiz(input: SocialDraft[]) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error("Unauthorized")
  const [me] = await db.select({ isAdmin: user.isAdmin }).from(user).where(eq(user.id, session.user.id))
  if (!me?.isAdmin) throw new Error("Forbidden")
  return createPostizDrafts(draftSchema.parse(input))
}
