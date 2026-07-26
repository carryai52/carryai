import { SocialAgentForm } from "@/components/admin/social-agent-form"

export const dynamic = "force-dynamic"

export default function SocialAgentPage() {
  return <div className="flex flex-col gap-6"><div><h1 className="text-2xl font-semibold">Социальный агент</h1><p className="mt-1 text-sm text-muted-foreground">Подключите Threads напрямую, подготовьте пост или ответ и отправьте его после ручной проверки.</p></div><SocialAgentForm /></div>
}
