import Link from "next/link"
import { headers } from "next/headers"
import { BarChart3, Check, Coins, Gauge, Info, Layers3, Search, ShieldCheck, Zap } from "lucide-react"
import { auth } from "@/lib/auth"
import { AicarryLogo } from "@/components/aicarry-logo"
import { SiteFooter } from "@/components/site-footer"
import { MODE_COST } from "@/lib/ai/chat-policy"
import type { AnalysisMode } from "@/lib/ai/types"
import { PLAN_CATALOG, type PlanId } from "@/lib/billing/catalog"

const planCopy: Record<PlanId, { name: string; tokens: string; text: string }> = {
  free: { name: "Free", tokens: "5 токенов при регистрации", text: "Попробуйте сервис и сделайте первые прогнозы." },
  pro: { name: "Pro", tokens: "50 токенов в месяц", text: "Для регулярного анализа матчей." },
  high: { name: "High", tokens: "100 токенов в месяц", text: "Максимальный объём аналитики." },
}

const plans = PLAN_CATALOG.map((plan) => ({ ...plan, ...planCopy[plan.id] }))

const modes: Array<{ id: AnalysisMode; icon: typeof Zap; name: string; text: string }> = [
  { id: "instant", icon: Zap, name: "Instant", text: "Вероятности, счёт и короткий вывод" },
  { id: "medium", icon: Gauge, name: "Medium", text: "Форма команд и ключевые факторы" },
  { id: "high", icon: Search, name: "High", text: "Составы, контекст и личные встречи" },
  { id: "full", icon: Layers3, name: "Full", text: "Источники, коэффициенты и полный разбор" },
]

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() })
  const primaryHref = session?.user ? "/chat" : "/sign-in?mode=signup"

  return (
    <div className="min-h-screen overflow-hidden bg-[#07080a] text-white">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(255,255,255,.08),transparent_34%),linear-gradient(rgba(255,255,255,.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.025)_1px,transparent_1px)] bg-[size:auto,56px_56px,56px_56px]" />
      <header className="relative z-10 border-b border-white/10 bg-black/40 px-5 py-4 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <AicarryLogo className="h-7 sm:h-8" />
          <div className="flex items-center gap-2">
            {session?.user ? (
              <Link href="/chat" className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200">Открыть чат</Link>
            ) : (
              <>
                <Link href="/sign-in?mode=login" className="rounded-full px-4 py-2.5 text-sm font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white">Войти</Link>
                <Link href="/sign-in?mode=signup" className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200">Создать аккаунт</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-4xl px-5 py-12 sm:py-16">
        <section className="overflow-hidden rounded-[28px] border border-white/12 bg-[#0d0f12]/92 shadow-2xl shadow-black/40">
          <div className="border-b border-white/10 px-6 py-12 text-center sm:px-10 sm:py-16">
            <AicarryLogo mark className="mx-auto h-14" />
            <p className="mt-8 text-xs font-semibold uppercase tracking-[0.24em] text-zinc-500">AI sports intelligence</p>
            <h1 className="mx-auto mt-3 max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">Разбирайте матчи глубже</h1>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-zinc-400 sm:text-lg">aicarry собирает актуальные данные, сравнивает форму и контекст команд и формирует аргументированный прогноз.</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href={primaryHref} className="inline-flex h-12 items-center justify-center rounded-full bg-white px-7 text-sm font-semibold text-black transition hover:bg-zinc-200">
                {session?.user ? "Продолжить в чате" : "Попробовать бесплатно"}
              </Link>
              <a href="#how-it-works" className="inline-flex h-12 items-center justify-center rounded-full border border-white/15 bg-white/5 px-7 text-sm font-semibold text-white transition hover:bg-white/10">Как это работает</a>
            </div>
          </div>

          <div className="space-y-12 px-6 py-10 sm:px-10">
            <section id="how-it-works">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.16em] text-zinc-400"><Info className="h-4 w-4" /> О сервисе</h2>
              <p className="mt-4 max-w-3xl leading-7 text-zinc-300">Спросите о конкретном матче. aicarry проверит доступные сведения о событии, форму команд, очные встречи и рыночный консенсус, затем покажет вероятности и объяснит, что на них повлияло. Это аналитический продукт, а не обещание выигрыша.</p>
              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                {["Актуальные данные", "Прозрачные источники", "Понятный вывод"].map((item) => <div key={item} className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[.035] p-4 text-sm text-zinc-200"><Check className="h-4 w-4 text-white" />{item}</div>)}
              </div>
            </section>

            <section>
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.16em] text-zinc-400"><Coins className="h-4 w-4" /> Тарифные планы</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {plans.map((plan) => (
                  <div key={plan.name} className={`rounded-2xl border p-5 ${plan.highlighted ? "border-white/60 bg-white/[.08]" : "border-white/10 bg-white/[.025]"}`}>
                    <p className="font-semibold">{plan.name}</p><p className="mt-2 text-3xl font-semibold">{plan.price}<span className="text-sm font-normal text-zinc-500">/мес</span></p>
                    <p className="mt-4 text-sm font-medium text-zinc-200">{plan.tokens}</p><p className="mt-2 text-sm leading-6 text-zinc-500">{plan.text}</p>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.16em] text-zinc-400"><BarChart3 className="h-4 w-4" /> Стоимость запросов</h2>
              <p className="mt-3 text-zinc-400">До отправки вы всегда видите цену режима и текущий баланс.</p>
              <div className="mt-4 space-y-2">
                {modes.map(({ id, icon: Icon, name, text }) => <div key={name} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-black/30 p-4"><Icon className="h-4 w-4 text-zinc-500" /><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{name}</p><p className="text-sm text-zinc-500">{text}</p></div><span className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-semibold text-black">{MODE_COST[id]} {MODE_COST[id] === 1 ? "токен" : MODE_COST[id] < 5 ? "токена" : "токенов"}</span></div>)}
              </div>
            </section>

            <section className="flex gap-3 rounded-2xl border border-white/10 bg-white/[.035] p-5 text-sm leading-6 text-zinc-400"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-zinc-300" /><p>Продолжая, вы соглашаетесь с Terms of Service и Privacy Policy. Платежи будут обрабатываться через Creem; условия возврата опубликованы заранее.</p></section>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
