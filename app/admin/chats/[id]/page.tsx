import { getAdminChatMessages } from "@/app/actions/admin"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"

export const dynamic = "force-dynamic"

export default async function AdminChatViewPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const { chat: c, messages } = await getAdminChatMessages(Number(id))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/admin/chats"
          className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Все чаты
        </Link>
        <h1 className="mt-2 text-xl font-semibold text-foreground">{c.title}</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Создан {new Date(c.createdAt).toLocaleString("ru-RU")} ·{" "}
          <Link href={`/admin/users/${c.userId}`} className="text-primary hover:underline">
            профиль пользователя
          </Link>
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-3 md:max-w-[70%] ${
                m.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-card text-card-foreground"
              }`}
            >
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.content}</p>
              <div
                className={`mt-2 flex items-center gap-3 text-xs ${
                  m.role === "user" ? "text-primary-foreground/70" : "text-muted-foreground"
                }`}
              >
                <span>{new Date(m.createdAt).toLocaleString("ru-RU")}</span>
                {m.mode && <span>режим: {m.mode}</span>}
                {m.tokensCharged > 0 && <span>{m.tokensCharged} токенов</span>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
