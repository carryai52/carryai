export const MAX_AVATAR_BYTES = 256 * 1024
export const MAX_AVATAR_DIMENSION = 512

const JPEG_DATA_URL_PREFIX = "data:image/jpeg;base64,"

export interface ProfileUpdate {
  displayName?: string
  image?: string | null
}

function normalizeDisplayName(value: unknown) {
  if (typeof value !== "string") throw new Error("invalid_display_name")
  if (/[\p{Cc}\p{Cf}]/u.test(value)) throw new Error("invalid_display_name")
  const displayName = value.trim().replace(/\s+/gu, " ")
  const length = Array.from(displayName).length
  if (
    length < 2
    || length > 40
    || /[<>]/u.test(displayName)
  ) {
    throw new Error("invalid_display_name")
  }
  return displayName
}

export function shouldSyncTelegramName(profileCustomizedAt: Date | null | undefined) {
  return !profileCustomizedAt
}

function readJpegDimensions(bytes: Buffer) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new Error("invalid_image")
  }

  let offset = 2
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = bytes[offset + 1]
    offset += 2
    if (marker === 0xd8 || marker === 0xd9) continue
    if (offset + 2 > bytes.length) break
    const segmentLength = bytes.readUInt16BE(offset)
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break
    const isStartOfFrame = (marker >= 0xc0 && marker <= 0xc3)
      || (marker >= 0xc5 && marker <= 0xc7)
      || (marker >= 0xc9 && marker <= 0xcb)
      || (marker >= 0xcd && marker <= 0xcf)
    if (isStartOfFrame) {
      if (segmentLength < 7) break
      return {
        height: bytes.readUInt16BE(offset + 3),
        width: bytes.readUInt16BE(offset + 5),
      }
    }
    offset += segmentLength
  }
  throw new Error("invalid_image")
}

function validateAvatar(value: unknown) {
  if (value === null) return null
  if (typeof value !== "string" || !value.startsWith(JPEG_DATA_URL_PREFIX)) {
    throw new Error("invalid_image")
  }
  const encoded = value.slice(JPEG_DATA_URL_PREFIX.length)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("invalid_image")
  const bytes = Buffer.from(encoded, "base64")
  if (bytes.length > MAX_AVATAR_BYTES) throw new Error("image_too_large")
  if (bytes.toString("base64") !== encoded) throw new Error("invalid_image")
  const { width, height } = readJpegDimensions(bytes)
  if (
    width < 1
    || height < 1
    || width > MAX_AVATAR_DIMENSION
    || height > MAX_AVATAR_DIMENSION
  ) {
    throw new Error("invalid_image_dimensions")
  }
  return value
}

export function parseProfileUpdate(input: unknown): ProfileUpdate {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid_request")
  const source = input as Record<string, unknown>
  const update: ProfileUpdate = {}
  if (Object.hasOwn(source, "displayName")) update.displayName = normalizeDisplayName(source.displayName)
  if (Object.hasOwn(source, "image")) update.image = validateAvatar(source.image)
  if (update.displayName === undefined && update.image === undefined) throw new Error("empty_update")
  return update
}
