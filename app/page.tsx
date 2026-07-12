import { ChatArea } from "@/components/chat-area"
import { ProfileMenu } from "@/components/profile-menu"
import { WelcomeModal } from "@/components/welcome-modal"
import { I18nProvider } from "@/lib/i18n"
import { auth } from "@/lib/auth"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect("/sign-in")

  return (
    <I18nProvider>
      <div className="flex h-screen w-full overflow-hidden bg-background">
        <ChatArea />
        <ProfileMenu />
        <WelcomeModal />
      </div>
    </I18nProvider>
  )
}
