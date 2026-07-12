import { ChatArea } from "@/components/chat-area"
import { ProfileMenu } from "@/components/profile-menu"
import { WelcomeModal } from "@/components/welcome-modal"
import { I18nProvider } from "@/lib/i18n"
import { auth } from "@/lib/auth"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { chat, user } from "@/lib/db/schema"

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect("/sign-in")

  const [account] = await db
    .select({
      name: user.name,
      phone: user.phoneNumber,
      username: user.telegramUsername,
      firstName: user.telegramFirstName,
      lastName: user.telegramLastName,
      plan: user.plan,
      tokens: user.tokens,
    })
    .from(user)
    .where(eq(user.id, session.user.id))

  const recentChats = await db
    .select({ id: chat.id, title: chat.title })
    .from(chat)
    .where(eq(chat.userId, session.user.id))
    .orderBy(desc(chat.updatedAt))
    .limit(10)

  const displayName =
    [account?.firstName, account?.lastName].filter(Boolean).join(" ") || account?.name || session.user.name || "CarryAI"

  return (
    <I18nProvider>
      <div className="flex h-screen w-full overflow-hidden bg-background">
        <ChatArea />
        <ProfileMenu
          profile={{
            displayName,
            username: account?.username ?? null,
            phone: account?.phone ?? null,
            plan: account?.plan ?? "free",
            tokens: account?.tokens ?? 0,
            chats: recentChats,
          }}
        />
        <WelcomeModal />
      </div>
    </I18nProvider>
  )
}
