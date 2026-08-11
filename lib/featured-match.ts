import type { Lang } from "./preferences"

const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
const FEATURED_WINDOW_MS = 30 * DAY_MS

export interface FeaturedMatchCandidate {
  id: string
  sport: string
  tournament: string
  stage: string | null
  home: string
  away: string
  startTime: string
  status: string | null
  scheduleKey?: string
}
export function canAnalyzeFeaturedMatch(
  candidate: FeaturedMatchCandidate,
): boolean {
  return typeof candidate.scheduleKey === "string" && candidate.scheduleKey.trim().length > 0
}



export interface FeaturedSportDescriptor {
  group: string
  key: string
  title: string
}

type UnknownRecord = Record<string, unknown>

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {}
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null
}

function normalizedTimestamp(event: UnknownRecord): string | null {
  const timestamp = stringValue(event.strTimestamp)
  if (timestamp) return /(?:Z|[+-]\d{2}:?\d{2})$/u.test(timestamp) ? timestamp : `${timestamp}Z`
  const date = stringValue(event.dateEvent)
  if (!date) return null
  const time = stringValue(event.strTime)?.slice(0, 8) ?? "00:00:00"
  return `${date}T${time}Z`
}

function theSportsDbScheduleKey(sport: string, tournament: string): string | null {
  const normalizedSport = sport.toLocaleLowerCase("en")
  const normalizedTournament = tournament.toLocaleLowerCase("en")
  if (normalizedSport === "soccer" || normalizedSport === "football") return "sportsdb_soccer"
  if (normalizedSport === "basketball") return "basketball_sportsdb"
  if (normalizedSport === "ice hockey" || normalizedSport === "hockey") return "icehockey_sportsdb"
  if (normalizedSport === "baseball") return "baseball_sportsdb"
  if (normalizedSport === "american football") {
    if (!/\bnfl\b/u.test(normalizedTournament)) return null
    return /pre[ -]?season/u.test(normalizedTournament)
      ? "americanfootball_nfl_preseason"
      : "americanfootball_nfl"
  }
  if (normalizedSport === "cricket") {
    if (/\bt20\b|twenty20|big bash|\bipl\b|the hundred|caribbean premier league/u.test(normalizedTournament)) return "cricket_t20_sportsdb"
    if (/\bodi\b|one[ -]?day|cricket world cup/u.test(normalizedTournament)) return "cricket_odi_sportsdb"
    if (/\btest\b|the ashes|border[ -]?gavaskar/u.test(normalizedTournament)) return "cricket_test_sportsdb"
    return null
  }
  if (normalizedSport.startsWith("rugby")) return "rugby_sportsdb"
  if (normalizedSport === "volleyball") return "volleyball_sportsdb"
  if (normalizedSport === "handball") return "handball_sportsdb"
  return null
}

export function normalizeTheSportsDbFeaturedEvent(value: unknown): FeaturedMatchCandidate | null {
  const event = asRecord(value)
  const id = stringValue(event.idEvent)
  const sport = stringValue(event.strSport)
  const tournament = stringValue(event.strLeague)
  const home = stringValue(event.strHomeTeam)
  const away = stringValue(event.strAwayTeam)
  const startTime = normalizedTimestamp(event)
  if (!id || !sport || !tournament || !home || !away || !startTime || !Number.isFinite(Date.parse(startTime))) return null
  const scheduleKey = theSportsDbScheduleKey(sport, tournament)
  return {
    id,
    sport,
    tournament,
    stage: stringValue(event.strRound) ?? stringValue(event.intRound),
    home,
    away,
    startTime,
    status: stringValue(event.strStatus),
    ...(scheduleKey ? { scheduleKey } : {}),
  }
}

export function normalizeOddsApiFeaturedEvent(
  value: unknown,
  sport: FeaturedSportDescriptor,
): FeaturedMatchCandidate | null {
  const event = asRecord(value)
  const id = stringValue(event.id)
  const home = stringValue(event.home_team)
  const away = stringValue(event.away_team)
  const timestamp = stringValue(event.commence_time)
  const parsedTimestamp = timestamp ? Date.parse(timestamp) : Number.NaN
  if (!id || !home || !away || !Number.isFinite(parsedTimestamp)) return null

  return {
    id,
    sport: sport.group,
    tournament: stringValue(event.sport_title) ?? sport.title,
    stage: null,
    home,
    away,
    startTime: new Date(parsedTimestamp).toISOString(),
    status: null,
    scheduleKey: sport.key,
  }
}

export function featuredMatchQueryDates(localDate: string): string[] {
  const start = Date.parse(`${localDate}T12:00:00Z`)
  if (!Number.isFinite(start)) return []
  return Array.from({ length: 31 }, (_, day) => new Date(start + day * DAY_MS).toISOString().slice(0, 10))
}

const TERMINAL_STATUS = /^(?:FT|AET|PEN|AWD|WO)$|finished|completed|\bfinal\b|ended|closed|cancel|postpon|abandon|awarded/iu
const LIVE_STATUS = /^(?:LIVE|1H|HT|2H|ET|OT|Q[1-4]|P[1-3]|S[1-5])$|in[ -]?progress|underway|playing|halftime|half[ -]?time/iu

function expectedDurationMs(candidate: FeaturedMatchCandidate): number {
  const descriptor = `${candidate.sport} ${candidate.tournament}`
  if (/cricket/iu.test(descriptor)) {
    if (/\btest\b/iu.test(descriptor)) return 5 * DAY_MS + 4 * HOUR_MS
    if (/first[ -]?class/iu.test(descriptor)) return 4 * DAY_MS
    if (/\bodi\b|one[ -]?day/iu.test(descriptor)) return 12 * HOUR_MS
    return 8 * HOUR_MS
  }
  if (/tennis/iu.test(descriptor)) return 8 * HOUR_MS
  if (/baseball/iu.test(descriptor)) return 7 * HOUR_MS
  if (/motorsport|formula|nascar|indycar/iu.test(descriptor)) return 6 * HOUR_MS
  if (/american football|basketball|ice hockey|hockey/iu.test(descriptor)) return 5 * HOUR_MS
  if (/football|soccer|rugby/iu.test(descriptor)) return 4 * HOUR_MS
  return 6 * HOUR_MS
}

function maximumLiveDurationMs(candidate: FeaturedMatchCandidate): number {
  return expectedDurationMs(candidate) + (/cricket|tennis|baseball/iu.test(candidate.sport) ? 4 * HOUR_MS : 2 * HOUR_MS)
}

export function featuredMatchExpiresAt(candidate: FeaturedMatchCandidate): number {
  const start = Date.parse(candidate.startTime)
  if (!Number.isFinite(start)) return Number.NaN
  const duration = LIVE_STATUS.test(candidate.status ?? "")
    ? maximumLiveDurationMs(candidate)
    : expectedDurationMs(candidate)
  return start + duration
}

function participantProminence(name: string): number {
  const normalized = name
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")

  if (/(?:real madrid|barcelona|manchester (?:united|city)|liverpool|arsenal|chelsea|bayern|paris saint[- ]germain|\bpsg\b|juventus|inter milan|ac milan|los angeles lakers|boston celtics|golden state warriors|new york yankees|los angeles dodgers|kansas city chiefs|novak djokovic|carlos alcaraz|jannik sinner|aryna sabalenka|iga swiatek|coco gauff)/iu.test(normalized)) return 36
  if (/(?:argentina|brazil|france|spain|germany|england|portugal|italy|netherlands|united states|\busa\b|mexico|japan|australia|india|new zealand|south africa|ferrari|mercedes|red bull racing)/iu.test(normalized)) return 24
  if (/(?:tottenham|atletico madrid|borussia dortmund|napoli|roma|miami heat|new york knicks|dallas cowboys|philadelphia eagles|toronto maple leafs|montreal canadiens)/iu.test(normalized)) return 16
  return 0
}

function prestigeScore(candidate: FeaturedMatchCandidate): number {
  const tournament = candidate.tournament.toLocaleLowerCase("en")
  const stage = (candidate.stage ?? "").toLocaleLowerCase("en")
  let score = 20
  if (/world cup|world championship|olympic/iu.test(tournament)) score += 110
  else if (/champions league|copa libertadores|super bowl|nba finals|stanley cup|grand slam|wimbledon|roland garros|french open|us open|australian open/iu.test(tournament)) score += 95
  else if (/uefa euro|copa america|nations league|premier league|la liga|bundesliga|serie a|nfl|nba|wnba|nhl|mlb|formula 1|ufc|bellator|atp|wta/iu.test(tournament)) score += 65

  const stageText = `${tournament} ${stage}`
  if (/\bfinal\b|super bowl/iu.test(stageText)) score += 90
  else if (/semi[ -]?final|conference championship/iu.test(stageText)) score += 55
  else if (/quarter[ -]?final|round of 8|playoff|knockout/iu.test(stageText)) score += 30

  const homeProminence = participantProminence(candidate.home)
  const awayProminence = participantProminence(candidate.away)
  score += homeProminence + awayProminence
  if (homeProminence > 0 && awayProminence > 0) score += 18
  return score
}

export function selectFeaturedMatch(
  candidates: FeaturedMatchCandidate[],
  now = new Date(),
): FeaturedMatchCandidate | null {
  const nowMs = now.getTime()
  const windowEnd = nowMs + FEATURED_WINDOW_MS
  return candidates
    .filter((candidate) => {
      const start = Date.parse(candidate.startTime)
      if (!Number.isFinite(start) || start > windowEnd) return false
      if (!candidate.home.trim() || !candidate.away.trim() || candidate.home === candidate.away) return false
      if (TERMINAL_STATUS.test(candidate.status ?? "")) return false
      if (LIVE_STATUS.test(candidate.status ?? "")) return nowMs <= featuredMatchExpiresAt(candidate)
      return start >= nowMs || nowMs <= featuredMatchExpiresAt(candidate)
    })
    .sort((left, right) => {
      const scoreDifference = prestigeScore(right) - prestigeScore(left)
      if (scoreDifference !== 0) return scoreDifference
      return Date.parse(left.startTime) - Date.parse(right.startTime)
    })[0] ?? null
}

const RUSSIAN_FEATURED_MATCH_NAMES = new Map<string, string>([
  ["fifa world cup", "Чемпионат мира"],
  ["fifa club world cup", "Клубный чемпионат мира"],
  ["fiba world cup", "Чемпионат мира ФИБА"],
  ["uefa euro", "Чемпионат Европы"],
  ["uefa european championship", "Чемпионат Европы"],
  ["copa america", "Кубок Америки"],
  ["final", "финал"],
  ["semi-final", "полуфинал"],
  ["semifinal", "полуфинал"],
  ["quarter-final", "четвертьфинал"],
  ["quarterfinal", "четвертьфинал"],
  ["argentina", "Аргентина"],
  ["australia", "Австралия"],
  ["belgium", "Бельгия"],
  ["brazil", "Бразилия"],
  ["canada", "Канада"],
  ["china", "Китай"],
  ["colombia", "Колумбия"],
  ["croatia", "Хорватия"],
  ["denmark", "Дания"],
  ["england", "Англия"],
  ["france", "Франция"],
  ["germany", "Германия"],
  ["india", "Индия"],
  ["italy", "Италия"],
  ["japan", "Япония"],
  ["kazakhstan", "Казахстан"],
  ["mexico", "Мексика"],
  ["morocco", "Марокко"],
  ["netherlands", "Нидерланды"],
  ["new zealand", "Новая Зеландия"],
  ["norway", "Норвегия"],
  ["poland", "Польша"],
  ["portugal", "Португалия"],
  ["qatar", "Катар"],
  ["russia", "Россия"],
  ["saudi arabia", "Саудовская Аравия"],
  ["scotland", "Шотландия"],
  ["senegal", "Сенегал"],
  ["serbia", "Сербия"],
  ["south africa", "Южная Африка"],
  ["south korea", "Южная Корея"],
  ["spain", "Испания"],
  ["sweden", "Швеция"],
  ["switzerland", "Швейцария"],
  ["turkey", "Турция"],
  ["ukraine", "Украина"],
  ["united states", "США"],
  ["usa", "США"],
  ["uruguay", "Уругвай"],
  ["wales", "Уэльс"],
])

function localizeFeaturedMatchName(value: string, locale: Lang): string {
  if (locale !== "ru") return value
  return RUSSIAN_FEATURED_MATCH_NAMES.get(value.toLocaleLowerCase("en")) ?? value
}

export function buildFeaturedMatchCopy(candidate: FeaturedMatchCandidate, locale: Lang, localStart: string) {
  const tournamentName = localizeFeaturedMatchName(candidate.tournament, locale)
  const stageName = candidate.stage ? localizeFeaturedMatchName(candidate.stage, locale) : null
  const tournament = stageName ? `${tournamentName}, ${stageName}` : tournamentName
  const home = localizeFeaturedMatchName(candidate.home, locale)
  const away = localizeFeaturedMatchName(candidate.away, locale)
  const copy: Record<Lang, { label: string; prompt: string }> = {
    ru: {
      label: `Кто выиграет «${tournament}»: ${home} — ${away}?`,
      prompt: `Кто выиграет «${tournament}»: ${home} или ${away}? Матч начнётся ${localStart}.`,
    },
    en: {
      label: `Who wins “${tournament}”: ${home} vs ${away}?`,
      prompt: `Who wins “${tournament}”: ${home} or ${away}? Kickoff is ${localStart}.`,
    },
    es: {
      label: `¿Quién gana “${tournament}”: ${home} vs ${away}?`,
      prompt: `¿Quién gana “${tournament}”: ${home} o ${away}? El partido empieza ${localStart}.`,
    },
    de: {
      label: `Wer gewinnt „${tournament}“: ${home} gegen ${away}?`,
      prompt: `Wer gewinnt „${tournament}“: ${home} oder ${away}? Beginn: ${localStart}.`,
    },
    fr: {
      label: `Qui gagne « ${tournament} » : ${home} – ${away} ?`,
      prompt: `Qui gagne « ${tournament} » : ${home} ou ${away} ? Début : ${localStart}.`,
    },
    pt: {
      label: `Quem vence “${tournament}”: ${home} x ${away}?`,
      prompt: `Quem vence “${tournament}”: ${home} ou ${away}? Início: ${localStart}.`,
    },
    tr: {
      label: `“${tournament}” maçını kim kazanır: ${home} - ${away}?`,
      prompt: `“${tournament}” maçını kim kazanır: ${home} mi ${away} mı? Başlangıç: ${localStart}.`,
    },
  }
  return copy[locale]
}
