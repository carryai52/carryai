import type { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { getBillingOrderStatus } from "@/lib/billing/orders"
import { AicarryLogo } from "@/components/aicarry-logo"
import { NO_INDEX_ROBOTS } from "@/lib/seo"
import { BillingCompletion } from "./billing-completion"

export const metadata: Metadata = {
  title: "Статус оплаты",
  robots: NO_INDEX_ROBOTS,
}

export default async function BillingCompletePage({
  searchParams,
}: {
  searchParams: Promise<{ orderId?: string }>
}) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect("/sign-in")

  const orderId = (await searchParams).orderId ?? null
  const initialOrder = orderId ? await getBillingOrderStatus(session.user.id, orderId) : null

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10 text-foreground">
      <div className="grid-background pointer-events-none absolute inset-0 opacity-55" />
      <div className="relative z-10 flex w-full flex-col items-center gap-7">
        <Link href="/" aria-label="aicarry">
          <AicarryLogo className="h-9" />
        </Link>
        <BillingCompletion orderId={orderId} initialOrder={initialOrder} />
      </div>
    </main>
  )
}
