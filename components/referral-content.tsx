"use client"

import { useEffect, useState, type ReactNode } from "react"
import { Check, Coins, Copy, CreditCard, Gift, Loader2, UsersRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { Lang } from "@/lib/i18n"

type ReferralSummary = {
  code: string
  url: string
  registeredCount: number
  paidCount: number
  tokensEarned: number
}

export function ReferralContent({ lang }: { lang: Lang }) {
  const copy = lang === "ru"
    ? {
        intro: "\u0412\u044b \u0438 \u0432\u0430\u0448 \u0434\u0440\u0443\u0433 \u043f\u043e\u043b\u0443\u0447\u0438\u0442\u0435 \u043f\u043e 10 \u0442\u043e\u043a\u0435\u043d\u043e\u0432 \u043f\u043e\u0441\u043b\u0435 \u0435\u0433\u043e \u043d\u043e\u0432\u043e\u0439 \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438.",
        purchase: "\u0415\u0441\u043b\u0438 \u0434\u0440\u0443\u0433 \u0432\u043f\u0435\u0440\u0432\u044b\u0435 \u043a\u0443\u043f\u0438\u0442 Pro, \u0432\u044b \u043f\u043e\u043b\u0443\u0447\u0438\u0442\u0435 \u0435\u0449\u0451 50 \u0442\u043e\u043a\u0435\u043d\u043e\u0432; \u0437\u0430 High \u2014 150.",
        link: "\u0412\u0430\u0448\u0430 \u0440\u0435\u0444\u0435\u0440\u0430\u043b\u044c\u043d\u0430\u044f \u0441\u0441\u044b\u043b\u043a\u0430",
        copy: "\u041a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u0442\u044c",
        copied: "\u0421\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u043d\u043e",
        registered: "\u0417\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u043e\u0432\u0430\u043b\u0438\u0441\u044c",
        paid: "\u041a\u0443\u043f\u0438\u043b\u0438 \u0442\u0430\u0440\u0438\u0444",
        earned: "\u0417\u0430\u0440\u0430\u0431\u043e\u0442\u0430\u043d\u043e \u0442\u043e\u043a\u0435\u043d\u043e\u0432",
        note: "\u041d\u0430\u0433\u0440\u0430\u0434\u0430 \u043d\u0430\u0447\u0438\u0441\u043b\u044f\u0435\u0442\u0441\u044f \u043e\u0434\u0438\u043d \u0440\u0430\u0437 \u0437\u0430 \u0440\u0435\u0430\u043b\u044c\u043d\u043e\u0433\u043e \u043d\u043e\u0432\u043e\u0433\u043e \u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044f.",
        error: "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044c \u0440\u0435\u0444\u0435\u0440\u0430\u043b\u044c\u043d\u0443\u044e \u0441\u0441\u044b\u043b\u043a\u0443.",
      }
    : {
        intro: "You and your friend each get 10 tokens after their new registration.",
        purchase: "If your friend buys Pro for the first time, you get 50 more tokens; High gives you 150.",
        link: "Your referral link",
        copy: "Copy",
        copied: "Copied",
        registered: "Registered",
        paid: "Bought a plan",
        earned: "Tokens earned",
        note: "Rewards are granted once for a genuine new user.",
        error: "Could not load your referral link.",
      }
  const [summary, setSummary] = useState<ReferralSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let active = true
    fetch("/api/referrals/me", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("referral_load_failed")
        return response.json() as Promise<{ referral: ReferralSummary }>
      })
      .then((payload) => {
        if (active) setSummary(payload.referral)
      })
      .catch(() => {
        if (active) setError(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const copyLink = async () => {
    if (!summary?.url) return
    try {
      await navigator.clipboard.writeText(summary.url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  if (loading) return <div className="flex min-h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
  if (error || !summary) return <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{copy.error}</p>

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-secondary/40 p-4">
        <div className="flex items-start gap-3">
          <Gift className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div className="space-y-1.5 text-sm">
            <p className="font-medium text-foreground">{copy.intro}</p>
            <p className="text-muted-foreground">{copy.purchase}</p>
          </div>
        </div>
      </div>

      <div>
        <label htmlFor="referral-link" className="mb-2 block text-sm font-medium text-foreground">{copy.link}</label>
        <div className="flex gap-2">
          <input id="referral-link" readOnly value={summary.url} className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-secondary px-3 text-sm text-foreground outline-none" />
          <Button type="button" onClick={copyLink} className="h-11 shrink-0">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? copy.copied : copy.copy}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat icon={<UsersRound className="h-4 w-4" />} value={summary.registeredCount} label={copy.registered} />
        <Stat icon={<CreditCard className="h-4 w-4" />} value={summary.paidCount} label={copy.paid} />
        <Stat icon={<Coins className="h-4 w-4" />} value={summary.tokensEarned} label={copy.earned} />
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">{copy.note}</p>
    </div>
  )
}

function Stat({ icon, value, label }: { icon: ReactNode; value: number; label: string }) {
  return (
    <div className="rounded-xl border border-border bg-secondary/35 p-4">
      <div className="mb-2 text-muted-foreground">{icon}</div>
      <p className="text-2xl font-semibold text-foreground">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}