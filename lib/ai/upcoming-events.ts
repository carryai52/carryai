export interface UpcomingSport {
  key: string
  title: string
  group: string
}

export interface UpcomingEvent {
  id: string
  sportKey: string
  sport: string
  tournament: string
  startTime: string
  home: string
  away: string
}

interface NormalizeUpcomingOptions {
  now: Date
  daysAhead: number
  teamFilter?: string
}

export function formatOddsApiTimestamp(value: Date): string {
  if (!Number.isFinite(value.getTime())) throw new Error("Invalid Odds API timestamp")
  return value.toISOString().replace(/\.\d{3}Z$/u, "Z")
}

function searchText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

export function normalizeUpcomingEvents(
  rows: unknown,
  sport: UpcomingSport,
  options: NormalizeUpcomingOptions,
): UpcomingEvent[] {
  if (!Array.isArray(rows)) return []
  const start = options.now.getTime()
  const end = start + Math.min(Math.max(options.daysAhead, 1), 30) * 86_400_000
  const filter = searchText(options.teamFilter)

  return rows.flatMap((row): UpcomingEvent[] => {
    if (!row || typeof row !== "object") return []
    const item = row as Record<string, unknown>
    const time = typeof item.commence_time === "string" ? Date.parse(item.commence_time) : Number.NaN
    const home = typeof item.home_team === "string" ? item.home_team : ""
    const away = typeof item.away_team === "string" ? item.away_team : ""
    if (!Number.isFinite(time) || time < start || time > end || !home || !away) return []
    if (filter && !searchText(home).includes(filter) && !searchText(away).includes(filter)) return []
    return [{
      id: typeof item.id === "string" ? item.id : `${sport.key}:${item.commence_time}:${home}:${away}`,
      sportKey: sport.key,
      sport: sport.group,
      tournament: sport.title,
      startTime: new Date(time).toISOString(),
      home,
      away,
    }]
  }).sort((left, right) => Date.parse(left.startTime) - Date.parse(right.startTime))
}
