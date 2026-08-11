import { NextResponse } from "next/server"
import {
  settleExpiredFootballForecasts,
  settleExpiredSportForecasts,
  runHistoricalFootballBacktest,
  runHistoricalSportBacktests,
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
    // Settlement and historical replay both write results and rebuild metrics.
    // Keep those phases ordered so an older backtest rebuild cannot overwrite
    // metrics produced from newly settled production forecasts.
    const footballSettlement = await settleExpiredFootballForecasts(24)
    const sportSettlement = await settleExpiredSportForecasts(40)
    let history = { attempted: 0, importedSeasons: 0, importedMatches: 0, completedSeasons: 0 }
    let backtest = {
      football: { considered: 0, forecasted: 0, skippedInsufficientHistory: 0 },
      otherSports: { considered: 0, forecasted: 0, skippedInsufficientHistory: 0, bySport: {} },
    }
    try {
      history = await syncConfiguredFootballHistory(1)
      const football = await runHistoricalFootballBacktest(24)
      const otherSports = await runHistoricalSportBacktests(12)
      backtest = { football, otherSports }
    } catch (error) {
      console.error("[aicarry] Statistical history/backtest job failed:", error)
    }
    const settlement = {
      football: footballSettlement,
      otherSports: sportSettlement,
    }
    return NextResponse.json({ ok: true, settlement, history, backtest })
  } catch (error) {
    console.error("[aicarry] Statistical model settlement job failed:", error)
    return NextResponse.json({ error: "settlement_failed" }, { status: 500 })
  }
}
