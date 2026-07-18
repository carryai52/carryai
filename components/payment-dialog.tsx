"use client"

import { useRef, useState } from "react"
import Link from "next/link"
import { Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SupportLink } from "@/components/support-link"
import { useI18n } from "@/lib/i18n"
import type { Lang } from "@/lib/preferences"
import type { CatalogProductId } from "@/lib/billing/catalog"

export type CheckoutMode = "local"

export interface PurchaseItem {
  id: CatalogProductId
  name: string
  price: string
  kind: "plan" | "tokens"
}

type CheckoutRequest = Readonly<{
  productId: CatalogProductId
  requestId: string
  checkoutMode: CheckoutMode
  language: Lang
  autoRenew: boolean
}>

export function getOrCreateCheckoutRequest(
  current: CheckoutRequest | null,
  productId: CatalogProductId,
  checkoutMode: CheckoutMode,
  language: Lang,
  autoRenew: boolean,
  createRequestId: () => string,
) {
  return current?.productId === productId && current.checkoutMode === checkoutMode && current.language === language && current.autoRenew === autoRenew
    ? current
    : { productId, requestId: createRequestId(), checkoutMode, language, autoRenew }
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

export function PaymentDialog({ item, onClose }: { item: PurchaseItem; onClose: () => void }) {
  const { t, lang } = useI18n()
  const [loadingMode, setLoadingMode] = useState<CheckoutMode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [autoRenew, setAutoRenew] = useState(item.kind === "plan")
  const checkoutInFlight = useRef(false)
  const checkoutRequestRef = useRef<CheckoutRequest | null>(null)
  const loading = loadingMode !== null

  const startCheckout = async (checkoutMode: CheckoutMode) => {
    if (checkoutInFlight.current) return

    checkoutInFlight.current = true
    setLoadingMode(checkoutMode)
    setError(null)

    try {
      const renewalRequested = item.kind === "plan" && autoRenew
      const checkoutRequest = getOrCreateCheckoutRequest(
        checkoutRequestRef.current,
        item.id,
        checkoutMode,
        lang,
        renewalRequested,
        () => window.crypto.randomUUID(),
      )
      checkoutRequestRef.current = checkoutRequest
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(checkoutRequest),
      })
      const payload = (await response.json().catch(() => null)) as { purchaseUrl?: unknown; error?: unknown } | null

      if (!response.ok || !isTrustedWhopPurchaseUrl(payload?.purchaseUrl)) {
        throw new Error(t("paymentError"))
      }

      window.location.assign(payload.purchaseUrl)
    } catch (checkoutError) {
      setError(checkoutError instanceof Error && checkoutError.message ? checkoutError.message : t("paymentError"))
      // A provider/configuration failure can leave the server-side idempotency
      // reservation tied to an obsolete checkout. Retrying must use a new key.
      checkoutRequestRef.current = null
      checkoutInFlight.current = false
      setLoadingMode(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={() => { if (!loading) onClose() }}>
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="payment-title" aria-busy={loading} onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div><p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{item.kind === "plan" ? t("paymentPlan") : t("paymentTokenPack")}</p><h2 id="payment-title" className="mt-1 text-xl font-semibold text-foreground">{item.name}</h2><p className="mt-1 text-2xl font-bold text-foreground">{item.price}</p></div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} aria-label={t("close")} disabled={loading}><X className="h-4 w-4" /></Button>
        </div>

        {item.kind === "plan" && (
          <label className="mt-6 flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-secondary/35 px-4 py-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={autoRenew}
              onChange={(event) => setAutoRenew(event.target.checked)}
              disabled={loading}
              className="size-4 accent-primary"
            />
            <span>{t("paymentAutoRenew")}</span>
          </label>
        )}

        {error && <p className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">{error}</p>}
        <Button className="mt-5 h-11 w-full" onClick={() => startCheckout("local")} disabled={loading} aria-live="polite">
          {loadingMode === "local" && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
          {t("paymentPay")}
        </Button>
        <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground"><Link className="hover:text-foreground" href="/terms">{t("termsOfService")}</Link><Link className="hover:text-foreground" href="/refund">{t("refundPolicy")}</Link><SupportLink context={{ kind: "payment", productId: item.id, productName: item.name, price: item.price, autoRenew }} className="hover:text-foreground" feedbackClassName="basis-full text-center text-[11px] text-muted-foreground">{t("support")}</SupportLink></div>
      </div>
    </div>
  )
}
