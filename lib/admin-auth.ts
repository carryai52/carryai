import "server-only"

import { eq } from "drizzle-orm"
import { headers } from "next/headers"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { user } from "@/lib/db/schema"

export async function requireAdminUser() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error("unauthorized")

  const [me] = await db
    .select({ id: user.id, isAdmin: user.isAdmin })
    .from(user)
    .where(eq(user.id, session.user.id))
  if (!me?.isAdmin) throw new Error("forbidden")
  return { id: me.id }
}
