type UnknownRecord = Record<string, unknown>

function theSportsDbApiKey(): string {
  const configured = process.env.THESPORTSDB_API_KEY?.trim()
  if (configured && /^[a-z0-9_-]+$/iu.test(configured) && !(process.env.NODE_ENV === "production" && configured === "123")) {
    return configured
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("thesportsdb_production_credential_required")
  }
  return "123"
}

/** Official v1 endpoint builder. The public development key is never used in production. */
export function theSportsDbV1Url(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`
  return `https://www.thesportsdb.com/api/v1/json/${encodeURIComponent(theSportsDbApiKey())}${normalizedPath}`
}
const requestTimeoutMs = Math.min(
  Math.max(Number(process.env.CARRY_STAT_MODEL_TIMEOUT_MS) || 9_000, 2_000),
  20_000,
)
const cacheTtlMs = 5 * 60_000

export interface TheSportsDbTeamSnapshot {
  team: {
    id: string
    name: string
    sport?: string
    league?: string
    logo?: string | null
  }
  recentEvents: UnknownRecord[]
  nextEvents: UnknownRecord[]
}

const cache = new Map<string, { expiresAt: number; value: TheSportsDbTeamSnapshot }>()
const loads = new Map<string, Promise<TheSportsDbTeamSnapshot | null>>()

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {}
}

function normalized(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function sameTeam(left: unknown, right: unknown): boolean {
  const first = normalized(left)
  const second = normalized(right)
  return Boolean(first && second && first === second)
}

async function loadSnapshot(name: string, signal?: AbortSignal): Promise<TheSportsDbTeamSnapshot | null> {
  try {
    // A snapshot requires a team search followed by its history. Treat the
    // configured statistical-model timeout as one end-to-end budget, rather
    // than waiting it once for each sequential request.
    const deadline = Date.now() + requestTimeoutMs
    const remainingMs = () => deadline - Date.now()
    const request = async (url: string) => {
      const remaining = remainingMs()
      if (remaining <= 0) return null
      return fetch(url, {
        cache: "no-store",
        signal: AbortSignal.any([
          ...(signal ? [signal] : []),
          AbortSignal.timeout(remaining),
        ]),
      })
    }

    const searchResponse = await request(theSportsDbV1Url(`/searchteams.php?t=${encodeURIComponent(name)}`))
    if (!searchResponse?.ok) return null
    const searchData = asRecord(await searchResponse.json())
    const teams = Array.isArray(searchData.teams) ? searchData.teams.map(asRecord) : []
    const matchingTeams = teams.filter((team) => sameTeam(team.strTeam, name))
    // Search endpoints may return similarly named clubs. No exact unique
    // identity means no usable statistical history.
    if (matchingTeams.length !== 1) return null
    const selected = matchingTeams[0]
    const id = typeof selected?.idTeam === "string" ? selected.idTeam : ""
    const teamName = typeof selected?.strTeam === "string" ? selected.strTeam : name
    if (!id) return null

    const [eventsResponse, nextEventsResponse] = await Promise.all([
      request(theSportsDbV1Url(`/eventslast.php?id=${encodeURIComponent(id)}`)),
      request(theSportsDbV1Url(`/eventsnext.php?id=${encodeURIComponent(id)}`)),
    ])
    const eventsData = eventsResponse?.ok ? asRecord(await eventsResponse.json()) : {}
    const nextEventsData = nextEventsResponse?.ok ? asRecord(await nextEventsResponse.json()) : {}
    return {
      team: {
        id,
        name: teamName,
        ...(typeof selected?.strSport === "string" ? { sport: selected.strSport } : {}),
        ...(typeof selected?.strLeague === "string" ? { league: selected.strLeague } : {}),
        logo: typeof selected?.strBadge === "string" && selected.strBadge.trim()
          ? selected.strBadge.trim()
          : typeof selected?.strLogo === "string" && selected.strLogo.trim()
            ? selected.strLogo.trim()
            : null,
      },
      recentEvents: Array.isArray(eventsData.results) ? eventsData.results.map(asRecord) : [],
      nextEvents: Array.isArray(nextEventsData.events) ? nextEventsData.events.map(asRecord) : [],
    }
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error
    return null
  }
}

/**
 * Shares TheSportsDB's team lookup and recent-results chain across the
 * statistical forecast and supplemental team context. The cache is factual
 * provider data only; no prediction result is cached here.
 */
export async function getTheSportsDbTeamSnapshot(
  name: string,
  options: { signal?: AbortSignal } = {},
): Promise<TheSportsDbTeamSnapshot | null> {
  const cacheKey = normalized(name)
  if (!cacheKey) return null
  const cached = cache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  const inFlight = options.signal ? undefined : loads.get(cacheKey)
  if (inFlight) return inFlight

  const load = loadSnapshot(name, options.signal)
  if (!options.signal) loads.set(cacheKey, load)
  try {
    const value = await load
    // Do not keep a transient provider outage as a five-minute negative
    // result. Concurrent callers still share the in-flight request above.
    if (value) cache.set(cacheKey, { expiresAt: Date.now() + cacheTtlMs, value })
    return value
  } finally {
    if (!options.signal) loads.delete(cacheKey)
  }
}
