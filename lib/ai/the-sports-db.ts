type UnknownRecord = Record<string, unknown>

const BASE_URL = "https://www.thesportsdb.com/api/v1/json/3"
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
  return Boolean(first && second && (first === second || first.includes(second) || second.includes(first)))
}

async function loadSnapshot(name: string): Promise<TheSportsDbTeamSnapshot | null> {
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
        signal: AbortSignal.timeout(remaining),
      })
    }

    const searchResponse = await request(`${BASE_URL}/searchteams.php?t=${encodeURIComponent(name)}`)
    if (!searchResponse?.ok) return null
    const searchData = asRecord(await searchResponse.json())
    const teams = Array.isArray(searchData.teams) ? searchData.teams.map(asRecord) : []
    const selected = teams.find((team) => sameTeam(team.strTeam, name)) ?? teams[0]
    const id = typeof selected?.idTeam === "string" ? selected.idTeam : ""
    const teamName = typeof selected?.strTeam === "string" ? selected.strTeam : name
    if (!id) return null

    const eventsResponse = await request(`${BASE_URL}/eventslast.php?id=${encodeURIComponent(id)}`)
    const eventsData = eventsResponse?.ok ? asRecord(await eventsResponse.json()) : {}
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
    }
  } catch {
    return null
  }
}

/**
 * Shares TheSportsDB's team lookup and recent-results chain across the
 * statistical forecast and supplemental team context. The cache is factual
 * provider data only; no prediction result is cached here.
 */
export async function getTheSportsDbTeamSnapshot(name: string): Promise<TheSportsDbTeamSnapshot | null> {
  const cacheKey = normalized(name)
  if (!cacheKey) return null
  const cached = cache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  const inFlight = loads.get(cacheKey)
  if (inFlight) return inFlight

  const load = loadSnapshot(name)
  loads.set(cacheKey, load)
  try {
    const value = await load
    // Do not keep a transient provider outage as a five-minute negative
    // result. Concurrent callers still share the in-flight request above.
    if (value) cache.set(cacheKey, { expiresAt: Date.now() + cacheTtlMs, value })
    return value
  } finally {
    loads.delete(cacheKey)
  }
}
