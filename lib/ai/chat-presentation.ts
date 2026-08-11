import { isRecognizedAiCarryForecast, type RecognizedAiCarryForecast } from "./forecast-engine"
import { normalizeEsportsBestOf } from "./esports-follow-up"
import { sportRegistry } from "./sport-profiles"
import type { FollowUpsData, MatchSummaryData } from "./types"
import type { Lang } from "../preferences"

type UnknownRecord = Record<string, unknown>

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {}
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined
}

function logoValue(value: unknown): string | undefined {
  const candidate = textValue(value)
  if (!candidate) return undefined
  try {
    const url = new URL(candidate)
    return url.protocol === "https:" ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function participantLogo(value: unknown): string | undefined {
  const record = asRecord(value)
  return logoValue(
    record.logo
    ?? record.logoUrl
    ?? record.teamLogo
    ?? record.badge
    ?? record.strBadge
    ?? record.image
    ?? record.imageUrl,
  )
}

function participantName(value: unknown): string | undefined {
  const direct = textValue(value)
  if (direct) return direct
  return textValue(asRecord(value).name)
}

function eventId(value: UnknownRecord): string | undefined {
  const raw = value.eventId ?? value.fixtureId ?? value.matchId ?? value.id
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw)
  return textValue(raw)
}

function eventRows(toolName: string, output: unknown): unknown[] {
  const record = asRecord(output)
  if (toolName === "searchUpcomingEvents") return Array.isArray(record.events) ? record.events : []
  if (toolName === "searchEsportsMatches") return Array.isArray(output) ? output : Array.isArray(record.events) ? record.events : []
  if (toolName === "searchFootballMatches") {
    return Array.isArray(record.upcomingFixtures) ? record.upcomingFixtures : []
  }
  if (toolName === "getFootballDailySchedule") return Array.isArray(record.matches) ? record.matches : []
  if (toolName === "resolveTheSportsDbMatch") return Array.isArray(record.events) ? record.events : []
  if (toolName === "resolveWebMatch") return Array.isArray(record.events) ? record.events : []
  return []
}

function findFixture(evidence: unknown[], expectedEventId: string): { toolName: string; event: UnknownRecord } | null {
  for (const item of evidence) {
    const entry = asRecord(item)
    const toolName = textValue(entry.toolName)
    if (!toolName) continue
    for (const row of eventRows(toolName, entry.output)) {
      const event = asRecord(row)
      if (eventId(event) === expectedEventId) return { toolName, event }
    }
  }
  return null
}

function normalized(value: string): string {
  return value.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en").trim()
}

function probabilityFor(probabilities: Record<string, number>, name: string): number | undefined {
  const expected = normalized(name)
  return Object.entries(probabilities).find(([label]) => normalized(label) === expected)?.[1]
}

function logoFromTeamEvidence(evidence: unknown[], name: string): string | undefined {
  const expected = normalized(name)
  for (const item of evidence) {
    const entry = asRecord(item)
    const output = asRecord(entry.output)
    const team = asRecord(output.team)
    const teamName = textValue(team.name) ?? textValue(team.strTeam)
    if (!teamName) continue
    const candidate = normalized(teamName)
    if (candidate === expected || candidate.includes(expected) || expected.includes(candidate)) {
      const logo = participantLogo(team)
      if (logo) return logo
    }
  }
  return undefined
}

export function buildMatchSummaryData(
  value: unknown,
  evidence: unknown[],
): MatchSummaryData | null {
  const forecast = asRecord(value) as unknown as RecognizedAiCarryForecast
  if (!isRecognizedAiCarryForecast(forecast)) return null

  const homeProbability = probabilityFor(forecast.probabilities, forecast.home)
  const awayProbability = probabilityFor(forecast.probabilities, forecast.away)
  if (!Number.isFinite(homeProbability) || !Number.isFinite(awayProbability)) return null

  const drawProbability = Object.entries(forecast.probabilities)
    .find(([label]) => normalized(label) !== normalized(forecast.home) && normalized(label) !== normalized(forecast.away))?.[1]
  const fixture = findFixture(evidence, forecast.eventId)
  const event = fixture?.event ?? {}
  const homeParticipant = event.home ?? event.homeTeam
  const awayParticipant = event.away ?? event.awayTeam
  const home = participantName(homeParticipant) ?? forecast.home
  const away = participantName(awayParticipant) ?? forecast.away
  const homeLogo = participantLogo(homeParticipant) ?? logoValue(event.homeLogo ?? event.homeTeamLogo ?? event.homeBadge) ?? logoFromTeamEvidence(evidence, home)
  const awayLogo = participantLogo(awayParticipant) ?? logoValue(event.awayLogo ?? event.awayTeamLogo ?? event.awayBadge) ?? logoFromTeamEvidence(evidence, away)
  const toolSport = fixture?.toolName.includes("Football") ? "Football" : undefined

  return {
    eventId: forecast.eventId,
    sport: textValue(event.sport) ?? textValue(event.sportKey) ?? toolSport,
    sportKey: textValue(event.sportKey),
    tournament: textValue(event.tournament) ?? textValue(event.league),
    startTime: textValue(event.startTime),
    localStart: textValue(event.localStart) ?? textValue(event.localTime),
    bestOf: normalizeEsportsBestOf(event.bestOf ?? event.numberOfGames ?? event.number_of_games),
    home: { name: home, probability: homeProbability!, ...(homeLogo ? { logo: homeLogo } : {}) },
    away: { name: away, probability: awayProbability!, ...(awayLogo ? { logo: awayLogo } : {}) },
    drawProbability: Number.isFinite(drawProbability) ? drawProbability : undefined,
  }
}

type FollowUpCopy = {
  heading: string
  football: Array<{ id: string; label: string; prompt: (match: string) => string }>
  americanFootball: Array<{ id: string; label: string; prompt: (match: string) => string }>
  tennis: Array<{ id: string; label: string; prompt: (match: string) => string }>
  basketball: Array<{ id: string; label: string; prompt: (match: string) => string }>
  hockey: Array<{ id: string; label: string; prompt: (match: string) => string }>
  baseball: Array<{ id: string; label: string; prompt: (match: string) => string }>
  cricket: Array<{ id: string; label: string; prompt: (match: string) => string }>
  combat: Array<{ id: string; label: string; prompt: (match: string) => string }>
  esports: Array<{ id: string; label: string; prompt: (match: string) => string }>
  rugby: Array<{ id: string; label: string; prompt: (match: string) => string }>
  volleyball: Array<{ id: string; label: string; prompt: (match: string) => string }>
  handball: Array<{ id: string; label: string; prompt: (match: string) => string }>
}

const RU_COPY: FollowUpCopy = {
  heading: "\u0415\u0441\u043b\u0438 \u0445\u043e\u0447\u0435\u0448\u044c, \u043c\u043e\u0433\u0443 \u0442\u0430\u043a\u0436\u0435 \u0434\u0430\u0442\u044c:",
  football: [
    { id: "goals", label: "\u041f\u0440\u043e\u0433\u043d\u043e\u0437 \u043f\u043e \u0433\u043e\u043b\u0430\u043c", prompt: (match) => `\u0414\u0430\u0439 \u043f\u0440\u043e\u0433\u043d\u043e\u0437 \u043f\u043e \u0433\u043e\u043b\u0430\u043c \u0434\u043b\u044f \u043c\u0430\u0442\u0447\u0430 ${match}: \u0442\u043e\u0442\u0430\u043b \u0438 \u043e\u0431\u0435 \u0437\u0430\u0431\u044c\u044e\u0442.` },
    { id: "penalties", label: "\u0412\u0435\u0440\u043e\u044f\u0442\u043d\u043e\u0441\u0442\u044c \u0441\u0435\u0440\u0438\u0438 \u043f\u0435\u043d\u0430\u043b\u044c\u0442\u0438", prompt: (match) => `\u041e\u0446\u0435\u043d\u0438 \u0432\u0435\u0440\u043e\u044f\u0442\u043d\u043e\u0441\u0442\u044c \u0434\u043e\u043f\u043e\u043b\u043d\u0438\u0442\u0435\u043b\u044c\u043d\u043e\u0433\u043e \u0432\u0440\u0435\u043c\u0435\u043d\u0438 \u0438 \u0441\u0435\u0440\u0438\u0438 \u043f\u0435\u043d\u0430\u043b\u044c\u0442\u0438 \u0432 \u043c\u0430\u0442\u0447\u0435 ${match}.` },
    { id: "scorers", label: "\u0412\u0435\u0440\u043e\u044f\u0442\u043d\u044b\u0435 \u0430\u0432\u0442\u043e\u0440\u044b \u0433\u043e\u043b\u043e\u0432", prompt: (match) => `\u041d\u0430\u0437\u043e\u0432\u0438 \u043d\u0430\u0438\u0431\u043e\u043b\u0435\u0435 \u0432\u0435\u0440\u043e\u044f\u0442\u043d\u044b\u0445 \u0430\u0432\u0442\u043e\u0440\u043e\u0432 \u0433\u043e\u043b\u043e\u0432 \u0432 \u043c\u0430\u0442\u0447\u0435 ${match} \u0438 \u043e\u0431\u044a\u044f\u0441\u043d\u0438 \u0432\u044b\u0431\u043e\u0440.` },
  ],
  americanFootball: [
    { id: "points", label: "\u041f\u0440\u043e\u0433\u043d\u043e\u0437 \u043f\u043e \u043e\u0447\u043a\u0430\u043c", prompt: (match) => `\u0414\u0430\u0439 \u043f\u0440\u043e\u0433\u043d\u043e\u0437 \u043f\u043e \u043e\u0431\u0449\u0435\u043c\u0443 \u043a\u043e\u043b\u0438\u0447\u0435\u0441\u0442\u0432\u0443 \u043e\u0447\u043a\u043e\u0432 \u0432 \u043c\u0430\u0442\u0447\u0435 ${match}.` },
    { id: "quarterbacks", label: "\u0420\u043e\u0442\u0430\u0446\u0438\u044f quarterback", prompt: (match) => `\u0420\u0430\u0437\u0431\u0435\u0440\u0438 \u043e\u0436\u0438\u0434\u0430\u0435\u043c\u0443\u044e \u0440\u043e\u0442\u0430\u0446\u0438\u044e quarterback \u0438 \u0435\u0451 \u0432\u043b\u0438\u044f\u043d\u0438\u0435 \u043d\u0430 \u043c\u0430\u0442\u0447 ${match}.` },
    { id: "key-matchups", label: "\u041a\u043b\u044e\u0447\u0435\u0432\u044b\u0435 \u043f\u0440\u043e\u0442\u0438\u0432\u043e\u0441\u0442\u043e\u044f\u043d\u0438\u044f", prompt: (match) => `\u0420\u0430\u0437\u0431\u0435\u0440\u0438 \u043a\u043b\u044e\u0447\u0435\u0432\u044b\u0435 \u043f\u0440\u043e\u0442\u0438\u0432\u043e\u0441\u0442\u043e\u044f\u043d\u0438\u044f \u0432 \u043c\u0430\u0442\u0447\u0435 ${match}.` },
  ],
  tennis: [
    { id: "sets", label: "\u0421\u0447\u0451\u0442 \u043f\u043e \u0441\u0435\u0442\u0430\u043c", prompt: (match) => `\u041e\u0446\u0435\u043d\u0438 \u0432\u0435\u0440\u043e\u044f\u0442\u043d\u043e\u0441\u0442\u044c 2:0 \u0438 2:1 \u0432 \u043c\u0430\u0442\u0447\u0435 ${match}.` },
    { id: "games", label: "\u0422\u043e\u0442\u0430\u043b \u0433\u0435\u0439\u043c\u043e\u0432", prompt: (match) => `\u0414\u0430\u0439 \u043f\u0440\u043e\u0433\u043d\u043e\u0437 \u043f\u043e \u0442\u043e\u0442\u0430\u043b\u0443 \u0433\u0435\u0439\u043c\u043e\u0432 \u0432 \u043c\u0430\u0442\u0447\u0435 ${match}.` },
    { id: "serve-return", label: "\u041c\u0430\u0442\u0447\u0430\u043f \u043f\u043e\u0434\u0430\u0447\u0438 \u0438 \u043f\u0440\u0438\u0451\u043c\u0430", prompt: (match) => `\u0420\u0430\u0437\u0431\u0435\u0440\u0438 \u043a\u043b\u044e\u0447\u0435\u0432\u043e\u0435 \u0441\u043e\u043f\u043e\u0441\u0442\u0430\u0432\u043b\u0435\u043d\u0438\u0435 \u043f\u043e\u0434\u0430\u0447\u0438 \u0438 \u043f\u0440\u0438\u0451\u043c\u0430 \u0432 \u043c\u0430\u0442\u0447\u0435 ${match}.` },
  ],
  basketball: [
    { id: "points", label: "\u0422\u043e\u0442\u0430\u043b \u043e\u0447\u043a\u043e\u0432", prompt: (match) => `\u0414\u0430\u0439 \u043f\u0440\u043e\u0433\u043d\u043e\u0437 \u043f\u043e \u043e\u0431\u0449\u0435\u043c\u0443 \u043a\u043e\u043b\u0438\u0447\u0435\u0441\u0442\u0432\u0443 \u043e\u0447\u043a\u043e\u0432 \u0432 \u043c\u0430\u0442\u0447\u0435 ${match}.` },
    { id: "pace", label: "\u0422\u0435\u043c\u043f \u043c\u0430\u0442\u0447\u0430", prompt: (match) => `\u0420\u0430\u0437\u0431\u0435\u0440\u0438 \u0442\u0435\u043c\u043f \u0438 \u0435\u0433\u043e \u0432\u043b\u0438\u044f\u043d\u0438\u0435 \u043d\u0430 \u043c\u0430\u0442\u0447 ${match}.` },
    { id: "players", label: "\u041a\u043b\u044e\u0447\u0435\u0432\u044b\u0435 \u0438\u0433\u0440\u043e\u043a\u0438", prompt: (match) => `\u0420\u0430\u0437\u0431\u0435\u0440\u0438 \u043a\u043b\u044e\u0447\u0435\u0432\u044b\u0445 \u0438\u0433\u0440\u043e\u043a\u043e\u0432 \u0438 \u0438\u0445 \u0432\u043b\u0438\u044f\u043d\u0438\u0435 \u043d\u0430 \u043c\u0430\u0442\u0447 ${match}.` },
  ],
  hockey: [
    { id: "total", label: "Тотал голов", prompt: (match) => `Дай прогноз по тоталу голов в матче ${match}.` },
    { id: "goalies", label: "Вратари", prompt: (match) => `Разбери влияние подтверждённых вратарей в матче ${match}.` },
    { id: "special-teams", label: "Спецбригады", prompt: (match) => `Разбери большинство и меньшинство в матче ${match}.` },
  ],
  baseball: [
    { id: "runs", label: "Прогноз по ранам", prompt: (match) => `Дай прогноз по ранам в матче ${match}.` },
    { id: "pitchers", label: "Стартовые питчеры", prompt: (match) => `Разбери подтверждённых стартовых питчеров в матче ${match}.` },
    { id: "bullpen", label: "Буллпен", prompt: (match) => `Разбери состояние буллпена перед матчем ${match}.` },
  ],
  cricket: [
    { id: "runs", label: "Прогноз по ранам", prompt: (match) => `Дай прогноз по ранам для матча ${match}.` },
    { id: "lineups", label: "Составы", prompt: (match) => `Разбери подтверждённые составы для матча ${match}.` },
    { id: "pitch", label: "Питч и условия", prompt: (match) => `Разбери питч и условия матча ${match}.` },
  ],
  combat: [
    { id: "method", label: "Способ победы", prompt: (match) => `Оцени наиболее вероятный способ победы в бою ${match}.` },
    { id: "rounds", label: "Раунды", prompt: (match) => `Дай прогноз по продолжительности боя ${match}.` },
    { id: "styles", label: "Стили", prompt: (match) => `Разбери стилевое противостояние ${match}.` },
  ],
  esports: [
    { id: "maps", label: "Карты", prompt: (match) => `Дай прогноз по картам в серии ${match}.` },
    { id: "series", label: "Счёт серии", prompt: (match) => `Оцени наиболее вероятный счёт серии ${match}.` },
    { id: "veto", label: "Вето и выбор карт", prompt: (match) => `Разбери подтверждённое вето и выбор карт для ${match}.` },
  ],
  rugby: [
    { id: "points", label: "Тотал очков", prompt: (match) => `Дай прогноз по тоталу очков в матче ${match}.` },
    { id: "lineups", label: "Составы", prompt: (match) => `Разбери подтверждённые составы в матче ${match}.` },
    { id: "matchup", label: "Ключевой матчап", prompt: (match) => `Разбери ключевой матчап в игре ${match}.` },
  ],
  volleyball: [
    { id: "sets", label: "Счёт по сетам", prompt: (match) => `Дай прогноз по сетам в матче ${match}.` },
    { id: "total", label: "Тотал очков", prompt: (match) => `Дай прогноз по тоталу очков в матче ${match}.` },
    { id: "serve", label: "Подача и приём", prompt: (match) => `Разбери подачу и приём в матче ${match}.` },
  ],
  handball: [
    { id: "goals", label: "Тотал голов", prompt: (match) => `Дай прогноз по тоталу голов в матче ${match}.` },
    { id: "goalkeepers", label: "Вратари", prompt: (match) => `Разбери подтверждённую ситуацию с вратарями в матче ${match}.` },
    { id: "matchup", label: "Ключевой матчап", prompt: (match) => `Разбери ключевой матчап в игре ${match}.` },
  ],
}

const EN_COPY: FollowUpCopy = {
  heading: "I can also break down:",
  football: [
    { id: "goals", label: "Goals forecast", prompt: (match) => `Give me a goals forecast for ${match}: total goals and both teams to score.` },
    { id: "penalties", label: "Penalty shootout chance", prompt: (match) => `Estimate the chance of extra time and a penalty shootout in ${match}.` },
    { id: "scorers", label: "Likely goalscorers", prompt: (match) => `Name the most likely goalscorers in ${match} and explain why.` },
  ],
  americanFootball: [
    { id: "points", label: "Points forecast", prompt: (match) => `Give me a total-points forecast for ${match}.` },
    { id: "quarterbacks", label: "Quarterback rotation", prompt: (match) => `Break down the expected quarterback rotation and its impact in ${match}.` },
    { id: "key-matchups", label: "Key matchups", prompt: (match) => `Break down the key matchups in ${match}.` },
  ],
  tennis: [
    { id: "sets", label: "Set score", prompt: (match) => `Estimate the 2-0 and 2-1 set-score paths for ${match}.` },
    { id: "games", label: "Total games", prompt: (match) => `Give me a total-games forecast for ${match}.` },
    { id: "serve-return", label: "Serve/return matchup", prompt: (match) => `Break down the key serve-and-return matchup in ${match}.` },
  ],
  basketball: [
    { id: "points", label: "Total points", prompt: (match) => `Give me a total-points forecast for ${match}.` },
    { id: "pace", label: "Pace", prompt: (match) => `Break down the expected pace and its impact in ${match}.` },
    { id: "players", label: "Key players", prompt: (match) => `Break down the key players and their impact in ${match}.` },
  ],
  hockey: [
    { id: "total", label: "Goal total", prompt: (match) => `Give me a goal-total forecast for ${match}.` },
    { id: "goalies", label: "Goaltenders", prompt: (match) => `Break down the confirmed goaltenders in ${match}.` },
    { id: "special-teams", label: "Special teams", prompt: (match) => `Break down special teams in ${match}.` },
  ],
  baseball: [
    { id: "runs", label: "Runs forecast", prompt: (match) => `Give me a runs forecast for ${match}.` },
    { id: "pitchers", label: "Starting pitchers", prompt: (match) => `Break down the confirmed starting pitchers in ${match}.` },
    { id: "bullpen", label: "Bullpen", prompt: (match) => `Break down bullpen availability in ${match}.` },
  ],
  cricket: [
    { id: "runs", label: "Runs forecast", prompt: (match) => `Give me a runs forecast for ${match}.` },
    { id: "lineups", label: "Lineups", prompt: (match) => `Break down the confirmed lineups for ${match}.` },
    { id: "pitch", label: "Pitch conditions", prompt: (match) => `Break down pitch conditions for ${match}.` },
  ],
  combat: [
    { id: "method", label: "Method of victory", prompt: (match) => `Estimate the most likely method of victory in ${match}.` },
    { id: "rounds", label: "Rounds", prompt: (match) => `Forecast the fight duration for ${match}.` },
    { id: "styles", label: "Style matchup", prompt: (match) => `Break down the style matchup in ${match}.` },
  ],
  esports: [
    { id: "maps", label: "Maps", prompt: (match) => `Forecast the maps in ${match}.` },
    { id: "series", label: "Series score", prompt: (match) => `Forecast the series score in ${match}.` },
    { id: "veto", label: "Map veto", prompt: (match) => `Break down the confirmed map veto in ${match}.` },
  ],
  rugby: [
    { id: "points", label: "Points total", prompt: (match) => `Give me a points-total forecast for ${match}.` },
    { id: "lineups", label: "Lineups", prompt: (match) => `Break down the confirmed lineups for ${match}.` },
    { id: "matchup", label: "Key matchup", prompt: (match) => `Break down the key matchup in ${match}.` },
  ],
  volleyball: [
    { id: "sets", label: "Set score", prompt: (match) => `Forecast the set score in ${match}.` },
    { id: "total", label: "Points total", prompt: (match) => `Give me a points-total forecast for ${match}.` },
    { id: "serve", label: "Serve and receive", prompt: (match) => `Break down serve and receive in ${match}.` },
  ],
  handball: [
    { id: "goals", label: "Goal total", prompt: (match) => `Give me a goal-total forecast for ${match}.` },
    { id: "goalkeepers", label: "Goalkeepers", prompt: (match) => `Break down confirmed goalkeepers in ${match}.` },
    { id: "matchup", label: "Key matchup", prompt: (match) => `Break down the key matchup in ${match}.` },
  ],
}

const FOLLOW_UP_COPY: Record<Lang, FollowUpCopy> = {
  ru: RU_COPY,
  en: EN_COPY,
  es: EN_COPY,
  de: EN_COPY,
  fr: EN_COPY,
  pt: EN_COPY,
  tr: EN_COPY,
}
export function buildFollowUpsData(summary: MatchSummaryData, locale: Lang): FollowUpsData {
  const copy = FOLLOW_UP_COPY[locale] ?? FOLLOW_UP_COPY.en
  const descriptor = summary.tournament?.trim()
  const followUpProfile = sportRegistry.resolveOrNull({
    sport: summary.sport ?? "",
    sportKey: summary.sportKey ?? "",
    tournament: summary.tournament,
  })?.followUpProfile.id
  const match = `${summary.home.name} \u2014 ${summary.away.name}${descriptor ? ` (${descriptor})` : ""}`
  const suggestions = followUpProfile === "american-football" ? copy.americanFootball
    : followUpProfile === "football" ? copy.football
      : followUpProfile === "tennis" ? copy.tennis
        : followUpProfile === "basketball" ? copy.basketball
          : followUpProfile ? copy[followUpProfile] : []
  const availableSuggestions = followUpProfile === "esports" && !normalizeEsportsBestOf(summary.bestOf)
    ? suggestions.filter((item) => item.id !== "series")
    : suggestions
  return {
    heading: copy.heading,
    items: availableSuggestions.map((item) => ({
      id: item.id,
      label: item.label,
      prompt: item.prompt(match),
    })),
  }
}

