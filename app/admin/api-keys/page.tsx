import { getApiUsageToday } from "@/app/actions/admin"

export const dynamic = "force-dynamic"

export default async function AdminApiKeysPage() {
  const usage = await getApiUsageToday()

  const byProvider = new Map<string, typeof usage>()
  for (const row of usage) {
    const list = byProvider.get(row.provider) ?? []
    list.push(row)
    byProvider.set(row.provider, list)
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">API-ключи</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Использование за сегодня. Ключ появляется в списке после первого запроса. Лимиты приблизительные (free
          tier).
        </p>
      </div>

      {usage.length === 0 && (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Сегодня запросов ещё не было.
        </p>
      )}

      {[...byProvider.entries()].map(([provider, rows]) => (
        <section key={provider} className="rounded-xl border border-border bg-card" aria-label={provider}>
          <h2 className="border-b border-border px-4 py-3 text-sm font-semibold uppercase tracking-wider text-card-foreground">
            {provider}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Ключ</th>
                  <th className="px-4 py-2 font-medium">Запросов</th>
                  <th className="px-4 py-2 font-medium">Ошибок</th>
                  <th className="px-4 py-2 font-medium">Осталось (примерно)</th>
                  <th className="px-4 py-2 font-medium">Статус</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.keyLabel} className="border-b border-border last:border-0">
                    <td className="px-4 py-2 font-mono text-xs text-card-foreground">{row.keyLabel}</td>
                    <td className="px-4 py-2 text-card-foreground">{row.requests}</td>
                    <td className={`px-4 py-2 ${row.errors > 0 ? "text-destructive" : "text-card-foreground"}`}>
                      {row.errors}
                    </td>
                    <td className="px-4 py-2 text-card-foreground">{row.remaining ?? "—"}</td>
                    <td className="px-4 py-2">
                      {row.rateLimited ? (
                        <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-xs text-destructive">
                          Лимит исчерпан
                        </span>
                      ) : (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">Активен</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  )
}
