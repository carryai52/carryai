import { and, eq, gte, lt, sql } from "drizzle-orm"
import type { AnalysisMode } from "@/lib/ai/types"
import type { ClarificationOption } from "@/lib/ai/types"
import { db } from "@/lib/db"
import { chat, chatMessage, tokenReservation, user } from "@/lib/db/schema"

interface MessageSettlement {
  chatId: number
  userId: string
  clientMessageId: string | null
  userText: string
  mode: AnalysisMode
}

export async function persistClarification(
  input: MessageSettlement & { question: string; options: ClarificationOption[] },
): Promise<void> {
  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(chatMessage)
      .values({
        chatId: input.chatId,
        userId: input.userId,
        clientMessageId: input.clientMessageId,
        role: "user",
        content: input.userText,
        mode: input.mode,
      })
      .onConflictDoNothing()
      .returning({ id: chatMessage.id })

    if (inserted.length === 0) return

    await tx.insert(chatMessage).values({
      chatId: input.chatId,
      userId: input.userId,
      role: "assistant",
      content: `[Уточнение] ${input.question} Варианты: ${input.options.map((option) => option.label).join(" / ")}`,
      mode: input.mode,
      tokensCharged: 0,
    })
    await tx.update(chat).set({ updatedAt: new Date() }).where(eq(chat.id, input.chatId))
  })
}

export async function reclaimStaleAnalysisReservations(userId: string): Promise<void> {
  const staleBefore = new Date(Date.now() - 5 * 60 * 1000)
  await db.transaction(async (tx) => {
    const stale = await tx
      .update(tokenReservation)
      .set({ status: "refunded", updatedAt: new Date() })
      .where(and(
        eq(tokenReservation.userId, userId),
        eq(tokenReservation.status, "pending"),
        lt(tokenReservation.createdAt, staleBefore),
      ))
      .returning({ cost: tokenReservation.cost })

    const refund = stale.reduce((sum, item) => sum + item.cost, 0)
    if (refund > 0) {
      await tx.update(user).set({ tokens: sql`${user.tokens} + ${refund}` }).where(eq(user.id, userId))
    }
  })
}

export async function createAnalysisReservation(userId: string, cost: number): Promise<{ id: string; remainingTokens: number }> {
  return db.transaction(async (tx) => {
    const id = crypto.randomUUID()
    const charged = await tx
      .update(user)
      .set({ tokens: sql`${user.tokens} - ${cost}` })
      .where(and(eq(user.id, userId), gte(user.tokens, cost)))
      .returning({ tokens: user.tokens })

    if (charged.length === 0) throw new Error("not_enough_tokens")
    await tx.insert(tokenReservation).values({ id, userId, cost })
    return { id, remainingTokens: charged[0].tokens }
  })
}

export async function refundAnalysisReservation(id: string, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const refunded = await tx
      .update(tokenReservation)
      .set({ status: "refunded", updatedAt: new Date() })
      .where(and(
        eq(tokenReservation.id, id),
        eq(tokenReservation.userId, userId),
        eq(tokenReservation.status, "pending"),
      ))
      .returning({ cost: tokenReservation.cost })

    if (refunded.length > 0) {
      await tx.update(user).set({ tokens: sql`${user.tokens} + ${refunded[0].cost}` }).where(eq(user.id, userId))
    }
  })
}

export async function persistFreeAnalysisAnswer(
  input: MessageSettlement & { answer: string; includeUserMessage?: boolean },
): Promise<void> {
  await db.transaction(async (tx) => {
    if (input.includeUserMessage !== false) {
      const inserted = await tx
        .insert(chatMessage)
        .values({
          chatId: input.chatId,
          userId: input.userId,
          clientMessageId: input.clientMessageId,
          role: "user",
          content: input.userText,
          mode: input.mode,
        })
        .onConflictDoNothing()
        .returning({ id: chatMessage.id })

      if (inserted.length === 0) return
    }

    await tx.insert(chatMessage).values({
      chatId: input.chatId,
      userId: input.userId,
      role: "assistant",
      content: input.answer,
      mode: input.mode,
      tokensCharged: 0,
    })
    await tx.update(chat).set({ updatedAt: new Date() }).where(eq(chat.id, input.chatId))
  })
}
export async function finalizeAnalysisReservation(
  reservationId: string,
  input: MessageSettlement & { answer: string; cost: number; includeUserMessage?: boolean },
): Promise<void> {
  return db.transaction(async (tx) => {
    const finalized = await tx
      .update(tokenReservation)
      .set({ status: "completed", updatedAt: new Date() })
      .where(and(
        eq(tokenReservation.id, reservationId),
        eq(tokenReservation.userId, input.userId),
        eq(tokenReservation.status, "pending"),
      ))
      .returning({ id: tokenReservation.id })

    if (finalized.length === 0) {
      const [existing] = await tx
        .select({ status: tokenReservation.status })
        .from(tokenReservation)
        .where(and(eq(tokenReservation.id, reservationId), eq(tokenReservation.userId, input.userId)))
        .limit(1)
      if (existing?.status === "completed") return
      throw new Error("reservation_not_pending")
    }

    const rows = [
      ...(input.includeUserMessage === false ? [] : [{
        chatId: input.chatId,
        userId: input.userId,
        clientMessageId: input.clientMessageId,
        role: "user",
        content: input.userText,
        mode: input.mode,
      }]),
      {
        chatId: input.chatId,
        userId: input.userId,
        role: "assistant",
        content: input.answer,
        mode: input.mode,
        tokensCharged: input.cost,
      },
    ]
    await tx.insert(chatMessage).values(rows)
    await tx.update(chat).set({ updatedAt: new Date() }).where(eq(chat.id, input.chatId))
  })
}
