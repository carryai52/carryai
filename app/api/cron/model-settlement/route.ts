import { NextResponse } from "next/server"
import {
  settleExpiredFootballForecasts,
  syncConfiguredFootballHistory,
} from "@/lib/ai/statistical-forecast-service"

export const dynamic = "force-dynamic"

/**
 * Daily self-check for the statistical model. Vercel Cron sends CRON_SECRET
 * as a Bearer token; rejecting every other caller keeps provider credits and
 * historical results private.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  try {
    const [settlementResult, historyResult] = await Promise.allSettled([
      settleExpiredFootballForecasts(24),
      syncConfiguredFootballHistory(1),
    ])
    if (settlementResult.status !== "fulfilled") throw settlementResult.reason
    if (historyResult.status === "rejected") {
      console.error("[aicarry] Statistical history import failed:", historyResult.reason)
    }
    const settlement = settlementResult.value
    const history = historyResult.status === "fulfilled"
      ? historyResult.value
      : { attempted: 0, importedSeasons: 0, importedMatches: 0, completedSeasons: 0 }
    return NextResponse.json({ ok: true, settlement, history })
  } catch (error) {
    console.error("[aicarry] Statistical model settlement job failed:", error)
    return NextResponse.json({ error: "settlement_failed" }, { status: 500 })
  }
}
