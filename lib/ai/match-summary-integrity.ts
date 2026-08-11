import { createHmac, timingSafeEqual } from "node:crypto"
import type { MatchSummaryData } from "./types"

const TOKEN_VERSION = "v1"

function signingSecret(explicit?: string): string {
  return explicit?.trim() || process.env.BETTER_AUTH_SECRET?.trim() || ""
}

function canonicalSummary(summary: MatchSummaryData): string {
  return JSON.stringify({
    version: TOKEN_VERSION,
    eventId: summary.eventId,
    sport: summary.sport ?? null,
    sportKey: summary.sportKey ?? null,
    tournament: summary.tournament ?? null,
    startTime: summary.startTime ?? null,
    bestOf: summary.bestOf ?? null,
    home: { name: summary.home.name, probability: summary.home.probability },
    away: { name: summary.away.name, probability: summary.away.probability },
    drawProbability: summary.drawProbability ?? null,
  })
}

function signature(summary: MatchSummaryData, secret: string): string {
  return createHmac("sha256", secret).update(canonicalSummary(summary)).digest("base64url")
}

/**
 * Makes the client-carried match summary an authenticated continuation token.
 * The token covers fixture identity, format and the already-frozen numbers.
 */
export function signMatchSummary(summary: MatchSummaryData, explicitSecret?: string): MatchSummaryData {
  const secret = signingSecret(explicitSecret)
  if (!secret) return summary
  return { ...summary, contextToken: `${TOKEN_VERSION}.${signature(summary, secret)}` }
}

/** Returns the immutable server-owned continuation context, or fails closed. */
export function verifyMatchSummary(summary: MatchSummaryData | null, explicitSecret?: string): MatchSummaryData | null {
  if (!summary?.contextToken) return null
  const secret = signingSecret(explicitSecret)
  if (!secret) return null
  const token = /^v1\.([A-Za-z0-9_-]{43})$/u.exec(summary.contextToken)
  const supplied = token?.[1]
  if (!supplied) return null
  const expected = signature(summary, secret)
  const suppliedBytes = Buffer.from(supplied)
  const expectedBytes = Buffer.from(expected)
  if (suppliedBytes.length !== expectedBytes.length || !timingSafeEqual(suppliedBytes, expectedBytes)) return null
  return summary
}

/** A pre-match continuation is valid only while its signed kickoff is future. */
export function verifyUpcomingMatchSummary(
  summary: MatchSummaryData | null,
  options: { secret?: string; now?: number } = {},
): MatchSummaryData | null {
  const verified = verifyMatchSummary(summary, options.secret)
  if (!verified) return null
  const kickoff = Date.parse(verified.startTime ?? "")
  if (!Number.isFinite(kickoff) || kickoff <= (options.now ?? Date.now())) return null
  return verified
}
