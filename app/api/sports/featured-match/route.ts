import { NextResponse } from "next/server"
import { createRequestContext } from "@/lib/ai/request-context"
import { featuredMatchSource } from "@/lib/featured-match-source"
import { buildFeaturedMatchCopy, canAnalyzeFeaturedMatch, featuredMatchExpiresAt, selectFeaturedMatch } from "@/lib/featured-match"
import { LOCALE_TAGS } from "@/lib/localization"
import { formatTimeZoneOffset } from "@/lib/preferences"

export const runtime = "nodejs"
export const maxDuration = 30

const SOURCE_CACHE_MS = 5 * 60 * 1000

function responseCachePolicy(
  now: Date,
  selected: ReturnType<typeof selectFeaturedMatch>,
  completeCoverage: boolean,
) {
  const nowMs = now.getTime()
  let maxAgeSeconds = completeCoverage ? SOURCE_CACHE_MS / 1000 : 60
  let staleWhileRevalidateSeconds = completeCoverage ? 60 : 15

  if (selected) {
    const start = Date.parse(selected.startTime)
    const expiry = featuredMatchExpiresAt(selected)
    if (Number.isFinite(start) && start <= nowMs) {
      maxAgeSeconds = Math.min(maxAgeSeconds, 30)
      staleWhileRevalidateSeconds = 0
    }
    if (Number.isFinite(expiry) && expiry > nowMs) {
      maxAgeSeconds = Math.min(maxAgeSeconds, Math.max(1, Math.ceil((expiry - nowMs) / 1000)))
    }
  }

  const ttl = Math.max(1, Math.floor(maxAgeSeconds))
  return {
    refreshAt: new Date(nowMs + ttl * 1000).toISOString(),
    headers: {
      "Cache-Control": `public, max-age=0, s-maxage=${ttl}, stale-while-revalidate=${Math.max(0, Math.floor(staleWhileRevalidateSeconds))}`,
      "CDN-Cache-Control": `public, s-maxage=${ttl}, stale-while-revalidate=${Math.max(0, Math.floor(staleWhileRevalidateSeconds))}`,
    },
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const now = new Date()
  const context = createRequestContext({
    locale: url.searchParams.get("locale"),
    timeZone: url.searchParams.get("timeZone"),
  }, now)
  const source = await featuredMatchSource.load(now)
  // Only promote events that the analysis route can re-resolve by sport key.
  // Fallback-only events previously caused a 30-second silent failure.
  let candidates = source.candidates.filter(canAnalyzeFeaturedMatch)
  let selected = selectFeaturedMatch(candidates, now)

  for (let inspectionCount = 0; selected && inspectionCount < 2; inspectionCount += 1) {
    const inspection = await featuredMatchSource.inspect(selected, now)
    if (!inspection.checked) break
    candidates = candidates.map((candidate) => (
      candidate.id === inspection.candidate.id ? inspection.candidate : candidate
    ))
    selected = selectFeaturedMatch(candidates, now)
    if (inspection.completion !== "completed") break
  }

  const cachePolicy = responseCachePolicy(now, selected, source.coverage.complete)

  if (!selected) {
    return NextResponse.json(
      { match: null, refreshAt: cachePolicy.refreshAt, coverage: source.coverage },
      { headers: cachePolicy.headers },
    )
  }

  const startTime = new Date(selected.startTime)
  const formattedStart = new Intl.DateTimeFormat(LOCALE_TAGS[context.locale], {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: context.timeZone,
  }).format(startTime)
  const localStart = `${formattedStart} (${formatTimeZoneOffset(context.timeZone, startTime)})`
  const copy = buildFeaturedMatchCopy(selected, context.locale, localStart)

  return NextResponse.json(
    {
      match: {
        id: selected.id,
        sport: selected.sport,
        tournament: selected.tournament,
        sportKey: selected.scheduleKey,
        stage: selected.stage,
        home: selected.home,
        away: selected.away,
        startTime: selected.startTime,
        status: selected.status,
        ...copy,
        localStart,
        timeZone: context.timeZone,
        rankingScope: source.coverage.selectionScope,
      },
      refreshAt: cachePolicy.refreshAt,
      coverage: source.coverage,
    },
    { headers: cachePolicy.headers },
  )
}
