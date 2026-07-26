import { SocialAgentForm } from "@/components/admin/social-agent-form"

export const dynamic = "force-dynamic"

export default function SocialAgentPage() {
  return <div className="flex flex-col gap-6"><div><h1 className="text-2xl font-semibold">Социальный агент</h1><p className="mt-1 text-sm text-muted-foreground">Подготовьте и проверьте посты AICarry для Threads перед передачей в Postiz.</p></div><SocialAgentForm /></div>
}
