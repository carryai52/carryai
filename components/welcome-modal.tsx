"use client"

import { useEffect, useState } from "react"
import { Sparkles, Zap, Gauge, Search, Layers, X, Info, CreditCard, Coins } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n"
import { PaymentDialog, type PurchaseItem } from "@/components/payment-dialog"
import { PLAN_CATALOG } from "@/lib/billing/catalog"

const STORAGE_KEY = "carryai-welcome-seen"

export function WelcomeModal() {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [purchase, setPurchase] = useState<PurchaseItem | null>(null)

  useEffect(() => {
    const seen = window.localStorage.getItem(STORAGE_KEY)
    if (!seen) setOpen(true)
  }, [])

  const close = () => {
    window.localStorage.setItem(STORAGE_KEY, "1")
    setOpen(false)
  }

  if (!open) return null

  const plans = PLAN_CATALOG.map((plan) => ({
    ...plan,
    name: t(plan.nameKey),
    desc: t(plan.welcomeDescriptionKey),
    tokens: t(plan.welcomeTokensKey),
  }))

  const modes = [
    { icon: Zap, name: t("analysisInstant"), cost: 1, desc: t("welcomeCostInstant") },
    { icon: Gauge, name: t("analysisMedium"), cost: 3, desc: t("welcomeCostMedium") },
    { icon: Search, name: t("analysisHigh"), cost: 5, desc: t("welcomeCostHigh") },
    { icon: Layers, name: t("analysisFull"), cost: 10, desc: t("welcomeCostFull") },
  ]

  const tokenLabel = (n: number) => {
    if (n === 1) return t("welcomeToken")
    if (n < 5) return t("welcomeTokens2")
    return t("welcomeTokens5")
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-300"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-title"
    >
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto no-scrollbar bg-card border border-border rounded-2xl shadow-2xl animate-in zoom-in-95 fade-in duration-300">
        <button
          type="button"
          aria-label={t("close")}
          className="absolute top-4 right-4 z-10 flex items-center justify-center h-8 w-8 rounded-full bg-secondary/80 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          onClick={close}
        >
          <X className="w-4 h-4" />
        </button>

        <div className="p-6 sm:p-8 flex flex-col gap-8">
          {/* Header */}
          <header className="flex flex-col items-center gap-3 text-center">
            <div className="flex items-center justify-center h-12 w-12 rounded-full bg-primary text-primary-foreground shadow-lg">
              <Sparkles className="w-6 h-6" />
            </div>
            <h2 id="welcome-title" className="text-2xl font-semibold text-foreground tracking-tight text-balance">
              {t("welcomeTitle")}
            </h2>
            <p className="text-sm text-muted-foreground text-pretty">{t("welcomeSubtitle")}</p>
          </header>

          {/* About */}
          <section className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              <Info className="w-4 h-4 text-primary" aria-hidden="true" />
              {t("welcomeAboutTitle")}
            </h3>
            <p className="text-sm text-foreground leading-relaxed text-pretty">{t("welcomeAboutText")}</p>
          </section>

          {/* Plans */}
          <section className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              <CreditCard className="w-4 h-4 text-primary" aria-hidden="true" />
              {t("welcomePlansTitle")}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {plans.map((plan) => (
                <button
                  type="button"
                  key={plan.name}
                  disabled={!plan.purchasable}
                  onClick={() => setPurchase({ id: plan.id, name: plan.name, price: plan.price, kind: "plan" })}
                  className={`flex flex-col gap-1 rounded-xl border p-4 ${
                    plan.highlighted ? "border-primary bg-primary/5" : "border-border bg-secondary/40"
                  } text-left transition-colors enabled:hover:border-primary/70 enabled:hover:bg-primary/10 disabled:cursor-default`}
                >
                  <span className="text-sm font-semibold text-foreground">{plan.name}</span>
                  <span className="text-xl font-bold text-foreground">
                    {plan.price}
                    <span className="text-xs font-normal text-muted-foreground">{t("perMonth")}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <Coins className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                    {plan.tokens}
                  </span>
                  <span className="text-xs text-muted-foreground leading-relaxed">{plan.desc}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Token cost */}
          <section className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              <Coins className="w-4 h-4 text-primary" aria-hidden="true" />
              {t("welcomeCostTitle")}
            </h3>
            <p className="text-sm text-foreground leading-relaxed">{t("welcomeCostText")}</p>
            <ul className="flex flex-col gap-2">
              {modes.map((mode) => (
                <li
                  key={mode.name}
                  className="flex items-center gap-3 rounded-lg border border-border bg-secondary/40 px-4 py-3"
                >
                  <mode.icon className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium text-foreground">{mode.name}</span>
                    <p className="text-xs text-muted-foreground leading-relaxed">{mode.desc}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
                    {mode.cost} {tokenLabel(mode.cost)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <Button
            className="btn-3d btn-glow w-full h-11 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-base font-medium"
            onClick={close}
          >
            {t("welcomeStart")}
          </Button>
        </div>
      </div>
      {purchase && <PaymentDialog item={purchase} onClose={() => setPurchase(null)} />}
    </div>
  )
}
