export const CURRENT_LEGAL_VERSION = "2026-07-14"

export function hasCurrentLegalConsent(
  acceptedAt: Date | null | undefined,
  acceptedVersion: string | null | undefined,
) {
  return acceptedAt instanceof Date
    && !Number.isNaN(acceptedAt.getTime())
    && acceptedVersion === CURRENT_LEGAL_VERSION
}

export function parseLegalConsent(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid_legal_consent")
  const source = input as Record<string, unknown>
  if (
    Object.keys(source).length !== 2
    || source.accepted !== true
    || source.version !== CURRENT_LEGAL_VERSION
  ) {
    throw new Error("invalid_legal_consent")
  }
  return { accepted: true as const, version: CURRENT_LEGAL_VERSION }
}
