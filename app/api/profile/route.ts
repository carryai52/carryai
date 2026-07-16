import { eq } from "drizzle-orm"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { user } from "@/lib/db/schema"
import { parseProfileUpdate } from "@/lib/profile-settings"

const MAX_PROFILE_REQUEST_CHARS = 400_000
const PUBLIC_PROFILE_ERRORS = new Set([
  "empty_update",
  "image_too_large",
  "invalid_display_name",
  "invalid_image",
  "invalid_image_dimensions",
  "invalid_request",
])

function profileError(error: unknown) {
  const message = error instanceof Error ? error.message : "invalid_request"
  const code = PUBLIC_PROFILE_ERRORS.has(message) ? message : "invalid_request"
  const status = code === "image_too_large" ? 413 : 400
  return Response.json({ error: code }, { status })
}

export async function PATCH(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) return Response.json({ error: "unauthorized" }, { status: 401 })
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "invalid_content_type" }, { status: 415 })
  }

  const declaredLength = Number(request.headers.get("content-length"))
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PROFILE_REQUEST_CHARS) {
    return Response.json({ error: "image_too_large" }, { status: 413 })
  }

  const raw = await request.text()
  if (raw.length > MAX_PROFILE_REQUEST_CHARS) {
    return Response.json({ error: "image_too_large" }, { status: 413 })
  }

  try {
    const update = parseProfileUpdate(JSON.parse(raw))
    const [profile] = await db
      .update(user)
      .set({
        ...(update.displayName !== undefined ? { name: update.displayName } : {}),
        ...(update.image !== undefined ? { image: update.image } : {}),
        ...(update.displayName !== undefined ? { profileCustomizedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(user.id, session.user.id))
      .returning({ displayName: user.name, image: user.image })
    if (!profile) return Response.json({ error: "not_found" }, { status: 404 })
    return Response.json({ profile }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    return profileError(error)
  }
}
