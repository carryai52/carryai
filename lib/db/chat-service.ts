import { and, eq, gte, sql } from "drizzle-orm"
import type { AnalysisMode } from "@/lib/ai/types"
import type { ClarificationOption } from "@/lib/ai/types"
import { db } from "@/lib/db"
import { chat, chatMessage, user } from "@/lib/db/schema"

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

export async function settleCompletedAnalysis(
  input: MessageSettlement & { answer: string; cost: number },
): Promise<void> {
  await db.transaction(async (tx) => {
    const charged = await tx
      .update(user)
      .set({ tokens: sql`${user.tokens} - ${input.cost}` })
      .where(and(eq(user.id, input.userId), gte(user.tokens, input.cost)))
      .returning({ tokens: user.tokens })

    if (charged.length === 0) throw new Error("not_enough_tokens")

    await tx.insert(chatMessage).values([
      {
        chatId: input.chatId,
        userId: input.userId,
        clientMessageId: input.clientMessageId,
        role: "user",
        content: input.userText,
        mode: input.mode,
      },
      {
        chatId: input.chatId,
        userId: input.userId,
        role: "assistant",
        content: input.answer,
        mode: input.mode,
        tokensCharged: input.cost,
      },
    ])
    await tx.update(chat).set({ updatedAt: new Date() }).where(eq(chat.id, input.chatId))
  })
}
