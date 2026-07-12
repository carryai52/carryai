const LOGIN_PREFIX = "login_"

export function parseTelegramLoginToken(text: string | undefined): string | null {
  if (!text) return null
  const payload = text.trim().split(/\s+/, 2)[1]
  if (!payload?.startsWith(LOGIN_PREFIX)) return null
  const token = payload.slice(LOGIN_PREFIX.length)
  return /^[A-Za-z0-9_-]{20,64}$/.test(token) ? token : null
}

export function buildTelegramLoginUrl(username: string, token: string | null): string {
  const safeUsername = username.replace(/^@/, "")
  const payload = token ? `${LOGIN_PREFIX}${token}` : "login"
  return `https://t.me/${safeUsername}?start=${encodeURIComponent(payload)}`
}

export function isTelegramWebhookAuthorized(configuredSecret: string | undefined, suppliedSecret: string | null): boolean {
  return Boolean(configuredSecret) && suppliedSecret === configuredSecret
}
