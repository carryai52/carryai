import { headers } from "next/headers"
import { desc, eq } from "drizzle-orm"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { chat, user } from "@/lib/db/schema"
import { reclaimStaleAnalysisReservations } from "@/lib/db/chat-service"
import { ChatArea } from "@/components/chat-area"
import { GuestMenu, ProfileMenu } from "@/components/profile-menu"
import { WelcomeModal } from "@/components/welcome-modal"

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() })

  if (!session?.user) {
    return <div className="flex h-dvh w-full overflow-hidden bg-background"><ChatArea initialTokens={0} guest /><GuestMenu /><WelcomeModal authenticated={false} /></div>
  }

  await reclaimStaleAnalysisReservations(session.user.id)
  const [account] = await db.select({ name: user.name, phone: user.phoneNumber, username: user.telegramUsername, firstName: user.telegramFirstName, lastName: user.telegramLastName, plan: user.plan, tokens: user.tokens, isAdmin: user.isAdmin }).from(user).where(eq(user.id, session.user.id))
  const recentChats = await db.select({ id: chat.id, title: chat.title }).from(chat).where(eq(chat.userId, session.user.id)).orderBy(desc(chat.updatedAt)).limit(10)
  const displayName = [account?.firstName, account?.lastName].filter(Boolean).join(" ") || account?.name || session.user.name || "AiCarry"

  return <div className="flex h-dvh w-full overflow-hidden bg-background"><ChatArea initialTokens={account?.tokens ?? 0} /><ProfileMenu profile={{ displayName, username: account?.username ?? null, phone: account?.phone ?? null, plan: account?.plan ?? "free", tokens: account?.tokens ?? 0, isAdmin: account?.isAdmin ?? false, chats: recentChats }} /><WelcomeModal authenticated /></div>
}
