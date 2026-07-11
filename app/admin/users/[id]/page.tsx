import { getAdminUserDetail } from "@/app/actions/admin"
import { UserPlanEditor } from "@/components/admin/user-plan-editor"
import Link from "next/link"
import { ArrowLeft, MessageSquare } from "lucide-react"

export const dynamic = "force-dynamic"

export default async function AdminUserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const { user: u, chats, totalTokensSpent } = await getAdminUserDetail(id)

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/admin/users"
        className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Все пользователи
      </Link>

      <div className="flex flex-col gap-4 lg:flex-row">
        <section className="flex-1 rounded-xl border border-border bg-card p-5" aria-label="Профиль">
          <h1 className="text-xl font-semibold text-card-foreground">
            {u.name || "Без имени"}
            {u.isAdmin && (
              <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">админ</span>
            )}
          </h1>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div>
              <dt className="text-muted-foreground">Телефон</dt>
              <dd className="mt-0.5 font-mono text-xs text-card-foreground">{u.phone ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Регистрация</dt>
              <dd className="mt-0.5 text-card-foreground">{new Date(u.createdAt).toLocaleString("ru-RU")}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Последняя активность</dt>
              <dd className="mt-0.5 text-card-foreground">
                {u.lastSeenAt ? new Date(u.lastSeenAt).toLocaleString("ru-RU") : "не заходил"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Токенов потрачено всего</dt>
              <dd className="mt-0.5 text-card-foreground">{totalTokensSpent}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-border bg-card p-5 lg:w-80" aria-label="Тариф и токены">
          <h2 className="text-sm font-semibold text-card-foreground">Тариф и токены</h2>
          <UserPlanEditor userId={u.id} currentPlan={u.plan} currentTokens={u.tokens} />
        </section>
      </div>

      <section aria-label="Чаты пользователя">
        <h2 className="mb-3 text-lg font-semibold text-foreground">Чаты ({chats.length})</h2>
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
                <span className="truncate text-sm text-card-foreground">{c.title}</span>
              </div>
              <div className="flex shrink-0 items-center gap-4 text-xs text-muted-foreground">
                <span>{c.messageCount} сообщ.</span>
                <span>{c.tokensSpent} токенов</span>
                <span>{new Date(c.updatedAt).toLocaleDateString("ru-RU")}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
