export type VerifiedSportsClaimType =
  | "result"
  | "availability"
  | "lineup"
  | "quarterback"
  | "coach"
  | "schedule"
  | "matchup"
  | "tournament"

export type VerifiedSportsClaimState =
  | "win"
  | "loss"
  | "draw"
  | "available"
  | "unavailable"
  | "questionable"
  | "starter"
  | "resting"
  | "travel"
  | "home"

export type VerifiedSportsDisposition = "positive" | "negative" | "neutral" | "unknown"

export interface VerifiedSportsFactClaims {
  claimTypes: VerifiedSportsClaimType[]
  participantNames: string[]
  namedEntities: string[]
  numericTokens: string[]
  states: VerifiedSportsClaimState[]
  subjectParticipant: string | null
  subjectState: VerifiedSportsClaimState | null
  disposition: VerifiedSportsDisposition
  concrete: boolean
}

function normalized(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function unique<T extends string>(values: readonly T[]): T[] {
  return [...new Set(values)]
}

function numericTokens(value: string): string[] {
  return unique(value.match(/\b\d{1,4}(?::\d{1,3})?\b/gu) ?? [])
}

function canonicalEntity(value: string): string {
  return normalized(value.replace(/[’']s\b/gu, "")).replace(/^the\s+/u, "")
}

const genericCapitalizedWords = new Set([
  "a", "an", "the", "this", "that", "these", "those", "after", "before", "during",
  "however", "meanwhile", "latest", "last", "recent", "official", "today", "tonight", "tomorrow",
  "for", "given", "considering", "although", "because", "based", "with", "without", "despite",
  "while", "in", "on", "at", "from", "as", "when", "where", "current", "confirmed",
  "available", "unavailable", "questionable", "according", "following", "ahead",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
  "qb", "nfl", "nba", "wnba", "mlb", "nhl", "wta", "atp", "fc", "afc", "nfc",
  "для", "учитывая", "хотя", "поскольку", "исходя", "несмотря", "когда", "где",
  "текущий", "текущая", "подтвержденный", "подтвержденная", "подтверждённый", "подтверждённая",
  "доступен", "доступна", "недоступен", "недоступна", "последний", "последняя", "последнее",
  "последние", "недавний", "недавняя", "сегодня", "завтра", "перед", "после", "согласно",
  "el", "la", "los", "las", "un", "una", "ultimo", "ultima", "último", "última", "segun", "según",
  "der", "die", "das", "ein", "eine", "letzte", "letzter", "laut",
  "le", "les", "un", "une", "dernier", "derniere", "dernière", "selon",
  "o", "a", "os", "as", "ultimo", "ultima", "último", "última", "segundo",
  "son", "sonuncu", "gore", "göre",
])

function namedEntities(value: string, participants: readonly string[]): string[] {
  const text = value.replace(/[’']s\b/gu, "")
  const participantEntities = participants.flatMap((participant) => (
    normalized(text).includes(normalized(participant)) ? [canonicalEntity(participant)] : []
  ))
  // JavaScript's `\b` is ASCII-only even with `u`; Unicode lookarounds keep
  // Cyrillic and other scripts inside the same entity boundary.
  const singleWordNames = [...text.matchAll(/(?<![\p{L}\p{N}_])\p{Lu}[\p{Ll}\p{M}'’-]{2,}(?![\p{L}\p{N}_])/gu)]
    .map((match) => canonicalEntity(match[0]))
    .filter((entity) => entity.length >= 3 && !genericCapitalizedWords.has(entity))
  const acronyms = [...text.matchAll(/(?<![\p{L}\p{N}_])\p{Lu}{2,8}(?![\p{L}\p{N}_])/gu)]
    .map((match) => canonicalEntity(match[0]))
    .filter((entity) => !genericCapitalizedWords.has(entity))
  return unique([...participantEntities, ...singleWordNames, ...acronyms])
}

function claimTypes(value: string): VerifiedSportsClaimType[] {
  const claims: VerifiedSportsClaimType[] = []
  if (/\b(?:result|score|won|win|beat|defeat(?:ed)?|victory|lost|loss|fell\s+to|were\s+defeated|drawn?|record|recent\s+form|completed\s+(?:match|game))\b|результат|сч[её]т|побед|выигр|проигр|поражен|ничь|форм[аеы]/iu.test(value)) claims.push("result")
  if (/\b(?:injur(?:y|ies|ed)|availability|available|unavailable|absence|absent|out|questionable|doubtful|sidelined|ruled\s+out|cleared|will\s+not\s+play|returns?)\b|травм|доступн|недоступн|отсутств|не\s+сыграет|под\s+вопросом|вернул/iu.test(value)) claims.push("availability")
  if (/\b(?:lineup|roster|rotation|depth\s+chart|starter|starting\s+(?:five|eleven|lineup))\b|состав|ротац|стартов/iu.test(value)) claims.push("lineup")
  if (/\b(?:quarterback|qb[123]?)\b|квотербек/iu.test(value)) claims.push("quarterback")
  if (/\b(?:coach|coaching|head\s+coach)\b|тренер|тренерск/iu.test(value)) claims.push("coach")
  if (/\b(?:rest|travel|road\s+(?:trip|stretch)|back-to-back|schedule|fixture|venue|host(?:s|ed|ing)?|home\s+game|away\s+(?:game|at)|kickoff|tipoff|start\s+time)\b|отдых|перел[её]т|выезд|расписан|календар|дома|в\s+гостях|начал[оа]\s+матча/iu.test(value)) claims.push("schedule")
  if (/\b(?:head-to-head|pace|offen[cs]e|defen[cs]e|serve|return\s+stats|possession)\b|сопоставлен|личн(?:ые|ых)\s+встреч|темп|атак|защит|подач/iu.test(value)) claims.push("matchup")
  if (/\b(?:playoff|semifinal|quarterfinal|final|tournament|standings|table|group\s+stage)\b|плей-офф|полуфинал|четвертьфинал|финал|турнир|таблиц|группов/iu.test(value)) claims.push("tournament")
  return unique(claims)
}

function claimStates(value: string): VerifiedSportsClaimState[] {
  const states: VerifiedSportsClaimState[] = []
  if (/\b(?:won|win|beat|(?<!was\s)(?<!were\s)(?<!is\s)(?<!are\s)(?<!got\s)defeated|victory)\b|побед|выигр/iu.test(value)) states.push("win")
  if (/\b(?:lost|loss|defeat|fell\s+to|(?:was|were|is|are|got)\s+defeated)\b|проигр|поражен|уступил/iu.test(value)) states.push("loss")
  if (/\b(?:drawn?|tied)\b|ничь/iu.test(value)) states.push("draw")
  if (/\b(?:available|cleared|returns?|will\s+play)\b|доступен|доступна|вернул|сыграет/iu.test(value)) states.push("available")
  if (/\b(?:unavailable|absence|absent|injured|out|sidelined|ruled\s+out|will\s+not\s+play)\b|недоступ|отсутств|травм|не\s+сыграет/iu.test(value)) states.push("unavailable")
  if (/\b(?:questionable|doubtful|game-time\s+decision)\b|под\s+вопросом|сомнител/iu.test(value)) states.push("questionable")
  if (/\b(?:starter|starting)\b|стартов/iu.test(value)) states.push("starter")
  if (/\b(?:resting|will\s+rest|expected\s+to\s+rest)\b|получит\s+отдых|не\s+выйдет/iu.test(value)) states.push("resting")
  if (/\b(?:travel|road\s+(?:trip|stretch)|away\s+at)\b|перел[её]т|выезд|в\s+гостях/iu.test(value)) states.push("travel")
  if (/\b(?:hosts?|home\s+game|at\s+home)\b|дома|принимает/iu.test(value)) states.push("home")
  return unique(states)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/\s+/gu, "\\s+")
}

function explicitSubjectCandidates(value: string, participants: readonly string[]): string[] {
  return participants.filter((participant) => {
    const team = escapeRegExp(participant)
    const directSubject = new RegExp(
      `(?:^|[.!?;:]\\s*)(?:for\\s+|для\\s+)?${team}(?:[’']s)?(?:\\s+|,\\s*)(?:(?:latest|recent|last)\\s+(?:\\d{1,3}:\\d{1,3}\\s+)?(?:win|victory|loss|defeat|draw|result)|won|wins|beat|defeated|lost|fell\\s+to|drew|tied|host(?:s|ed|ing)?|face(?:s|d|ing)?|play(?:s|ed|ing)?|meet(?:s|ing)?|quarterback|qb[123]?|coach|lineup|roster|starter|confirmed|reported|announced|said|has|have|is|are|was|were|will|победил[аи]?|выиграл[аи]?|проиграл[аи]?|уступил[аи]?|сыграл[аи]?|подтвердил[аи]?|сообщил[аи]?|заявил[аи]?|имеет|имеют|будет|находится)`,
      "iu",
    )
    const structuredTeamPrefix = new RegExp(
      `(?:^|[.!?;]\\s*)${team}\\s*[:：]\\s*[^.;]{1,160}\\b(?:available|unavailable|questionable|out|starter|resting|will\\s+not\\s+play|доступен|недоступен|под\\s+вопросом|не\\s+сыграет)\\b`,
      "iu",
    )
    const resultNoun = new RegExp(
      `(?:(?:latest|recent|last|последн(?:яя|ее|ий|ие))\\s+)?(?:\\d{1,3}:\\d{1,3}\\s+)?(?:win|victory|loss|defeat|draw|победа|поражение|ничья)\\s+(?:of\\s+|для\\s+)?${team}`,
      "iu",
    )
    const explicitAssociation = new RegExp(`(?:for|для)\\s+${team}(?:$|[.,;:])`, "iu")
    return directSubject.test(value)
      || structuredTeamPrefix.test(value)
      || resultNoun.test(value)
      || explicitAssociation.test(value)
  })
}

function subjectParticipant(
  value: string,
  mentionedParticipants: readonly string[],
): string | null {
  const explicit = explicitSubjectCandidates(value, mentionedParticipants)
  if (explicit.length === 1) return explicit[0]
  // Mention is not attribution: in "Messi is unavailable against Arsenal",
  // Arsenal is an opponent, not the subject of the availability claim.
  return null
}

function subjectBoundClauses(value: string, subject: string): string[] {
  const team = escapeRegExp(subject)
  const clauseSeparator = new RegExp(
    `[.!?;]+\\s*|:\\s*(?=${team}(?:\\s|[,;:.!?]|$))|\\s+(?:while|whereas|but)\\s+`,
    "giu",
  )
  return value
    .split(clauseSeparator)
    .map((clause) => clause.trim())
    .filter((clause) => clause.length > 0 && explicitSubjectCandidates(clause, [subject]).length === 1)
}

function subjectStateFor(
  subject: string | null,
  states: readonly VerifiedSportsClaimState[],
): VerifiedSportsClaimState | null {
  if (!subject) return null
  // Do not pick a polarity by regex order when a clause contains mixed form
  // (for example, three wins and two losses). "starter" is a role marker, so
  // a single real availability state may safely take precedence over it.
  const semanticStates = unique(states.filter((state) => state !== "starter"))
  if (semanticStates.length === 1) return semanticStates[0]
  if (semanticStates.length === 0 && states.includes("starter")) return "starter"
  return null
}

function dispositionFor(state: VerifiedSportsClaimState | null): VerifiedSportsDisposition {
  if (state === "win" || state === "available" || state === "home") return "positive"
  if (state === "loss" || state === "unavailable" || state === "resting" || state === "travel") return "negative"
  if (state === "draw" || state === "questionable" || state === "starter") return "neutral"
  return "unknown"
}

function semanticClaimGroup(type: VerifiedSportsClaimType): string {
  if (type === "availability" || type === "lineup" || type === "quarterback" || type === "coach") {
    return "personnel"
  }
  return type
}

function isConcreteClaim(value: string, types: readonly VerifiedSportsClaimType[], states: readonly VerifiedSportsClaimState[], numbers: readonly string[]): boolean {
  // One envelope must describe one causal idea. Combining a result with
  // schedule/matchup/tournament context lets one claim's polarity leak into
  // another even when both appear in the same grammatical sentence.
  if (new Set(types.map(semanticClaimGroup)).size > 1) return false
  const personnelTypes: VerifiedSportsClaimType[] = ["availability", "lineup", "quarterback", "coach"]
  const mixesPersonnelWithAnotherClause = types.some((type) => personnelTypes.includes(type))
    && types.some((type) => !personnelTypes.includes(type))
  // A single sentence that combines a match result with a separate player or
  // staff update (or schedule/matchup context with a personnel update) cannot
  // safely bind one global state to one team. It must be split upstream.
  if (mixesPersonnelWithAnotherClause) return false
  if (states.length > 0 || numbers.length > 0) return true
  if (types.includes("tournament") && /\b(?:playoff|semifinal|quarterfinal|final|group\s+stage)\b|плей-офф|полуфинал|четвертьфинал|финал|группов/iu.test(value)) return true
  if (types.includes("coach") && /\b(?:said|announced|confirmed|plans?|expects?)\b|заявил|подтвердил|планир|ожидает/iu.test(value)) return true
  return false
}

/**
 * Converts a server-retrieved sports sentence into a small, deterministic
 * claim envelope. It does not decide whether the claim affected a forecast;
 * it only constrains what final-generation prose may say about that fact.
 */
export function classifyVerifiedSportsFact(
  value: string,
  participants: readonly string[],
): VerifiedSportsFactClaims | null {
  const text = value.replace(/\s+/gu, " ").trim()
  if (!text) return null
  const normalizedText = normalized(text)
  const mentionedParticipants = participants.filter((participant) => {
    const name = normalized(participant)
    return name.length >= 3 && normalizedText.includes(name)
  })
  if (mentionedParticipants.length === 0) return null

  const subject = subjectParticipant(text, mentionedParticipants)
  const meaningfulSubjectClauses = subject
    ? subjectBoundClauses(text, subject).filter((clause) => claimTypes(clause).length > 0)
    : []
  // This API intentionally returns one envelope. Multiple independently
  // meaningful clauses would conflate their type and polarity, so callers
  // must split them upstream instead of receiving a misleading aggregate.
  if (subject && meaningfulSubjectClauses.length !== 1) return null
  const boundText = subject ? meaningfulSubjectClauses[0] : text
  if (!boundText) return null

  // Every semantic field used by the renderer comes from the same
  // subject-bound clause. Search providers often concatenate snippets, so
  // excerpt-wide types, numbers, or entities are not safe attribution.
  const boundNormalizedText = normalized(boundText)
  const participantNames = participants.filter((participant) => {
    const name = normalized(participant)
    return name.length >= 3 && boundNormalizedText.includes(name)
  })
  const types = claimTypes(boundText)
  const numbers = numericTokens(boundText)
  const states = claimStates(boundText)
  if (participantNames.length === 0 || types.length === 0) return null
  const subjectState = subjectStateFor(subject, states)
  const hasPersonnelClaim = types.some((type) => (
    type === "availability" || type === "lineup" || type === "quarterback" || type === "coach"
  ))
  const concrete = Boolean(subject)
    && isConcreteClaim(boundText, types, states, numbers)
    && (!hasPersonnelClaim || Boolean(subjectState))
  return {
    claimTypes: types,
    participantNames: unique(participantNames),
    namedEntities: namedEntities(boundText, participants),
    numericTokens: numbers,
    states,
    subjectParticipant: subject,
    subjectState,
    disposition: dispositionFor(subjectState),
    concrete,
  }
}

/**
 * Conservative claim-to-fact validation for LLM prose. A fact ID is not a
 * proof by itself: the paragraph must stay within the fact's semantic type,
 * participants, entities, status/polarity, and numbers.
 */
export function verifiedSportsFactSupportsClaim(
  fact: Pick<VerifiedSportsFactClaims, "claimTypes" | "participantNames" | "namedEntities" | "numericTokens" | "states" | "subjectParticipant" | "subjectState">,
  reasoning: string,
  participants: readonly string[],
): boolean {
  const claim = classifyVerifiedSportsFact(reasoning, participants)
  if (!claim) return false
  if (claim.participantNames.some((name) => !fact.participantNames.includes(name))) return false
  if (claim.namedEntities.some((entity) => !fact.namedEntities.includes(entity))) return false
  if (claim.claimTypes.some((type) => !fact.claimTypes.includes(type))) return false
  if (claim.numericTokens.some((token) => !fact.numericTokens.includes(token))) return false
  if (claim.states.some((state) => !fact.states.includes(state))) return false
  if (claim.subjectParticipant && claim.subjectParticipant !== fact.subjectParticipant) return false
  if (claim.subjectState && claim.subjectState !== fact.subjectState) return false

  const highRiskTypes: VerifiedSportsClaimType[] = ["result", "availability", "lineup", "quarterback", "coach"]
  if (claim.claimTypes.some((type) => highRiskTypes.includes(type))) {
    if (!fact.subjectParticipant || !claim.subjectParticipant) return false
    // A vague source such as "rotation update" cannot authorize a concrete
    // status claim. At least one matching state or source number is required.
    if (fact.states.length === 0 && fact.numericTokens.length === 0) return false
    if (fact.states.length > 0 && claim.states.length === 0) return false
  }
  return true
}
