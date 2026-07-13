"use client"

import Link from "next/link"
import { ExternalLink, ShieldCheck, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n"

export interface PurchaseItem {
  id: string
  name: string
  price: string
  kind: "plan" | "tokens"
}

export function PaymentDialog({ item, onClose }: { item: PurchaseItem; onClose: () => void }) {
  const { t } = useI18n()

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="payment-title" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div><p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{item.kind === "plan" ? t("paymentPlan") : t("paymentTokenPack")}</p><h2 id="payment-title" className="mt-1 text-xl font-semibold text-foreground">{item.name}</h2><p className="mt-1 text-2xl font-bold text-foreground">{item.price}</p></div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} aria-label={t("close")}><X className="h-4 w-4" /></Button>
        </div>

        <div className="mt-6 rounded-2xl border border-border bg-secondary/45 p-5">
          <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-foreground">{t("paymentCheckout")}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{t("paymentSecure")}</p></div><ExternalLink className="h-5 w-5 text-muted-foreground" /></div>
        </div>

        <div className="mt-4 flex gap-2 rounded-xl border border-border bg-secondary/40 p-3 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p>{t("paymentReady")}</p></div>
        <Button className="mt-5 h-11 w-full" disabled>{t("paymentComingSoon")}</Button>
        <div className="mt-4 flex flex-wrap justify-center gap-4 text-xs text-muted-foreground"><Link className="hover:text-foreground" href="/terms">{t("termsOfService")}</Link><Link className="hover:text-foreground" href="/refund">{t("refundPolicy")}</Link><a className="hover:text-foreground" href="mailto:support@aicarry.online">{t("support")}</a></div>
      </div>
    </div>
  )
}
