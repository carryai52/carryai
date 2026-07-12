import { getAdminUsers } from "@/app/actions/admin"
import Link from "next/link"

export const dynamic = "force-dynamic"

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  const { q } = await searchParams
  const users = await getAdminUsers(q)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-semibold text-foreground">Пользователи</h1>
        <form className="flex gap-2" action="/admin/users">
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Поиск по телефону или имени"
            className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:w-72"
            aria-label="Поиск пользователей"
          />
          <button
            type="submit"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            Найти
          </button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="px-4 py-3 font-medium">Пользователь</th>
              <th className="px-4 py-3 font-medium">Телефон</th>
              <th className="px-4 py-3 font-medium">Тариф</th>
              <th className="px-4 py-3 font-medium">Токены</th>
              <th className="px-4 py-3 font-medium">Чатов</th>
              <th className="px-4 py-3 font-medium">Статус</th>
              <th className="px-4 py-3 font-medium">Регистрация</th>
            </tr>
          </thead>
          <tbody>
            {users.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                  Никого не найдено
                </td>
              </tr>
            )}
            {users.map((u) => (
              <tr key={u.id} className="border-b border-border transition-colors last:border-0 hover:bg-accent/50">
                <td className="px-4 py-3">
                  <Link href={`/admin/users/${u.id}`} className="font-medium text-primary hover:underline">
                    {u.name || "Без имени"}
                  </Link>
                  {u.isAdmin && (
                    <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">админ</span>
                  )}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-card-foreground">{u.phone ?? "—"}</td>
                <td className="px-4 py-3 capitalize text-card-foreground">{u.plan}</td>
                <td className="px-4 py-3 text-card-foreground">{u.tokens}</td>
                <td className="px-4 py-3 text-card-foreground">{u.chatCount}</td>
                <td className="px-4 py-3">
                  {u.online ? (
                    <span className="flex items-center gap-1.5 text-xs text-primary">
                      <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
                      онлайн
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {u.lastSeenAt ? new Date(u.lastSeenAt).toLocaleString("ru-RU") : "не заходил"}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-muted-foreground">
                  {new Date(u.createdAt).toLocaleDateString("ru-RU")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
