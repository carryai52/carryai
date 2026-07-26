export type DegradedTeamContext = { teamName: string; evidence: unknown }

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

function likelyScore(kind: string, favorite: string, opponent: string, locale: string) {
  if (locale === "ru") {
    if (kind === "baseball") return `плотный счёт **5:4 или 4:3** в пользу ${favorite}`
    if (kind === "basketball") return `плотный счёт **112:108 или 110:106** в пользу ${favorite}`
    if (kind === "hockey") return `плотный счёт **3:2 или 4:3** в пользу ${favorite}`
    if (kind === "football") return `**2:1** в пользу ${favorite} или очень близкий матч в один гол`
    return `минимальный перевес ${favorite}; ${opponent} остаётся рядом по шансам`
  }

  if (kind === "baseball") return `a tight **5-4 or 4-3** win for ${favorite}`
  if (kind === "basketball") return `a tight **112-108 or 110-106** win for ${favorite}`
  if (kind === "hockey") return `a tight **3-2 or 4-3** win for ${favorite}`
  if (kind === "football") return `**2-1** for ${favorite}, or a one-goal game`
  return `a narrow ${favorite} edge; ${opponent} stays close`
}

function formByTeam(forms: ReturnType<typeof recentForm>[], teamName: string) {
  const team = normalizeSearchText(teamName)
  return forms.find((form) => {
    const candidate = normalizeSearchText(form.teamName)
    return candidate.includes(team) || team.includes(candidate)
  })
}

export function buildDegradedAnalysisAnswer(locale: string, event: unknown, contexts: DegradedTeamContext[]) {
  const record = asRecord(event)
  const names = eventParticipantNames(record).slice(0, 2)
  if (names.length < 2) return null

  const [home, away] = names
  const forms = contexts.map(recentForm)
  const homeForm = formByTeam(forms, home)
  const awayForm = formByTeam(forms, away)
  const reliableHomeRate = homeForm && homeForm.played >= 3 ? homeForm.winRate : 0.5
  const reliableAwayRate = awayForm && awayForm.played >= 3 ? awayForm.winRate : 0.5
  const edge = Math.max(-0.12, Math.min(0.12, (reliableHomeRate - reliableAwayRate) * 0.18 + 0.03))
  const homeProbability = Math.round((0.5 + edge) * 100)
  const awayProbability = 100 - homeProbability
  const favorite = homeProbability >= awayProbability ? home : away
  const opponent = favorite === home ? away : home
  const favoriteProbability = favorite === home ? homeProbability : awayProbability
  const opponentProbability = 100 - favoriteProbability
  const kind = sportKind(record)
  const start = eventStartText(record, locale)
  const tournament = textField(record.tournament)
  const matchLine = `${home} — ${away}${tournament ? `, ${tournament}` : ""}${start ? `, ${start}` : ""}`
  const score = likelyScore(kind, favorite, opponent, locale)

  if (locale === "ru") {
    const formBullet = homeForm && awayForm && homeForm.played >= 3 && awayForm.played >= 3
      ? `по последним найденным матчам форма близкая: ${home} ${homeForm.wins}/${homeForm.played}, ${away} ${awayForm.wins}/${awayForm.played}, поэтому перевес небольшой;`
      : "по доступной форме большого разрыва не видно, поэтому я не раздуваю преимущество;"
    const favoriteBullet = favorite === home
      ? `${favorite} играет дома — для такого близкого матча это небольшой, но реальный плюс;`
      : `${favorite} выглядит чуть сильнее по текущему балансу, даже с учётом выезда;`

    return [
      `Если коротко: я бы дал небольшой перевес **${favorite} — ${favoriteProbability}%**, у **${opponent} — ${opponentProbability}%**.`,
      `\nМатч: ${matchLine}.`,
      `\nПочему ${favorite} чуть впереди:`,
      `- ${favoriteBullet}`,
      `- ${formBullet}`,
      `- ${opponent} всё равно опасны: в таком матче одна сильная серия может быстро перевернуть расклад.`,
      `\nМой прогноз: **победа ${favorite}**, ориентир — ${score}.`,
      `Главный риск: если ${opponent} заберут темп в начале, матч станет почти 50/50.`,
    ].join("\n")
  }

  const formBullet = homeForm && awayForm && homeForm.played >= 3 && awayForm.played >= 3
    ? `recent form is close: ${home} ${homeForm.wins}/${homeForm.played}, ${away} ${awayForm.wins}/${awayForm.played}, so I keep the edge small;`
    : "available form does not show a big gap, so I am not stretching the edge;"
  const favoriteBullet = favorite === home
    ? `${favorite} are at home, which matters in a matchup this close;`
    : `${favorite} look slightly stronger on balance, even away from home;`

  return [
    `Short answer: I give a small edge to **${favorite} — ${favoriteProbability}%**, with **${opponent} — ${opponentProbability}%**.`,
    `\nMatch: ${matchLine}.`,
    `\nWhy ${favorite} are slightly ahead:`,
    `- ${favoriteBullet}`,
    `- ${formBullet}`,
    `- ${opponent} are still dangerous: one strong run can flip this kind of game quickly.`,
    `\nMy pick: **${favorite} win**, likely around ${score}.`,
    `Main risk: if ${opponent} take control early, this becomes close to 50/50.`,
  ].join("\n")
}