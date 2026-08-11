import {
  normalizeOddsApiFeaturedEvent,
  normalizeTheSportsDbFeaturedEvent,
  type FeaturedMatchCandidate,
  type FeaturedSportDescriptor,
} from "./featured-match"
import { formatOddsApiTimestamp } from "./ai/upcoming-events"
import { sportRegistry } from "./ai/sport-profiles"
import { theSportsDbV1Url } from "./ai/the-sports-db"

const DAY_MS = 24 * 60 * 60 * 1000
const ODDS_EVENT_LOOKBACK_MS = 6 * DAY_MS

export interface FeaturedScheduleProvider {
  kind: "odds" | "sportsdb"
  name: "The Odds API" | "TheSportsDB"
  completeByDesign: boolean
  limitation?: string
  listSports: (
    window: Readonly<{ from: string; to: string }>,
    signal: AbortSignal,
  ) => Promise<unknown>
  listEvents: (
    sport: FeaturedSportDescriptor,
    window: Readonly<{ from: string; to: string }>,
    signal: AbortSignal,
  ) => Promise<unknown>
  inspectEvent?: (
    candidate: FeaturedMatchCandidate,
    signal: AbortSignal,
  ) => Promise<unknown>
}

export interface FeaturedMatchCoverage {
  source: FeaturedScheduleProvider["name"]
  complete: boolean
  fallback: boolean
  deadlineReached: boolean
  competitionsDiscovered: number
  competitionsQueried: number
  competitionsLoaded: number
  failedCompetitions: string[]
  unqueriedCompetitions: string[]
  eventsNormalized: number
  windowDays: number
  selectionScope: "complete_schedule" | "observed_events"
  limitation?: string
  failureReason?: string
  primary?: FeaturedMatchCoverage
}

export interface FeaturedMatchSourceResult {
  candidates: FeaturedMatchCandidate[]
  coverage: FeaturedMatchCoverage
}

export interface FeaturedMatchInspection {
  candidate: FeaturedMatchCandidate
  completion: "completed" | "not_completed" | "unknown"
  checked: boolean
}

interface FeaturedMatchSourceDependencies {
  primary: FeaturedScheduleProvider
  fallback: FeaturedScheduleProvider
  clock?: () => number
}

interface FeaturedMatchSourceOptions {
  cacheTtlMs?: number
  partialCacheTtlMs?: number
  concurrency?: number
  deadlineMs?: number
  fallbackDeadlineMs?: number
  inspectionDeadlineMs?: number
}

function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(Object.assign(new Error("Featured source deadline reached"), { name: "AbortError" }))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error("Featured source deadline reached"), { name: "AbortError" }))
    signal.addEventListener("abort", onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort))
  })
}

function activeSports(value: unknown): FeaturedSportDescriptor[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): FeaturedSportDescriptor[] => {
    if (!item || typeof item !== "object") return []
    const record = item as Record<string, unknown>
    return record.active === true && record.has_outrights !== true && typeof record.key === "string"
      ? [{
          key: record.key,
          title: typeof record.title === "string" ? record.title : record.key,
          group: typeof record.group === "string" ? record.group : typeof record.title === "string" ? record.title : record.key,
        }]
      : []
  })
}

function normalizeProviderEvents(
  provider: FeaturedScheduleProvider,
  values: unknown,
  sport: FeaturedSportDescriptor,
): FeaturedMatchCandidate[] {
  if (!Array.isArray(values)) return []
  return values.flatMap((value): FeaturedMatchCandidate[] => {
    const candidate = provider.kind === "odds"
      ? normalizeOddsApiFeaturedEvent(value, sport)
      : normalizeTheSportsDbFeaturedEvent(value)
    if (!candidate) return []
    return sportRegistry.canFeature({
      sport: candidate.sport,
      sportKey: candidate.scheduleKey ?? "",
      tournament: candidate.tournament,
    }) ? [candidate] : []
  })
}

export function createFeaturedMatchSource(
  { primary, fallback, clock = Date.now }: FeaturedMatchSourceDependencies,
  {
    cacheTtlMs = 5 * 60 * 1000,
    partialCacheTtlMs = 60 * 1000,
    concurrency = 5,
    deadlineMs = 14_000,
    fallbackDeadlineMs = 10_000,
    inspectionDeadlineMs = 3_000,
  }: FeaturedMatchSourceOptions = {},
) {
  const concurrencyLimit = Math.min(Math.max(Math.floor(concurrency), 1), 12)
  let cache: { expiresAt: number; result: FeaturedMatchSourceResult } | null = null
  let inFlight: Promise<FeaturedMatchSourceResult> | null = null

  const loadProvider = async (
    provider: FeaturedScheduleProvider,
    now: Date,
    isFallback: boolean,
  ): Promise<FeaturedMatchSourceResult> => {
    const controller = new AbortController()
    let deadlineReached = false
    const providerDeadlineMs = provider.kind === "sportsdb" ? fallbackDeadlineMs : deadlineMs
    const deadline = setTimeout(() => {
      deadlineReached = true
      controller.abort()
    }, Math.max(Math.floor(providerDeadlineMs), 1))
    const window = {
      from: formatOddsApiTimestamp(new Date(
        now.getTime() - (provider.kind === "odds" ? ODDS_EVENT_LOOKBACK_MS : 0),
      )),
      to: formatOddsApiTimestamp(new Date(now.getTime() + 30 * DAY_MS)),
    }
    let sportsPayload: unknown
    try {
      sportsPayload = await withAbort(provider.listSports(window, controller.signal), controller.signal)
    } catch {
      clearTimeout(deadline)
      return {
        candidates: [],
        coverage: {
          source: provider.name,
          complete: false,
          fallback: isFallback,
          deadlineReached,
          competitionsDiscovered: 0,
          competitionsQueried: 0,
          competitionsLoaded: 0,
          failedCompetitions: ["schedule_discovery"],
          unqueriedCompetitions: [],
          eventsNormalized: 0,
          windowDays: 30,
          selectionScope: "observed_events",
          limitation: provider.limitation,
          failureReason: deadlineReached ? "deadline" : "schedule_discovery_failed",
        },
      }
    }

    if (!Array.isArray(sportsPayload)) {
      clearTimeout(deadline)
      return {
        candidates: [],
        coverage: {
          source: provider.name,
          complete: false,
          fallback: isFallback,
          deadlineReached: false,
          competitionsDiscovered: 0,
          competitionsQueried: 0,
          competitionsLoaded: 0,
          failedCompetitions: ["schedule_discovery"],
          unqueriedCompetitions: [],
          eventsNormalized: 0,
          windowDays: 30,
          selectionScope: "observed_events",
          limitation: provider.limitation,
          failureReason: "invalid_schedule_response",
        },
      }
    }

    const discoveredSports = activeSports(sportsPayload)
    const sports = provider.kind === "odds"
      ? discoveredSports.filter((sport) => sportRegistry.canFeature({
          sport: sport.group,
          sportKey: sport.key,
          tournament: sport.title,
        }))
      : discoveredSports
    const failedCompetitions: string[] = []
    const candidates: FeaturedMatchCandidate[] = []
    let competitionsLoaded = 0
    let competitionsQueried = 0

    let nextSportIndex = 0
    try {
      await Promise.all(Array.from({ length: Math.min(concurrencyLimit, sports.length) }, async () => {
        while (!controller.signal.aborted && nextSportIndex < sports.length) {
          const sport = sports[nextSportIndex++]
          competitionsQueried += 1
          try {
            const events = await withAbort(provider.listEvents(sport, window, controller.signal), controller.signal)
            candidates.push(...normalizeProviderEvents(provider, events, sport))
            competitionsLoaded += 1
          } catch {
            failedCompetitions.push(sport.key)
          }
        }
      }))
    } finally {
      clearTimeout(deadline)
    }
    const unqueriedCompetitions = sports.slice(nextSportIndex).map((sport) => sport.key)

    const deduplicated = [...new Map(candidates.map((candidate) => [candidate.id, candidate])).values()]
    return {
      candidates: deduplicated,
      coverage: {
        source: provider.name,
        complete: provider.completeByDesign && !deadlineReached && failedCompetitions.length === 0 && unqueriedCompetitions.length === 0,
        fallback: isFallback,
        deadlineReached,
        competitionsDiscovered: sports.length,
        competitionsQueried,
        competitionsLoaded,
        failedCompetitions: failedCompetitions.sort(),
        unqueriedCompetitions,
        eventsNormalized: deduplicated.length,
        windowDays: 30,
        selectionScope: provider.completeByDesign && !deadlineReached && failedCompetitions.length === 0 && unqueriedCompetitions.length === 0
          ? "complete_schedule"
          : "observed_events",
        limitation: provider.limitation,
      },
    }
  }

  const mergeObservedCandidates = (
    primaryCandidates: FeaturedMatchCandidate[],
    fallbackCandidates: FeaturedMatchCandidate[],
  ): FeaturedMatchCandidate[] => {
    const merged = new Map<string, FeaturedMatchCandidate>()
    for (const candidate of [...primaryCandidates, ...fallbackCandidates]) {
      const identity = [
        candidate.sport,
        candidate.home,
        candidate.away,
      ].map((part) => part.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en"))
      identity.push(String(Math.floor(Date.parse(candidate.startTime) / 60_000)))
      const identityKey = identity.join("|")
      const existing = merged.get(identityKey)
      if (!existing) {
        merged.set(identityKey, candidate)
      } else if (!existing.stage && candidate.stage) {
        merged.set(identityKey, { ...existing, stage: candidate.stage })
      }
    }
    return [...merged.values()]
  }

  const loadFresh = async (now: Date): Promise<FeaturedMatchSourceResult> => {
    const primaryResult = await loadProvider(primary, now, false)
    if (primaryResult.coverage.complete) return primaryResult
    const fallbackResult = await loadProvider(fallback, now, true)
    const candidates = mergeObservedCandidates(primaryResult.candidates, fallbackResult.candidates)
    const limitations = [
      "The primary 30-day schedule was incomplete; ranking is limited to events actually observed.",
      fallbackResult.coverage.limitation,
    ].filter(Boolean).join(" ")
    return {
      candidates,
      coverage: {
        ...fallbackResult.coverage,
        complete: false,
        selectionScope: "observed_events",
        eventsNormalized: candidates.length,
        limitation: limitations,
        primary: primaryResult.coverage,
      },
    }
  }

  return {
    load(now = new Date()): Promise<FeaturedMatchSourceResult> {
      const currentTime = clock()
      if (cache && cache.expiresAt > currentTime) return Promise.resolve(cache.result)
      if (inFlight) return inFlight

      const pending = loadFresh(now)
        .then((result) => {
          const ttl = result.coverage.complete
            ? cacheTtlMs
            : Math.min(cacheTtlMs, partialCacheTtlMs)
          cache = { expiresAt: clock() + Math.max(ttl, 1), result }
          return result
        })
        .finally(() => {
          if (inFlight === pending) inFlight = null
        })
      inFlight = pending
      return pending
    },
    async inspect(candidate: FeaturedMatchCandidate, now = new Date()): Promise<FeaturedMatchInspection> {
      const start = Date.parse(candidate.startTime)
      if (
        !primary.inspectEvent
        || !candidate.scheduleKey
        || !Number.isFinite(start)
        || start > now.getTime()
      ) {
        return { candidate, completion: "unknown", checked: false }
      }

      const controller = new AbortController()
      const deadline = setTimeout(() => controller.abort(), Math.max(Math.floor(inspectionDeadlineMs), 1))
      try {
        const payload = await withAbort(primary.inspectEvent(candidate, controller.signal), controller.signal)
        if (!Array.isArray(payload)) return { candidate, completion: "unknown", checked: true }
        const event = payload.find((value) => {
          if (!value || typeof value !== "object") return false
          return (value as Record<string, unknown>).id === candidate.id
        })
        if (!event || typeof event !== "object") return { candidate, completion: "unknown", checked: true }
        const record = event as Record<string, unknown>
        const commenceTime = typeof record.commence_time === "string" && Number.isFinite(Date.parse(record.commence_time))
          ? new Date(Date.parse(record.commence_time)).toISOString()
          : candidate.startTime
        if (record.completed === true) {
          return {
            candidate: { ...candidate, startTime: commenceTime, status: "completed" },
            completion: "completed",
            checked: true,
          }
        }
        if (record.completed === false) {
          return {
            candidate: { ...candidate, startTime: commenceTime },
            completion: "not_completed",
            checked: true,
          }
        }
        return { candidate, completion: "unknown", checked: true }
      } catch {
        return { candidate, completion: "unknown", checked: true }
      } finally {
        clearTimeout(deadline)
      }
    },
  }
}

function collectApiKeys(prefix: string): string[] {
  const keys: string[] = []
  for (let index = 1; index <= 10; index += 1) {
    const value = process.env[index === 1 ? prefix : `${prefix}_${index}`]?.trim()
    if (value) keys.push(value)
  }
  return keys
}

async function fetchJsonWithKeyRotation(
  keys: string[],
  buildUrl: (key: string) => string,
  signal: AbortSignal,
): Promise<unknown> {
  if (keys.length === 0) throw new Error("Featured schedule provider is not configured")
  let lastError: unknown = new Error("Featured schedule request failed")
  const transientStatuses = new Set([408, 425, 500, 502, 503, 504])
  const delay = (milliseconds: number) => withAbort(
    new Promise<void>((resolve) => setTimeout(resolve, milliseconds)),
    signal,
  )

  keyLoop:
  for (const key of keys) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal.aborted) throw Object.assign(new Error("Featured source deadline reached"), { name: "AbortError" })
      let response: Response
      try {
        response = await fetch(buildUrl(key), { cache: "no-store", signal })
      } catch (error) {
        if (signal.aborted) throw error
        lastError = error
        if (attempt === 0) {
          await delay(125)
          continue
        }
        throw lastError
      }
      if (response.ok) return await response.json()
      lastError = new Error(`Featured schedule request failed with status ${response.status}`)
      if ([401, 403, 429].includes(response.status)) continue keyLoop
      if (attempt === 0 && transientStatuses.has(response.status)) {
        await delay(125)
        continue
      }
      throw lastError
    }
  }
  throw lastError
}

function createOddsApiScheduleProvider(): FeaturedScheduleProvider {
  return {
    kind: "odds",
    name: "The Odds API",
    completeByDesign: true,
    listSports: async (_window, signal) => fetchJsonWithKeyRotation(
      collectApiKeys("ODDS_API_KEY"),
      (key) => `https://api.the-odds-api.com/v4/sports/?apiKey=${encodeURIComponent(key)}`,
      signal,
    ),
    listEvents: async (sport, window, signal) => fetchJsonWithKeyRotation(
      collectApiKeys("ODDS_API_KEY"),
      (key) => `https://api.the-odds-api.com/v4/sports/${encodeURIComponent(sport.key)}/events?apiKey=${encodeURIComponent(key)}&dateFormat=iso&commenceTimeFrom=${encodeURIComponent(window.from)}&commenceTimeTo=${encodeURIComponent(window.to)}`,
      signal,
    ),
    inspectEvent: async (candidate, signal) => {
      if (!candidate.scheduleKey) return []
      return fetchJsonWithKeyRotation(
        collectApiKeys("ODDS_API_KEY"),
        (key) => `https://api.the-odds-api.com/v4/sports/${encodeURIComponent(candidate.scheduleKey!)}/scores/?apiKey=${encodeURIComponent(key)}&daysFrom=3&dateFormat=iso&eventIds=${encodeURIComponent(candidate.id)}`,
        signal,
      )
    },
  }
}

function utcDatesForWindow(window: Readonly<{ from: string; to: string }>): string[] {
  const start = Date.parse(window.from)
  const end = Date.parse(window.to)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return []
  const dates: string[] = []
  for (let cursor = start; cursor <= end; cursor += DAY_MS) dates.push(new Date(cursor).toISOString().slice(0, 10))
  return [...new Set(dates)]
}

function createTheSportsDbFallbackProvider(): FeaturedScheduleProvider {
  return {
    kind: "sportsdb",
    name: "TheSportsDB",
    completeByDesign: false,
    limitation: "Fallback schedule pages are bounded; full cross-sport coverage is not guaranteed.",
    listSports: async (window) => utcDatesForWindow(window).map((date) => ({
      active: true,
      group: "All sports",
      has_outrights: false,
      key: date,
      title: date,
    })),
    listEvents: async (date, _window, signal) => {
      const response = await fetch(
        theSportsDbV1Url(`/eventsday.php?d=${encodeURIComponent(date.key)}`),
        { cache: "no-store", signal },
      )
      if (!response.ok) throw new Error(`TheSportsDB fallback failed with status ${response.status}`)
      const payload = await response.json() as { events?: unknown[] | null }
      return Array.isArray(payload.events) ? payload.events : []
    },
  }
}

export const featuredMatchSource = createFeaturedMatchSource({
  primary: createOddsApiScheduleProvider(),
  fallback: createTheSportsDbFallbackProvider(),
})
