import { isRecognizedAiCarryForecast, type RecognizedAiCarryForecast } from "./forecast-engine"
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
  if (toolName === "searchEsportsMatches") return Array.isArray(output) ? output : []
  if (toolName === "searchFootballMatches") {
    return Array.isArray(record.upcomingFixtures) ? record.upcomingFixtures : []
  }
  if (toolName === "getFootballDailySchedule") return Array.isArray(record.matches) ? record.matches : []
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
  generic: Array<{ id: string; label: string; prompt: (match: string) => string }>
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
  generic: [
    { id: "total", label: "\u041f\u0440\u043e\u0433\u043d\u043e\u0437 \u043f\u043e \u0442\u043e\u0442\u0430\u043b\u0443", prompt: (match) => `\u0414\u0430\u0439 \u043f\u0440\u043e\u0433\u043d\u043e\u0437 \u043f\u043e \u0442\u043e\u0442\u0430\u043b\u0443 \u0434\u043b\u044f \u043c\u0430\u0442\u0447\u0430 ${match}.` },
    { id: "key-matchups", label: "\u041a\u043b\u044e\u0447\u0435\u0432\u044b\u0435 \u043f\u0440\u043e\u0442\u0438\u0432\u043e\u0441\u0442\u043e\u044f\u043d\u0438\u044f", prompt: (match) => `\u0420\u0430\u0437\u0431\u0435\u0440\u0438 \u043a\u043b\u044e\u0447\u0435\u0432\u044b\u0435 \u043f\u0440\u043e\u0442\u0438\u0432\u043e\u0441\u0442\u043e\u044f\u043d\u0438\u044f \u0432 \u043c\u0430\u0442\u0447\u0435 ${match}.` },
    { id: "upset", label: "\u0421\u0446\u0435\u043d\u0430\u0440\u0438\u0439 \u0441\u0435\u043d\u0441\u0430\u0446\u0438\u0438", prompt: (match) => `\u041e\u0431\u044a\u044f\u0441\u043d\u0438, \u043f\u0440\u0438 \u043a\u0430\u043a\u043e\u043c \u0441\u0446\u0435\u043d\u0430\u0440\u0438\u0438 \u0432\u043e\u0437\u043c\u043e\u0436\u043d\u0430 \u0441\u0435\u043d\u0441\u0430\u0446\u0438\u044f \u0432 \u043c\u0430\u0442\u0447\u0435 ${match}.` },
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
  generic: [
    { id: "total", label: "Match total", prompt: (match) => `Give me a total-points forecast for ${match}.` },
    { id: "key-matchups", label: "Key matchups", prompt: (match) => `Break down the key matchups in ${match}.` },
    { id: "upset", label: "Upset scenario", prompt: (match) => `Explain the most plausible upset scenario in ${match}.` },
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
  const descriptor = [summary.sport, summary.tournament].filter(Boolean).join(" ")
  const followUpProfile = sportRegistry.resolve({
    sport: summary.sport ?? "",
    sportKey: summary.sportKey ?? "",
    tournament: summary.tournament,
  }).followUpProfile.id
  const match = `${summary.home.name} \u2014 ${summary.away.name}`
  const confirmedContext = ` This is the same confirmed match (${match}${descriptor ? `, ${descriptor}` : ""}); do not search for another match or ask for clarification.`
  const suggestions = followUpProfile === "american-football"
    ? copy.americanFootball
    : followUpProfile === "football"
      ? copy.football
      : followUpProfile === "tennis"
        ? copy.tennis
        : followUpProfile === "basketball"
          ? copy.basketball
          : copy.generic
  return {
    heading: copy.heading,
    items: suggestions.map((item) => ({
      id: item.id,
      label: item.label,
      prompt: `${item.prompt(match)}${confirmedContext}`,
    })),
  }
}

