"use client"

import { useState } from "react"
import { Bitcoin, CreditCard, ShieldCheck, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n"

export interface PurchaseItem {
  id: string
  name: string
  price: string
  kind: "plan" | "tokens"
}

export function PaymentDialog({ item, onClose }: { item: PurchaseItem; onClose: () => void }) {
  const { lang } = useI18n()
  const [method, setMethod] = useState<"card" | "crypto" | null>(null)
  const ru = lang === "ru"

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {item.kind === "plan" ? (ru ? "Тариф" : "Plan") : ru ? "Пакет токенов" : "Token pack"}
            </p>
            <h2 id="payment-title" className="mt-1 text-xl font-semibold text-foreground">
              {item.name}
            </h2>
            <p className="mt-1 text-2xl font-bold text-foreground">{item.price}</p>
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} aria-label={ru ? "Закрыть" : "Close"}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="mt-6 space-y-3">
          <button
            type="button"
            className={`w-full rounded-xl border p-4 text-left transition-colors ${
              method === "card" ? "border-primary bg-primary/10" : "border-border bg-secondary/50 hover:bg-accent"
            }`}
            onClick={() => setMethod("card")}
          >
            <span className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-background">
                <CreditCard className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-foreground">{ru ? "Банковская карта" : "Bank card"}</span>
                <span className="text-xs text-muted-foreground">Visa, Mastercard, Apple Pay, Google Pay</span>
              </span>
            </span>
          </button>

          <button
            type="button"
            className={`w-full rounded-xl border p-4 text-left transition-colors ${
              method === "crypto" ? "border-primary bg-primary/10" : "border-border bg-secondary/50 hover:bg-accent"
            }`}
            onClick={() => setMethod("crypto")}
          >
            <span className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-background">
                <Bitcoin className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-foreground">{ru ? "Криптовалюта" : "Cryptocurrency"}</span>
                <span className="text-xs text-muted-foreground">USDT, TON, BTC и другие</span>
              </span>
            </span>
          </button>
        </div>

        <div className="mt-5 flex gap-2 rounded-xl border border-border bg-secondary/40 p-3 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>
            {ru
              ? "Окно оплаты уже подготовлено. Реальное списание пока отключено — подключим провайдера отдельным безопасным этапом."
              : "The checkout UI is ready. Real charges are disabled until a payment provider is connected."}
          </p>
        </div>

        <Button className="mt-5 h-11 w-full" disabled>
          {method
            ? ru
              ? "Оплата скоро будет доступна"
              : "Payments coming soon"
            : ru
              ? "Выберите способ оплаты"
              : "Choose a payment method"}
        </Button>
      </div>
    </div>
  )
}
