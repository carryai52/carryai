import { and, eq, isNull, ne, or } from "drizzle-orm"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { user } from "@/lib/db/schema"
import { CURRENT_LEGAL_VERSION, parseLegalConsent } from "@/lib/legal-consent"

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) return Response.json({ error: "unauthorized" }, { status: 401 })
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "invalid_content_type" }, { status: 415 })
  }

  try {
    const raw = await request.text()
    if (raw.length > 200) throw new Error("invalid_legal_consent")
    parseLegalConsent(JSON.parse(raw))
  } catch {
    return Response.json({ error: "invalid_legal_consent" }, { status: 400 })
  }

  const acceptedAt = new Date()
  const [accepted] = await db
    .update(user)
    .set({
      termsAcceptedAt: acceptedAt,
      termsAcceptedVersion: CURRENT_LEGAL_VERSION,
      updatedAt: acceptedAt,
    })
    .where(and(
      eq(user.id, session.user.id),
      or(
        isNull(user.termsAcceptedAt),
        isNull(user.termsAcceptedVersion),
        ne(user.termsAcceptedVersion, CURRENT_LEGAL_VERSION),
      ),
    ))
    .returning({ acceptedAt: user.termsAcceptedAt, version: user.termsAcceptedVersion })

  const [persisted] = accepted ? [accepted] : await db
    .select({ acceptedAt: user.termsAcceptedAt, version: user.termsAcceptedVersion })
    .from(user)
    .where(eq(user.id, session.user.id))
    .limit(1)
  if (!persisted?.acceptedAt || persisted.version !== CURRENT_LEGAL_VERSION) {
    return Response.json({ error: "consent_not_persisted" }, { status: 500 })
  }

  return Response.json(
    { acceptedAt: persisted.acceptedAt.toISOString(), version: persisted.version },
    { headers: { "Cache-Control": "no-store" } },
  )
}
