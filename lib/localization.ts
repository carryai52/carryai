import type { Lang } from "./preferences"

export const LOCALE_TAGS: Record<Lang, string> = {
  ru: "ru-RU",
  en: "en-US",
  es: "es-ES",
  de: "de-DE",
  fr: "fr-FR",
  pt: "pt-BR",
  tr: "tr-TR",
}

export function isValidIanaTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 80) return false
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format()
    return true
  } catch {
    return false
  }
}

export function resolveTimeZone(value: unknown): string {
  return isValidIanaTimeZone(value) ? value : "UTC"
}

export function zonedDateTimeParts(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: resolveTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ""
  return { localDate: `${get("year")}-${get("month")}-${get("day")}`, localTime: `${get("hour")}:${get("minute")}` }
}

export function formatEventTime(value: unknown, context: { timeZone: string; locale?: unknown }) {
  if (typeof value !== "string" && typeof value !== "number" && !(value instanceof Date)) return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const timeZone = resolveTimeZone(context.timeZone)
  return { iso: date.toISOString(), ...zonedDateTimeParts(date, timeZone), timeZone }
}
