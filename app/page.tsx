import type { Metadata } from "next"
import { headers } from "next/headers"
import { desc, eq } from "drizzle-orm"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { chat, user } from "@/lib/db/schema"
import { reclaimStaleAnalysisReservations } from "@/lib/db/chat-service"
import { ChatArea } from "@/components/chat-area"
import { GuestMenu, ProfileMenu } from "@/components/profile-menu"
import { WelcomeModal } from "@/components/welcome-modal"
import { reconcileExpiredPlan } from "@/lib/billing/entitlements"
import { hasCurrentLegalConsent } from "@/lib/legal-consent"
import { createPageMetadata } from "@/lib/seo"

export const metadata: Metadata = createPageMetadata({
  title: "AiCarry — ИИ-анализ спортивных матчей и прогнозы",
  description: "AiCarry анализирует форму команд, составы, очные встречи, коэффициенты и новости, чтобы объяснить вероятный исход матча и ключевые риски.",
  path: "/",
  absoluteTitle: true,
})

export default async function Home() {
  const requestHeaders = await headers()
  const countryCode = requestHeaders.get("x-vercel-ip-country")
  const session = await auth.api.getSession({ headers: requestHeaders })

  if (!session?.user) {
    return <div className="flex h-dvh w-full overflow-hidden bg-background"><ChatArea initialTokens={0} guest /><GuestMenu /><WelcomeModal authenticated={false} countryCode={countryCode} /></div>
  }

  await reconcileExpiredPlan(session.user.id)
  await reclaimStaleAnalysisReservations(session.user.id)
  const [account] = await db.select({ name: user.name, image: user.image, phone: user.phoneNumber, username: user.telegramUsername, firstName: user.telegramFirstName, lastName: user.telegramLastName, plan: user.plan, tokens: user.tokens, isAdmin: user.isAdmin, termsAcceptedAt: user.termsAcceptedAt, termsAcceptedVersion: user.termsAcceptedVersion }).from(user).where(eq(user.id, session.user.id))
  const recentChats = await db.select({ id: chat.id, title: chat.title }).from(chat).where(eq(chat.userId, session.user.id)).orderBy(desc(chat.updatedAt)).limit(10)
  const displayName = account?.name || [account?.firstName, account?.lastName].filter(Boolean).join(" ") || session.user.name || "AiCarry"
  const requiresConsent = !hasCurrentLegalConsent(account?.termsAcceptedAt, account?.termsAcceptedVersion)

  return <div className="flex h-dvh w-full overflow-hidden bg-background"><ChatArea initialTokens={account?.tokens ?? 0} /><ProfileMenu countryCode={countryCode} profile={{ displayName, image: account?.image ?? null, username: account?.username ?? null, phone: account?.phone ?? null, plan: account?.plan ?? "free", tokens: account?.tokens ?? 0, isAdmin: account?.isAdmin ?? false, chats: recentChats }} />{requiresConsent && <WelcomeModal authenticated countryCode={countryCode} />}</div>
}
