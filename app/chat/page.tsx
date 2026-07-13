import { ChatArea } from "@/components/chat-area"
import { ProfileMenu } from "@/components/profile-menu"
import { I18nProvider } from "@/lib/i18n"
import { auth } from "@/lib/auth"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { chat, user } from "@/lib/db/schema"
import { reclaimStaleAnalysisReservations } from "@/lib/db/chat-service"

export default async function ChatPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect("/sign-in?next=/chat")
  await reclaimStaleAnalysisReservations(session.user.id)

  const [account] = await db.select({ name: user.name, phone: user.phoneNumber, username: user.telegramUsername, firstName: user.telegramFirstName, lastName: user.telegramLastName, plan: user.plan, tokens: user.tokens, isAdmin: user.isAdmin }).from(user).where(eq(user.id, session.user.id))
  const recentChats = await db.select({ id: chat.id, title: chat.title }).from(chat).where(eq(chat.userId, session.user.id)).orderBy(desc(chat.updatedAt)).limit(10)
  const displayName = [account?.firstName, account?.lastName].filter(Boolean).join(" ") || account?.name || session.user.name || "aicarry"

  return (
    <I18nProvider>
      <div className="flex h-dvh w-full overflow-hidden bg-background">
        <ChatArea initialTokens={account?.tokens ?? 0} />
        <ProfileMenu profile={{ displayName, username: account?.username ?? null, phone: account?.phone ?? null, plan: account?.plan ?? "free", tokens: account?.tokens ?? 0, isAdmin: account?.isAdmin ?? false, chats: recentChats }} />
      </div>
    </I18nProvider>
  )
}
