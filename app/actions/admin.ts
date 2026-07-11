"use server"

import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { user, chat, chatMessage, apiUsage } from "@/lib/db/schema"
import { and, desc, eq, gte, sql } from "drizzle-orm"
import { headers } from "next/headers"

/** Throws unless the current session belongs to an admin. */
async function requireAdmin() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error("Unauthorized")
  const [me] = await db.select({ isAdmin: user.isAdmin }).from(user).where(eq(user.id, session.user.id))
  if (!me?.isAdmin) throw new Error("Forbidden")
  return session.user.id
}

export async function getAdminStats() {
  await requireAdmin()

  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000)
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)

  const [totals] = await db
    .select({
      totalUsers: sql<number>`count(*)::int`,
      online: sql<number>`count(*) filter (where ${user.lastSeenAt} >= ${fiveMinAgo})::int`,
      registeredToday: sql<number>`count(*) filter (where ${user.createdAt} >= ${dayAgo})::int`,
    })
    .from(user)

  const [chats] = await db
    .select({
      totalChats: sql<number>`count(*)::int`,
      chatsToday: sql<number>`count(*) filter (where ${chat.createdAt} >= ${dayAgo})::int`,
    })
    .from(chat)

  const [msgs] = await db
    .select({
      totalMessages: sql<number>`count(*)::int`,
      tokensSpentToday: sql<number>`coalesce(sum(${chatMessage.tokensCharged}) filter (where ${chatMessage.createdAt} >= ${dayAgo}), 0)::int`,
    })
    .from(chatMessage)

  return { ...totals, ...chats, ...msgs }
}

export async function getApiUsageToday() {
  await requireAdmin()

  const rows = await db
    .select()
    .from(apiUsage)
    .where(eq(apiUsage.date, sql`CURRENT_DATE`))
    .orderBy(apiUsage.provider, apiUsage.keyLabel)

  // Known free-tier daily limits per key (approximate)
  const dailyLimits: Record<string, number> = {
    groq: 14400,
    gemini: 1500,
    openrouter: 50,
  }

  return rows.map((r) => ({
    ...r,
    dailyLimit: dailyLimits[r.provider] ?? null,
    remaining: dailyLimits[r.provider] ? Math.max(dailyLimits[r.provider] - r.requests, 0) : null,
  }))
}

export async function getAdminUsers(search?: string) {
  await requireAdmin()

  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000)
  const base = db
    .select({
      id: user.id,
      name: user.name,
      phone: user.phoneNumber,
      plan: user.plan,
      tokens: user.tokens,
      isAdmin: user.isAdmin,
      createdAt: user.createdAt,
      lastSeenAt: user.lastSeenAt,
      online: sql<boolean>`${user.lastSeenAt} >= ${fiveMinAgo}`,
      chatCount: sql<number>`(select count(*) from "chat" where "chat"."userId" = "user"."id")::int`,
    })
    .from(user)
    .orderBy(desc(user.createdAt))
    .limit(100)

  if (search?.trim()) {
    const q = `%${search.trim()}%`
    return base.where(sql`${user.phoneNumber} ilike ${q} or ${user.name} ilike ${q}`)
  }
  return base
}

export async function getAdminUserDetail(userId: string) {
  await requireAdmin()

  const [u] = await db.select().from(user).where(eq(user.id, userId))
  if (!u) throw new Error("User not found")

  const chats = await db
    .select({
      id: chat.id,
      title: chat.title,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      messageCount: sql<number>`(select count(*) from "chat_message" where "chat_message"."chatId" = "chat"."id")::int`,
      tokensSpent: sql<number>`coalesce((select sum("chat_message"."tokensCharged") from "chat_message" where "chat_message"."chatId" = "chat"."id"), 0)::int`,
    })
    .from(chat)
    .where(eq(chat.userId, userId))
    .orderBy(desc(chat.updatedAt))

  const totalTokensSpent = chats.reduce((sum, c) => sum + c.tokensSpent, 0)

  return {
    user: {
      id: u.id,
      name: u.name,
      phone: u.phoneNumber,
      plan: u.plan,
      tokens: u.tokens,
      isAdmin: u.isAdmin,
      createdAt: u.createdAt,
      lastSeenAt: u.lastSeenAt,
    },
    chats,
    totalTokensSpent,
  }
}

export async function getAdminChatMessages(chatId: number) {
  await requireAdmin()

  const [c] = await db.select().from(chat).where(eq(chat.id, chatId))
  if (!c) throw new Error("Chat not found")

  const messages = await db
    .select()
    .from(chatMessage)
    .where(eq(chatMessage.chatId, chatId))
    .orderBy(chatMessage.createdAt)

  return { chat: c, messages }
}

export async function getAllChats() {
  await requireAdmin()

  return db
    .select({
      id: chat.id,
      title: chat.title,
      userId: chat.userId,
      userName: user.name,
      userPhone: user.phoneNumber,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      messageCount: sql<number>`(select count(*) from "chat_message" where "chat_message"."chatId" = "chat"."id")::int`,
    })
    .from(chat)
    .leftJoin(user, eq(chat.userId, user.id))
    .orderBy(desc(chat.updatedAt))
    .limit(200)
}

export async function adminUpdateUser(userId: string, updates: { plan?: string; tokens?: number }) {
  await requireAdmin()

  const allowed: { plan?: string; tokens?: number } = {}
  if (updates.plan && ["free", "pro", "high"].includes(updates.plan)) allowed.plan = updates.plan
  if (typeof updates.tokens === "number" && updates.tokens >= 0) allowed.tokens = Math.floor(updates.tokens)
  if (Object.keys(allowed).length === 0) return

  await db.update(user).set(allowed).where(eq(user.id, userId))
}
