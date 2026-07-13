"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Check, Coins, CreditCard, Gauge, Info, Layers, Search, Zap } from "lucide-react"
import { AicarryLogo } from "@/components/aicarry-logo"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n"
import { PLAN_CATALOG } from "@/lib/billing/catalog"

export function WelcomeModal({ authenticated }: { authenticated: boolean }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(true)
  const [accepted, setAccepted] = useState(false)
  const checkboxRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : ""
    if (open) window.setTimeout(() => checkboxRef.current?.focus(), 100)
    return () => { document.body.style.overflow = "" }
  }, [open])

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
  const tokenLabel = (count: number) => count === 1 ? t("welcomeToken") : count < 5 ? t("welcomeTokens2") : t("welcomeTokens5")

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/65 p-3 backdrop-blur-xl sm:p-5" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <div className="relative max-h-[94dvh] w-full max-w-3xl overflow-y-auto rounded-[28px] border border-border/80 bg-card/92 shadow-2xl backdrop-blur-2xl">
        <div className="flex flex-col gap-8 p-6 sm:p-9">
          <header className="flex flex-col items-center gap-3 text-center">
            <AicarryLogo mark className="h-14" />
            <h2 id="welcome-title" className="text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{t("welcomeTitle")}</h2>
            <p className="text-pretty text-sm text-muted-foreground">{t("welcomeSubtitle")}</p>
          </header>

          <section className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground"><Info className="h-4 w-4 text-foreground" />{t("welcomeAboutTitle")}</h3>
            <p className="text-pretty text-sm leading-relaxed text-foreground">{t("welcomeAboutText")}</p>
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground"><CreditCard className="h-4 w-4 text-foreground" />{t("welcomePlansTitle")}</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {plans.map((plan) => <div key={plan.name} className={`card-3d flex flex-col gap-1 rounded-xl border p-4 ${plan.highlighted ? "border-foreground/55 bg-accent/70" : "border-border bg-secondary/45"}`}><span className="text-sm font-semibold text-foreground">{plan.name}</span><span className="text-xl font-bold text-foreground">{plan.price}<span className="text-xs font-normal text-muted-foreground">{t("perMonth")}</span></span><span className="flex items-center gap-1.5 text-xs font-medium text-foreground"><Coins className="h-3.5 w-3.5" />{plan.tokens}</span><span className="text-xs leading-relaxed text-muted-foreground">{plan.desc}</span></div>)}
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground"><Coins className="h-4 w-4 text-foreground" />{t("welcomeCostTitle")}</h3>
            <p className="text-sm leading-relaxed text-foreground">{t("welcomeCostText")}</p>
            <ul className="flex flex-col gap-2">
              {modes.map((mode) => <li key={mode.name} className="flex items-center gap-3 rounded-xl border border-border bg-secondary/40 px-4 py-3"><mode.icon className="h-4 w-4 shrink-0 text-muted-foreground" /><div className="min-w-0 flex-1"><span className="text-sm font-medium text-foreground">{mode.name}</span><p className="text-xs leading-relaxed text-muted-foreground">{mode.desc}</p></div><span className="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">{mode.cost} {tokenLabel(mode.cost)}</span></li>)}
            </ul>
          </section>

          <div className="rounded-2xl border border-border bg-secondary/45 p-4">
            <label className="flex cursor-pointer items-start gap-3 text-sm leading-6 text-foreground">
              <span className="relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-border bg-background">
                <input ref={checkboxRef} type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} className="peer absolute inset-0 cursor-pointer opacity-0" />
                {accepted && <Check className="h-3.5 w-3.5" />}
              </span>
              <span>{t("welcomeLegalPrefix")} <Link className="font-medium underline underline-offset-4" href="/terms" target="_blank">{t("termsOfService")}</Link> {t("welcomeLegalAnd")} <Link className="font-medium underline underline-offset-4" href="/privacy" target="_blank">{t("privacyPolicy")}</Link>.</span>
            </label>
            <Button className="btn-3d btn-glow mt-4 h-11 w-full rounded-xl text-base font-medium" disabled={!accepted} onClick={() => setOpen(false)}>{t("welcomeContinue")}</Button>
          </div>

          {!authenticated && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{accepted ? <Button asChild variant="outline" className="btn-3d h-11 rounded-xl"><Link href="/sign-in?mode=login">{t("welcomeLogin")}</Link></Button> : <Button variant="outline" className="btn-3d h-11 rounded-xl" disabled>{t("welcomeLogin")}</Button>}{accepted ? <Button asChild className="btn-3d btn-glow h-11 rounded-xl"><Link href="/sign-in?mode=signup">{t("welcomeSignup")}</Link></Button> : <Button className="btn-3d btn-glow h-11 rounded-xl" disabled>{t("welcomeSignup")}</Button>}</div>}
          <p className="text-center text-xs leading-5 text-muted-foreground">{t("footerCopy")}</p>
        </div>
      </div>
    </div>
  )
}
