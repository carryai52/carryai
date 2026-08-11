import { z } from "zod"
import {
  classifyVerifiedSportsFact,
  verifiedSportsFactSupportsClaim,
  type VerifiedSportsFactClaims,
} from "./verified-sports-fact"

export const qualitativeSportsReasoningSchema = z.object({
  winner: z.string().min(1).max(120),
  reasons: z.array(z.object({
    factId: z.string().min(1).max(80),
    text: z.string().min(12).max(420),
  })).min(1).max(3),
})

export type QualitativeSportsReasoning = z.infer<typeof qualitativeSportsReasoningSchema>

export interface QualitativeSportsFact {
  id: string
  text: string
  claims: VerifiedSportsFactClaims
}

function normalized(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

export function prepareQualitativeSportsFacts(
  facts: readonly string[],
  participants: readonly string[],
): QualitativeSportsFact[] {
  return facts.flatMap((text, index): QualitativeSportsFact[] => {
    const claims = classifyVerifiedSportsFact(text, participants)
    return claims?.concrete === true && (claims.disposition === "positive" || claims.disposition === "negative")
      ? [{ id: `fact_${index + 1}`, text, claims }]
      : []
  })
}

function canonicalParticipant(value: string, participants: readonly string[]): string | null {
  const requested = normalized(value)
  return participants.find((participant) => normalized(participant) === requested) ?? null
}

function safeFactParaphrase(value: string): boolean {
  if (/\d{1,3}\s*%/u.test(value)) return false
  if (/(?:bookmaker|betting|moneyline|odds|коэффициент|ставк[аи]|\bapi\b|provider|fallback)/iu.test(value)) return false
  // Direction is added by the server from the fact envelope. The model may
  // paraphrase the fact, but cannot decide whether it helps or hurts the pick.
  return !/(?:because|therefore|means|supports|helps|favou?rs|limits|so\b|потому|поэтому|помогает|поддерживает|ограничивает|усиливает|ослабляет|porque|por eso|daher|deshalb|donc|ainsi|assim|portanto|bu yüzden|destekler)/iu.test(value)
}

/**
 * Keeps every accepted sentence inside one server-classified source fact.
 * Invalid blocks are removed independently; one bad paragraph cannot replace
 * an otherwise grounded answer.
 */
export function validateQualitativeSportsReasoning(
  output: QualitativeSportsReasoning,
  facts: readonly QualitativeSportsFact[],
  participants: readonly string[],
): { winner: string; reasons: Array<{ text: string; supportsWinner: boolean }> } | null {
  const winner = canonicalParticipant(output.winner, participants)
  if (!winner) return null
  const byId = new Map(facts.map((fact) => [fact.id, fact]))
  const used = new Set<string>()
  const reasons = output.reasons.flatMap(({ factId, text }): Array<{ text: string; supportsWinner: boolean }> => {
    const fact = byId.get(factId)
    const cleaned = text.replace(/\s+/gu, " ").trim()
    if (!fact || used.has(factId) || !safeFactParaphrase(cleaned)) return []
    if (!verifiedSportsFactSupportsClaim(fact.claims, cleaned, participants)) return []
    if (!fact.claims.subjectParticipant || (fact.claims.disposition !== "positive" && fact.claims.disposition !== "negative")) return []
    used.add(factId)
    const subjectIsWinner = canonicalParticipant(fact.claims.subjectParticipant, participants) === winner
    const supportsWinner = fact.claims.disposition === "positive" ? subjectIsWinner : !subjectIsWinner
    return [{ text: cleaned, supportsWinner }]
  })
  return reasons.some((reason) => reason.supportsWinner) ? { winner, reasons } : null
}

export function renderQualitativeSportsAnswer(
  result: { winner: string; reasons: ReadonlyArray<{ text: string; supportsWinner: boolean }> },
  locale: string,
): string {
  const language = locale.toLocaleLowerCase("en").split(/[-_]/u)[0]
  const copy = language === "ru"
    ? { verdict: `Я считаю, что победит ${result.winner}.`, supports: `Это поддерживает мой выбор ${result.winner}.`, opposes: "Этот сигнал делает преимущество менее убедительным.", final: `Мой прогноз: победа ${result.winner}.` }
    : language === "es"
      ? { verdict: `Creo que ganará ${result.winner}.`, supports: `Esto respalda mi elección de ${result.winner}.`, opposes: "Esta señal hace que la ventaja sea menos convincente.", final: `Mi pronóstico: victoria de ${result.winner}.` }
      : language === "de"
        ? { verdict: `Ich denke, ${result.winner} gewinnt.`, supports: `Das stützt meine Wahl von ${result.winner}.`, opposes: "Dieses Signal macht den Vorteil weniger überzeugend.", final: `Meine Prognose: Sieg für ${result.winner}.` }
        : language === "fr"
          ? { verdict: `Je pense que ${result.winner} va gagner.`, supports: `Cela conforte mon choix de ${result.winner}.`, opposes: "Ce signal rend l'avantage moins convaincant.", final: `Mon pronostic : victoire de ${result.winner}.` }
          : language === "pt"
            ? { verdict: `Acredito que ${result.winner} vai vencer.`, supports: `Isso sustenta minha escolha por ${result.winner}.`, opposes: "Esse sinal torna a vantagem menos convincente.", final: `Meu palpite: vitória de ${result.winner}.` }
            : language === "tr"
              ? { verdict: `Bence ${result.winner} kazanacak.`, supports: `Bu, ${result.winner} seçimimi destekliyor.`, opposes: "Bu sinyal avantajı daha az ikna edici kılıyor.", final: `Tahminim: ${result.winner} galibiyeti.` }
              : { verdict: `I think ${result.winner} will win.`, supports: `That supports my choice of ${result.winner}.`, opposes: "That signal makes the edge less convincing.", final: `My prediction: ${result.winner} to win.` }
  const reasons = result.reasons.map((reason) => `${reason.text} ${reason.supportsWinner ? copy.supports : copy.opposes}`)
  return [copy.verdict, ...reasons, copy.final].join("\n\n")
}
