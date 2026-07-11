import { ChatArea } from "@/components/chat-area"
import { ProfileMenu } from "@/components/profile-menu"
import { WelcomeModal } from "@/components/welcome-modal"
import { I18nProvider } from "@/lib/i18n"

export default function Home() {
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
