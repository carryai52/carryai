"use client"

import { useRef, useState } from "react"
import Link from "next/link"
import { ExternalLink, Loader2, ShieldCheck, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n"
import type { CatalogProductId, Currency } from "@/lib/billing/catalog"

export type CheckoutMode = "local" | "crypto"

export interface PurchaseItem {
  id: CatalogProductId
  name: string
  price: string
  currency: Currency
  usdPrice: string
  kind: "plan" | "tokens"
}

export function getOrCreateCheckoutRequest(
  current: Readonly<{ productId: CatalogProductId; requestId: string; checkoutMode: CheckoutMode }> | null,
  productId: CatalogProductId,
  checkoutMode: CheckoutMode,
  createRequestId: () => string,
) {
  return current?.productId === productId && current.checkoutMode === checkoutMode
    ? current
    : { productId, requestId: createRequestId(), checkoutMode }
}

export function isTrustedWhopPurchaseUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value || value !== value.trim()) return false

  try {
    const url = new URL(value)
    const hostname = url.hostname.toLowerCase()
    return url.protocol === "https:"
      && !url.username
      && !url.password
      && (hostname === "whop.com" || hostname.endsWith(".whop.com"))
  } catch {
    return false
  }
}

export function PaymentDialog({ cryptoEnabled, item, onClose }: { cryptoEnabled: boolean; item: PurchaseItem; onClose: () => void }) {
  const { t } = useI18n()
  const [loadingMode, setLoadingMode] = useState<CheckoutMode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const checkoutInFlight = useRef(false)
  const checkoutRequests = useRef<Partial<Record<CheckoutMode, Readonly<{ productId: CatalogProductId; requestId: string; checkoutMode: CheckoutMode }>>>>({})
  const loading = loadingMode !== null
  const usesUsd = item.currency === "USD"

  const startCheckout = async (checkoutMode: CheckoutMode) => {
    if (checkoutInFlight.current) return

    checkoutInFlight.current = true
    setLoadingMode(checkoutMode)
    setError(null)

    try {
      const checkoutRequest = getOrCreateCheckoutRequest(
        checkoutRequests.current[checkoutMode] ?? null,
        item.id,
        checkoutMode,
        () => window.crypto.randomUUID(),
      )
      checkoutRequests.current[checkoutMode] = checkoutRequest
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(checkoutRequest),
      })
      const payload = (await response.json().catch(() => null)) as { purchaseUrl?: unknown; error?: unknown } | null

      if (!response.ok) throw new Error(t("paymentError"))
      if (!isTrustedWhopPurchaseUrl(payload?.purchaseUrl)) {
        throw new Error(t("paymentError"))
      }

      window.location.assign(payload.purchaseUrl)
    } catch (checkoutError) {
      setError(checkoutError instanceof Error && checkoutError.message ? checkoutError.message : t("paymentError"))
      checkoutInFlight.current = false
      setLoadingMode(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={() => { if (!loading) onClose() }}>
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="payment-title" aria-describedby="payment-description payment-methods" aria-busy={loading} onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div><p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{item.kind === "plan" ? t("paymentPlan") : t("paymentTokenPack")}</p><h2 id="payment-title" className="mt-1 text-xl font-semibold text-foreground">{item.name}</h2><p className="mt-1 text-2xl font-bold text-foreground">{item.price}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{item.kind === "plan" ? t("paymentPlanAccess") : t("paymentTokenPurchase")}</p></div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} aria-label={t("close")} disabled={loading}><X className="h-4 w-4" /></Button>
        </div>

        <div className="mt-6 rounded-2xl border border-border bg-secondary/45 p-5">
          <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-foreground">{t("paymentCheckout")}</p><p id="payment-description" className="mt-1 text-xs leading-5 text-muted-foreground">{t("paymentSecure")}</p></div><ExternalLink className="h-5 w-5 text-muted-foreground" /></div>
        </div>

        <div id="payment-methods" className="mt-4 flex gap-2 rounded-xl border border-border bg-secondary/40 p-3 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p>{!cryptoEnabled ? <>{t("paymentReadyLocal")} <span className="font-medium text-foreground">{item.currency}</span>.</> : usesUsd ? t("paymentReadyUsd") : <>{t("paymentReadyLocal")} <span className="font-medium text-foreground">{item.currency}</span>. {t("paymentCryptoUsdOnly")}</>}</p></div>
        {error && <p className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">{error}</p>}
        <Button className="mt-5 h-11 w-full" onClick={() => startCheckout("local")} disabled={loading} aria-live="polite">
          {loadingMode === "local" ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />{t("paymentLoadingLocal")}</> : usesUsd ? t("paymentContinueUsd") : <>{t("paymentContinueLocal")} · {item.price}</>}
        </Button>
        {cryptoEnabled && !usesUsd && <Button variant="outline" className="mt-3 h-11 w-full" onClick={() => startCheckout("crypto")} disabled={loading} aria-live="polite">
          {loadingMode === "crypto" ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />{t("paymentLoadingCrypto")}</> : <>{t("paymentContinueCrypto")} · {item.usdPrice}</>}
        </Button>}
        <div className="mt-4 flex flex-wrap justify-center gap-4 text-xs text-muted-foreground"><Link className="hover:text-foreground" href="/terms">{t("termsOfService")}</Link><Link className="hover:text-foreground" href="/refund">{t("refundPolicy")}</Link><a className="hover:text-foreground" href="mailto:support@aicarry.online">{t("support")}</a></div>
      </div>
    </div>
  )
}
