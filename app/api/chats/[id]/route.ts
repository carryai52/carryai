import { and, asc, eq } from "drizzle-orm"
import { headers } from "next/headers"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { chat, chatMessage } from "@/lib/db/schema"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return Response.json({ error: "unauthorized" }, { status: 401 })

  const chatId = Number((await params).id)
  if (!Number.isInteger(chatId) || chatId <= 0) {
    return Response.json({ error: "invalid_chat" }, { status: 400 })
  }

  const [ownedChat] = await db
    .select({ id: chat.id, title: chat.title })
    .from(chat)
    .where(and(eq(chat.id, chatId), eq(chat.userId, session.user.id)))
    .limit(1)
  if (!ownedChat) return Response.json({ error: "not_found" }, { status: 404 })

  const messages = await db
    .select({ id: chatMessage.id, role: chatMessage.role, content: chatMessage.content })
    .from(chatMessage)
    .where(and(eq(chatMessage.chatId, chatId), eq(chatMessage.userId, session.user.id)))
    .orderBy(asc(chatMessage.createdAt))

  return Response.json({ chat: ownedChat, messages })
}
