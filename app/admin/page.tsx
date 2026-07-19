import { getAdminStats, getApiUsageToday } from "@/app/actions/admin"
import { Users, Wifi, UserPlus, MessageSquare, Coins, KeyRound } from "lucide-react"
import Link from "next/link"
import { getApiUsageStatus } from "@/lib/ai/usage-status"

export const dynamic = "force-dynamic"

export default async function AdminDashboardPage() {
  const [stats, apiUsage] = await Promise.all([getAdminStats(), getApiUsageToday()])

  const cards = [
    { label: "Всего пользователей", value: stats.totalUsers, icon: Users },
    { label: "Онлайн сейчас", value: stats.online, icon: Wifi },
    { label: "Регистраций за 24ч", value: stats.registeredToday, icon: UserPlus },
    { label: "Всего чатов", value: stats.totalChats, icon: MessageSquare },
    { label: "Чатов за 24ч", value: stats.chatsToday, icon: MessageSquare },
    { label: "Токенов потрачено за 24ч", value: stats.tokensSpentToday, icon: Coins },
  ]

  const totalRequestsToday = apiUsage.reduce((s, r) => s + r.requests, 0)
  const usageStatuses = apiUsage.map((row) => getApiUsageStatus(row))
  const estimatedExhaustedKeys = usageStatuses.filter((status) => status === "estimated_daily_exhausted").length
  const providerLimitRecords = usageStatuses.filter((status) => status === "provider_limit_recorded").length
  const activeKeys = usageStatuses.filter((status) => status === "active").length

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-foreground">Обзор</h1>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3" aria-label="Статистика">
        {cards.map((card) => {
          const Icon = card.icon
          return (
            <div key={card.label} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="text-xs">{card.label}</span>
              </div>
              <p className="mt-2 text-2xl font-bold text-card-foreground">{card.value}</p>
            </div>
          )
        })}
      </section>

      <section className="rounded-xl border border-border bg-card p-4" aria-label="API за сегодня">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-card-foreground">API за сегодня</h2>
          </div>
          <Link href="/admin/api-keys" className="text-xs text-primary hover:underline">
            Подробнее
          </Link>
        </div>
        <div className="mt-3 flex flex-wrap gap-6 text-sm">
          <div>
            <span className="text-muted-foreground">Запросов к моделям: </span>
            <span className="font-semibold text-card-foreground">{totalRequestsToday}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Расчётно исчерпано: </span>
            <span className={`font-semibold ${estimatedExhaustedKeys > 0 ? "text-destructive" : "text-card-foreground"}`}>
              {estimatedExhaustedKeys}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground">Провайдер сообщал об ограничении: </span>
            <span className={`font-semibold ${providerLimitRecords > 0 ? "text-amber-700 dark:text-amber-300" : "text-card-foreground"}`}>
              {providerLimitRecords}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground">Активных ключей: </span>
            <span className="font-semibold text-card-foreground">{activeKeys}</span>
          </div>
        </div>
      </section>
    </div>
  )
}
