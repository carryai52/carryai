"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Check, CircleAlert, LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { BillingOrderStatus } from "@/lib/billing/orders"

export function BillingCompletion({
  initialOrder,
  orderId,
}: {
  initialOrder: BillingOrderStatus | null
  orderId: string | null
}) {
  const [order, setOrder] = useState(initialOrder)
  const [timedOut, setTimedOut] = useState(false)
  const orderStatus = order?.status

  useEffect(() => {
    if (!orderId || !orderStatus || orderStatus === "paid" || orderStatus === "failed") return
    let attempts = 0
    let stopped = false

    const poll = async () => {
      attempts += 1
      try {
        const response = await fetch(`/api/billing/orders/${encodeURIComponent(orderId)}`, { cache: "no-store" })
        if (response.ok) {
          const next = (await response.json()) as BillingOrderStatus
          if (!stopped) setOrder(next)
          if (next.status === "paid" || next.status === "failed") return
        }
      } catch {
        // A transient network failure is retried within the bounded poll window.
      }

      if (attempts >= 60) {
        if (!stopped) setTimedOut(true)
        return
      }
      if (!stopped) window.setTimeout(poll, 2_000)
    }

    void poll()
    return () => {
      stopped = true
    }
  }, [orderStatus, orderId])

  const paid = order?.status === "paid"
  const failed = !orderId || !order || order.status === "failed" || timedOut

  return (
    <Card className="w-full max-w-md border-white/10 bg-card/90 backdrop-blur">
      <CardHeader className="items-center text-center">
        <div
          className={`mb-2 flex size-14 items-center justify-center rounded-full border ${
            paid ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400" : failed ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-white/15 bg-white/5 text-foreground"
          }`}
        >
          {paid ? <Check className="size-7" /> : failed ? <CircleAlert className="size-7" /> : <LoaderCircle className="size-7 animate-spin" />}
        </div>
        <CardTitle className="font-heading text-2xl">
          {paid ? "Оплата подтверждена" : failed ? "Не удалось подтвердить оплату" : "Подтверждаем оплату"}
        </CardTitle>
        <CardDescription>
          {paid
            ? `Начислено ${order.tokenGrant} токенов. Баланс уже обновлён.`
            : failed
              ? "Если деньги были списаны, не оплачивайте повторно — обратитесь в поддержку и укажите номер заказа."
              : "Whop уже вернул вас в aicarry. Обычно подтверждение занимает несколько секунд."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {orderId && <p className="break-all text-center font-mono text-xs text-muted-foreground">Заказ {orderId}</p>}
        <Button asChild size="lg" className="w-full">
          <Link href="/">Вернуться в чат</Link>
        </Button>
      </CardContent>
    </Card>
  )
}
