import { getAllChats } from "@/app/actions/admin"
import Link from "next/link"
import { MessageSquare } from "lucide-react"

export const dynamic = "force-dynamic"

export default async function AdminChatsPage() {
  const chats = await getAllChats()

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-foreground">Все чаты</h1>

      {chats.length === 0 && (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Чатов пока нет</p>
      )}

      <div className="flex flex-col gap-2">
        {chats.map((c) => (
          <Link
            key={c.id}
            href={`/admin/chats/${c.id}`}
            className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:bg-accent/50"
          >
            <div className="flex min-w-0 items-center gap-3">
              <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate text-sm text-card-foreground">{c.title}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {c.userName || "Без имени"} {c.userPhone ? `· ${c.userPhone}` : ""}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-4 text-xs text-muted-foreground">
              <span>{c.messageCount} сообщ.</span>
              <span>{new Date(c.updatedAt).toLocaleString("ru-RU")}</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
