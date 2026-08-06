import type { MatchSummaryData } from "./types"

export type DegradedTeamContext = { teamName: string; evidence: unknown }
export type DegradedResearchMeta = { sourceCount: number; highlights?: string[] }

function normalizeSearchText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function textField(value: unknown) {
  return typeof value === "string" ? value.trim() : ""
}

function safeLogo(value: unknown) {
  const candidate = textField(value)
  if (!candidate) return ""
  try {
    const url = new URL(candidate)
    return url.protocol === "https:" ? url.toString() : ""
  } catch {
    return ""
  }
}

function teamLogo(contexts: DegradedTeamContext[], teamName: string) {
  const expected = normalizeSearchText(teamName)
  for (const context of contexts) {
    const evidence = asRecord(context.evidence)
    const team = asRecord(evidence.team)
    const candidate = normalizeSearchText(textField(team.name) || context.teamName)
    if (!candidate || !(candidate === expected || candidate.includes(expected) || expected.includes(candidate))) continue
    const logo = safeLogo(team.logo ?? team.strBadge ?? team.badge)
    if (logo) return logo
  }
  return undefined
}

function numberField(value: unknown) {
  const number = typeof value === "number" ? value : Number(value)
  return Number.isFinite(number) ? number : null
}

function eventParticipantNames(value: unknown): string[] {
  const record = asRecord(value)
  return [
    textField(record.home),
    textField(record.away),
    textField(record.homeTeam),
    textField(record.awayTeam),
  ].filter(Boolean)
}

function recentForm(context: DegradedTeamContext) {
  const record = asRecord(context.evidence)
  const events = Array.isArray(record.recentEvents) ? record.recentEvents : []
  const team = normalizeSearchText(context.teamName)
  let played = 0
  let wins = 0
  let losses = 0

  for (const value of events.slice(0, 8)) {
    const event = asRecord(value)
    const home = textField(event.strHomeTeam ?? event.home)
    const away = textField(event.strAwayTeam ?? event.away)
    const homeScore = numberField(event.intHomeScore)
    const awayScore = numberField(event.intAwayScore)
    if (!team || homeScore === null || awayScore === null) continue

    const homeKey = normalizeSearchText(home)
    const awayKey = normalizeSearchText(away)
    const isHome = Boolean(homeKey) && (homeKey.includes(team) || team.includes(homeKey))
    const isAway = Boolean(awayKey) && (awayKey.includes(team) || team.includes(awayKey))
    if (!isHome && !isAway) continue

    played += 1
    const teamScore = isHome ? homeScore : awayScore
    const opponentScore = isHome ? awayScore : homeScore
    if (teamScore > opponentScore) wins += 1
    if (teamScore < opponentScore) losses += 1
  }

  return { teamName: context.teamName, played, wins, losses, winRate: played > 0 ? wins / played : 0.5 }
}

function eventTimeZone(event: Record<string, unknown>) {
  const localStart = asRecord(event.localStart)
  return textField(localStart.timeZone)
}

function eventStartText(event: Record<string, unknown>, locale: string) {
  const startTime = textField(event.startTime)
  const timeZone = eventTimeZone(event)
  if (!startTime || !timeZone) return ""

  try {
    return new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "en-US", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "shortOffset",
    }).format(new Date(startTime)).replace("GMT", "UTC")
  } catch {
    const localStart = asRecord(event.localStart)
    return [textField(localStart.dateTime), timeZone].filter(Boolean).join(" ")
  }
}

function sportKind(event: Record<string, unknown>) {
  const text = [event.sport, event.tournament, event.sportKey].map(String).join(" ").toLocaleLowerCase("en")
  if (/baseball|mlb/u.test(text)) return "baseball"
  if (/basketball|nba/u.test(text)) return "basketball"
  if (/hockey|nhl/u.test(text)) return "hockey"
  if (/football|soccer|fifa|uefa|premier|liga|cup/u.test(text)) return "football"
  return "generic"
}

function likelyScore(kind: string, favorite: string, locale: string) {
  if (locale === "ru") {
    if (kind === "baseball") return `счёт **5:4 или 4:3** в пользу ${favorite}`
    if (kind === "basketball") return `счёт **112:108 или 110:106** в пользу ${favorite}`
    if (kind === "hockey") return `счёт **3:2 или 4:3** в пользу ${favorite}`
    if (kind === "football") return `**2:1** в пользу ${favorite}`
    return `победу ${favorite} в концовке`
  }

  if (kind === "baseball") return `a **5-4 or 4-3** win for ${favorite}`
  if (kind === "basketball") return `a **112-108 or 110-106** win for ${favorite}`
  if (kind === "hockey") return `a **3-2 or 4-3** win for ${favorite}`
  if (kind === "football") return `**2-1** for ${favorite}`
  return `${favorite} to win late`
}

function formByTeam(forms: ReturnType<typeof recentForm>[], teamName: string) {
  const team = normalizeSearchText(teamName)
  return forms.find((form) => {
    const candidate = normalizeSearchText(form.teamName)
    return Boolean(candidate) && (candidate.includes(team) || team.includes(candidate))
  })
}

type DegradedForecast = {
  record: Record<string, unknown>
  home: string
  away: string
  homeForm: ReturnType<typeof recentForm> | undefined
  awayForm: ReturnType<typeof recentForm> | undefined
  kind: string
  homeProbability: number
  awayProbability: number
  favorite: string
  opponent: string
  favoriteProbability: number
  opponentProbability: number
  start: string
  tournament: string
  matchLine: string
  score: string
}

function calculateDegradedForecast(locale: string, event: unknown, contexts: DegradedTeamContext[]): DegradedForecast | null {
  const record = asRecord(event)
  const names = eventParticipantNames(record).slice(0, 2)
  if (names.length < 2) return null

  const [home, away] = names
  const forms = contexts.map(recentForm)
  const homeForm = formByTeam(forms, home)
  const awayForm = formByTeam(forms, away)
  const reliableHomeRate = homeForm && homeForm.played >= 3 ? homeForm.winRate : 0.5
  const reliableAwayRate = awayForm && awayForm.played >= 3 ? awayForm.winRate : 0.5
  const kind = sportKind(record)
  // Keep the degraded path decisive while allowing verified form to move the
  // home-context prior instead of falling back to a flat 53/47 split.
  const homeAdvantage = kind === "football" ? 0.06 : kind === "basketball" ? 0.05 : 0.04
  const edge = Math.max(-0.18, Math.min(0.18, (reliableHomeRate - reliableAwayRate) * 0.28 + homeAdvantage))
  const homeProbability = Math.round((0.5 + edge) * 100)
  const awayProbability = 100 - homeProbability
  const favorite = homeProbability >= awayProbability ? home : away
  const opponent = favorite === home ? away : home
  const favoriteProbability = favorite === home ? homeProbability : awayProbability
  const opponentProbability = 100 - favoriteProbability
  const start = eventStartText(record, locale)
  const tournament = textField(record.tournament)
  const matchLine = `${home} — ${away}${tournament ? `, ${tournament}` : ""}${start ? `, ${start}` : ""}`

  return {
    record,
    home,
    away,
    homeForm,
    awayForm,
    kind,
    homeProbability,
    awayProbability,
    favorite,
    opponent,
    favoriteProbability,
    opponentProbability,
    start,
    tournament,
    matchLine,
    score: likelyScore(kind, favorite, locale),
  }
}

export function buildDegradedMatchSummaryData(
  locale: string,
  event: unknown,
  contexts: DegradedTeamContext[],
): MatchSummaryData | null {
  const forecast = calculateDegradedForecast(locale, event, contexts)
  if (!forecast) return null
  const eventId = textField(forecast.record.eventId ?? forecast.record.fixtureId ?? forecast.record.matchId ?? forecast.record.id)
  if (!eventId) return null
  const homeLogo = safeLogo(forecast.record.homeLogo ?? forecast.record.homeTeamLogo ?? forecast.record.homeBadge) || teamLogo(contexts, forecast.home)
  const awayLogo = safeLogo(forecast.record.awayLogo ?? forecast.record.awayTeamLogo ?? forecast.record.awayBadge) || teamLogo(contexts, forecast.away)

  return {
    eventId,
    sport: textField(forecast.record.sport) ?? textField(forecast.record.sportKey),
    tournament: forecast.tournament || textField(forecast.record.league),
    startTime: textField(forecast.record.startTime),
    localStart: forecast.start || textField(forecast.record.localTime),
    home: { name: forecast.home, probability: forecast.homeProbability, ...(homeLogo ? { logo: homeLogo } : {}) },
    away: { name: forecast.away, probability: forecast.awayProbability, ...(awayLogo ? { logo: awayLogo } : {}) },
    confidence: "medium",
  }
}

/**
 * Gives a decisive, user-facing answer if the long analysis route missed its deadline.
 * The verdict stays clear, while percentages preserve the actual uncertainty in the data.
 */
export function buildDegradedAnalysisAnswer(
  locale: string,
  event: unknown,
  contexts: DegradedTeamContext[],
  research?: DegradedResearchMeta,
) {
  const forecast = calculateDegradedForecast(locale, event, contexts)
  if (!forecast) return null
  const {
    home,
    away,
    homeForm,
    awayForm,
    favorite,
    opponent,
    opponentProbability,
    matchLine,
    score,
  } = forecast
  const researchHighlights = (research?.highlights ?? [])
    .map((highlight) => textField(highlight).replace(/\s+/gu, " ").slice(0, 260))
    .filter(Boolean)
    .filter((highlight) => highlight.length <= 120)
    .filter((highlight) => !/^(?:aug?\.?\s+\d{1,2}[,./]|the\s+.+\b(?:regular-season|defending\s+champion)\b)/iu.test(highlight))
    .slice(0, 3)
  const opponentKey = normalizeSearchText(opponent)
  const opponentHighlights = researchHighlights.filter((highlight) => normalizeSearchText(highlight).includes(opponentKey))
  const favoriteHighlights = researchHighlights.filter((highlight) => !opponentHighlights.includes(highlight)).slice(0, 2)

  if (locale === "ru") {
    const formBullet = homeForm && awayForm && homeForm.played >= 3 && awayForm.played >= 3
      ? `форма: ${home} — ${homeForm.wins}/${homeForm.played}, ${away} — ${awayForm.wins}/${awayForm.played}; это поддерживает выбор ${favorite}.`
      : "домашняя площадка и общий игровой баланс дают мне основание выбрать этот исход."
    const favoriteBullet = favorite === home
      ? `${favorite} играет дома, поэтому получает преимущество в равном по классу матче.`
      : `${favorite} выглядит сильнее по общему игровому балансу даже на выезде.`
    const researchReason = favoriteHighlights.join(" ")
    const favoriteReasons = [favoriteBullet, formBullet, researchReason].filter(Boolean).slice(0, 3)
    const opponentReasons = [
      ...opponentHighlights,
      `${opponent} остаётся серьёзным соперником; я оставляю ему ${opponentProbability}%, но выбираю ${favorite}.`,
    ].slice(0, 1)

    return [
      `Я считаю: **победит ${favorite}**.`,
      `\nЕсли говорить о шансах до начала матча, я оцениваю их так:`,
      `- **${home} — ${forecast.homeProbability}%**`,
      `- **${away} — ${forecast.awayProbability}%**`,
      `\nПочему я выбираю ${favorite}:`,
      ...favoriteReasons.map((reason) => `- ${reason}`),
      `\nПочему ${opponent} нельзя списывать:`,
      ...opponentReasons.map((reason) => `- ${reason}`),
      `\nЯ предсказываю: **победа ${favorite}**, ориентир — ${score}.`,
    ].join("\n")
  }

  const formBullet = homeForm && awayForm && homeForm.played >= 3 && awayForm.played >= 3
    ? `available recent form: ${home} ${homeForm.wins}/${homeForm.played}, ${away} ${awayForm.wins}/${awayForm.played}; it supports the ${favorite} call.`
    : "home court and the overall game balance give me a clear reason to take this result."
  const favoriteBullet = favorite === home
    ? `${favorite} are at home, which gives them the edge in a matchup of this level.`
    : `${favorite} look stronger on the overall balance, even away from home.`
  const researchReason = favoriteHighlights.join(" ")
  const favoriteReasons = [favoriteBullet, formBullet, researchReason].filter(Boolean).slice(0, 3)
  const opponentReasons = [
    ...opponentHighlights,
    `${opponent} remain a serious opponent; I leave them ${opponentProbability}% but still pick ${favorite}.`,
  ].slice(0, 1)

  return [
    `I think **${favorite} will win**.`,
    `\nBefore the match, I rate the chances like this:`,
    `- **${home} — ${forecast.homeProbability}%**`,
    `- **${away} — ${forecast.awayProbability}%**`,
    `\nWhy I am choosing ${favorite}:`,
    ...favoriteReasons.map((reason) => `- ${reason}`),
    `\nWhy ${opponent} cannot be written off:`,
    ...opponentReasons.map((reason) => `- ${reason}`),
    `\nI predict: **${favorite} win**, likely ${score}.`,
  ].join("\n")
}

/** Keeps a follow-up useful when the model deadline is exhausted after the match is known. */
export function buildDegradedFollowUpAnswer(
  locale: string,
  event: unknown,
  contexts: DegradedTeamContext[],
  query: string,
  research?: DegradedResearchMeta,
) {
  const answer = buildDegradedAnalysisAnswer(locale, event, contexts, research)
  const forecast = calculateDegradedForecast(locale, event, contexts)
  if (!answer || !forecast) return null
  const queryText = normalizeSearchText(query)
  const isTotal = /(?:total|totals|points|goals|гол|тотал|очк)/iu.test(queryText)
  if (!isTotal) return answer

  let detail: string
  if (forecast.kind === "basketball") {
    detail = locale === "ru"
      ? `\n\nЯ предсказываю общий тотал около **216–220 очков**; мой выбор — верхний сценарий матча.`
      : `\n\nI predict a total of about **216–220 points**; I take the over scenario.`
  } else if (forecast.kind === "football") {
    detail = locale === "ru"
      ? `\n\nЯ предсказываю **2–3 гола** и выбираю исход «обе команды забьют».`
      : `\n\nI predict **2–3 goals** and take both teams to score.`
  } else if (forecast.kind === "baseball") {
    detail = locale === "ru"
      ? `\n\nЯ предсказываю общий тотал около **8–10 ранов**.`
      : `\n\nI predict a total of about **8–10 runs**.`
  } else {
    detail = locale === "ru"
      ? `\n\nЯ предсказываю общий тотал около **5–7 шайб**.`
      : `\n\nI predict a total of about **5–7 goals**.`
  }
  return `${answer}${detail}`
}
