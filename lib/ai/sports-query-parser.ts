import type { ClassifiedSport } from "./upcoming-match-resolver"

export interface ParsedCurrentMatchQuery {
  teams: [string, string]
  sport: ClassifiedSport
  tournamentHint?: string
  dateHint?: string
}

const NON_PARTICIPANT_PHRASES = new Set([
  "today",
  "tomorrow",
  "why",
  "who",
  "match",
  "game",
  "сегодня",
  "завтра",
  "почему",
  "кто",
  "матч",
  "игра",
])

export function inferSportFromCurrentMessage(text: string): ClassifiedSport {
  if (/(?:\bcs\s*2\b|counter[ -]?strike|(?:^|\s)кс(?:\s|$))/iu.test(text)) return "cs2"
  if (/\bdota\s*2?\b/iu.test(text)) return "dota2"
  if (/(?:league of legends|\blol\b)/iu.test(text)) return "lol"
  if (/\bvalorant\b/iu.test(text)) return "valorant"
  if (/(?:american football|nfl|американск\S* футбол)/iu.test(text)) return "american_football"
  if (/(?:basketball|nba|wnba|баскетбол)/iu.test(text)) return "basketball"
  if (/(?:baseball|mlb|бейсбол)/iu.test(text)) return "baseball"
  if (/(?:ice hockey|nhl|хокке[йя])/iu.test(text)) return "hockey"
  if (/(?:tennis|wta|atp|теннис)/iu.test(text)) return "tennis"
  if (/(?:cricket|крикет)/iu.test(text)) return "cricket"
  if (/(?:rugby|регби)/iu.test(text)) return "rugby"
  if (/(?:volleyball|волейбол)/iu.test(text)) return "volleyball"
  if (/(?:handball|гандбол)/iu.test(text)) return "handball"
  if (/(?:\bmma\b|\bufc\b|смешанн\S* единоборств)/iu.test(text)) return "mma"
  if (/(?:boxing|бокс)/iu.test(text)) return "boxing"
  if (/(?:aussie rules|australian football|австралийск\S* футбол)/iu.test(text)) return "aussie_rules"
  if (/(?:lacrosse|лакросс)/iu.test(text)) return "lacrosse"
  if (/(?:football|soccer|футбол)/iu.test(text)) return "football"
  return "unknown"
}

function cleanTeam(value: string): string {
  return value
    .replace(/^[\s:;,–—-]+|[\s?!.,;:–—-]+$/gu, "")
    .replace(/^(?:матч|match)\s+/iu, "")
    .replace(/\s+(?:матч|match)\b.*$/iu, "")
    .replace(/\s+(?:сегодня|завтра|today|tomorrow|\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?).*$/iu, "")
    .trim()
}

function normalized(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function plausibleParticipant(value: string): boolean {
  const tokens = normalized(value).split(" ").filter(Boolean)
  if (tokens.length === 0 || tokens.length > 8) return false
  if (tokens.every((token) => NON_PARTICIPANT_PHRASES.has(token))) return false
  return tokens.some((token) => token.length >= 2 && !NON_PARTICIPANT_PHRASES.has(token))
}

function explicitDateHint(text: string): string | undefined {
  return text.match(/\b\d{4}-\d{2}-\d{2}\b/u)?.[0]
    ?? text.match(/\b\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/u)?.[0]
    ?? text.match(/\b\d{1,2}\s+(?:янв(?:аря)?|фев(?:раля)?|мар(?:та)?|апр(?:еля)?|ма[йя]|июн(?:я)?|июл(?:я)?|авг(?:уста)?|сен(?:тября)?|окт(?:ября)?|ноя(?:бря)?|дек(?:абря)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s*(?:\d{4})?/iu)?.[0]?.trim()
}

/**
 * A deterministic last-message guard. It prevents conversation history from
 * replacing explicitly named participants in a new user question.
 */
export function parseCurrentMatchQuery(text: string): ParsedCurrentMatchQuery | null {
  const sport = inferSportFromCurrentMessage(text)
  const tournamentHint = text.match(/[«"']([^»"']{2,100})[»"']\s*:/u)?.[1]?.trim()
  const dateHint = explicitDateHint(text)
  const withoutPrefix = (dateHint ? text.replace(dateHint, " ") : text)
    .replace(/^(?:кто\s+(?:выиграет|победит)|who\s+(?:will\s+)?win(?:s)?|прогноз(?:\s+на)?|prediction(?:\s+for)?)\s*/iu, "")
    .replace(/^(?:матч|match)\s+(?:по|in|for)\s+(?:кс|cs\s*2|counter[ -]?strike|dota\s*2?|lol|valorant|футбол\S*|football|soccer|баскетбол\S*|basketball|nfl|хокке\S*|hockey|теннис\S*|tennis|бейсбол\S*|baseball)\s*/iu, "")
    .replace(/^[«"'][^»"']+[»"']\s*:\s*/u, "")
  const separator = /(?:\s+(?:vs\.?|versus|v\.?|против|или|or|и)\s+|\s*[—–]\s*|(?<=[\p{L}\d])\/(?=\p{L}))/iu
  const parts = withoutPrefix.split(separator).map(cleanTeam).filter(Boolean)
  if (
    parts.length !== 2
    || parts.some((team) => team.length < 2 || team.length > 100 || !plausibleParticipant(team))
  ) return null
  return {
    teams: [parts[0], parts[1]],
    sport,
    ...(tournamentHint ? { tournamentHint } : {}),
    ...(dateHint ? { dateHint } : {}),
  }
}
