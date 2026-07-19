"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Coins, CreditCard, Gauge, Layers, Loader2, Search, Zap } from "lucide-react"
import { AicarryLogo } from "@/components/aicarry-logo"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { useI18n } from "@/lib/i18n"
import { PLAN_CATALOG, formatPlanTokenAllowance } from "@/lib/billing/catalog"
import { formatCatalogPrice } from "@/lib/billing/pricing"
import { useRegionalCurrency } from "@/lib/billing/use-regional-currency"
import { CURRENT_LEGAL_VERSION } from "@/lib/legal-consent"

export function WelcomeModal({ authenticated, countryCode }: { authenticated: boolean; countryCode?: string | null }) {
  const { t, lang } = useI18n()
  const currency = useRegionalCurrency(countryCode)
  const [open, setOpen] = useState(true)
  const [accepted, setAccepted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const checkboxRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : ""
    if (open && authenticated) window.setTimeout(() => checkboxRef.current?.focus(), 100)
    return () => { document.body.style.overflow = "" }
  }, [authenticated, open])

  if (!open) return null

  const plans = PLAN_CATALOG.map((plan) => ({
    ...plan,
    name: t(plan.nameKey),
    desc: t(plan.welcomeDescriptionKey),
    tokens: formatPlanTokenAllowance(plan, t),
    displayPrice: formatCatalogPrice(`plan-${plan.id}`, currency, lang),
  }))
  const modes = [
    { icon: Zap, name: t("analysisInstant"), cost: 1, desc: t("welcomeCostInstant") },
    { icon: Gauge, name: t("analysisMedium"), cost: 3, desc: t("welcomeCostMedium") },
    { icon: Search, name: t("analysisHigh"), cost: 5, desc: t("welcomeCostHigh") },
    { icon: Layers, name: t("analysisFull"), cost: 10, desc: t("welcomeCostFull") },
  ]
  const tokenLabel = (count: number) => count === 1 ? t("welcomeToken") : count < 5 ? t("welcomeTokens2") : t("welcomeTokens5")

  const saveConsent = async () => {
    if (!authenticated || !accepted || saving) return
    setSaving(true)
    setError(false)
    try {
      const response = await fetch("/api/profile/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accepted: true, version: CURRENT_LEGAL_VERSION }),
      })
      if (!response.ok) throw new Error("consent_failed")
      setOpen(false)
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/65 p-3 backdrop-blur-xl sm:p-5" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <div className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-4xl overflow-y-auto rounded-[26px] border border-border/80 bg-card/92 shadow-2xl backdrop-blur-2xl">
        <div className="flex flex-col gap-3 p-4">
          <header className="flex flex-col items-center gap-1.5 text-center sm:flex-row sm:justify-center sm:gap-3 sm:text-left">
            <AicarryLogo mark className="h-9" />
            <div><h2 id="welcome-title" className="text-balance text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{t("welcomeTitle")}</h2><p className="text-pretty text-xs text-muted-foreground sm:text-sm">{t("welcomeSubtitle")}</p></div>
          </header>

          <section className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground"><CreditCard className="h-4 w-4 text-foreground" />{t("welcomePlansTitle")}</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {plans.map((plan) => <div key={plan.name} className="card-3d flex flex-col gap-0.5 rounded-xl border border-border bg-secondary/45 p-3"><span className="text-xs font-semibold text-foreground sm:text-sm">{plan.name}</span><span className="text-lg font-bold text-foreground">{plan.displayPrice}<span className="text-[11px] font-normal text-muted-foreground">{t("perMonth")}</span></span><span className="flex items-center gap-1.5 text-[11px] font-medium text-foreground"><Coins className="h-3 w-3" />{plan.tokens}</span><span className="line-clamp-2 text-[11px] leading-4 text-muted-foreground">{plan.desc}</span></div>)}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground"><Coins className="h-4 w-4 text-foreground" />{t("welcomeCostTitle")}</h3>
            <p className="text-xs leading-5 text-foreground sm:text-sm">{t("welcomeCostText")}</p>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {modes.map((mode) => <li key={mode.name} className="flex items-center gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-2"><mode.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><div className="min-w-0 flex-1"><span className="text-xs font-medium text-foreground sm:text-sm">{mode.name}</span><p className="line-clamp-1 text-[11px] leading-4 text-muted-foreground">{mode.desc}</p></div><span className="shrink-0 rounded-full bg-primary px-2 py-1 text-[10px] font-semibold text-primary-foreground">{mode.cost} {tokenLabel(mode.cost)}</span></li>)}
            </ul>
          </section>

          {authenticated ? (
            <div className="rounded-2xl border border-border bg-secondary/45 p-3">
              <div className="flex items-start gap-3 text-xs leading-5 text-foreground sm:text-sm">
                <Checkbox id="welcome-consent" ref={checkboxRef} checked={accepted} onCheckedChange={(value) => setAccepted(value === true)} className="mt-0.5 size-5 border-2 border-foreground/60 bg-background shadow-sm data-[state=checked]:border-primary data-[state=checked]:bg-primary" />
                <label htmlFor="welcome-consent" className="cursor-pointer"><span>{t("welcomeLegalPrefix")} <Link className="font-medium underline underline-offset-4" href="/terms" target="_blank">{t("termsOfService")}</Link> {t("welcomeLegalAnd")} <Link className="font-medium underline underline-offset-4" href="/privacy" target="_blank">{t("privacyPolicy")}</Link>.</span></label>
              </div>
              {error && <p role="alert" className="mt-2 text-xs text-destructive">{t("chatError")}</p>}
              <Button className="btn-3d btn-glow mt-3 h-10 w-full rounded-xl text-sm font-medium" disabled={!accepted || saving} onClick={saveConsent}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}{t("welcomeContinue")}</Button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2"><Button asChild variant="outline" className="btn-3d h-10 rounded-xl"><Link href="/sign-in?mode=login">{t("welcomeLogin")}</Link></Button><Button asChild className="btn-3d btn-glow h-10 rounded-xl"><Link href="/sign-in?mode=signup">{t("welcomeSignup")}</Link></Button></div>
              <div className="flex justify-center gap-3 text-[11px] text-muted-foreground"><Link className="underline underline-offset-4" href="/terms" target="_blank">{t("termsOfService")}</Link><Link className="underline underline-offset-4" href="/privacy" target="_blank">{t("privacyPolicy")}</Link></div>
            </div>
          )}
          <p className="text-center text-[10px] leading-4 text-muted-foreground sm:text-xs">{t("footerCopy")}</p>
        </div>
      </div>
    </div>
  )
}
