import { SUPPORTED_LANGS, type Lang } from "../preferences"
import { resolveTimeZone, zonedDateTimeParts } from "../localization"

export { formatEventTime } from "../localization"

export interface ClientRequestContext {
  locale?: unknown
  timeZone?: unknown
}

export interface RequestContext {
  locale: Lang
  timeZone: string
  localDate: string
  localTime: string
}

export const LANGUAGE_NAMES: Record<Lang, string> = {
  ru: "Russian",
  en: "English",
  es: "Spanish",
  de: "German",
  fr: "French",
  pt: "Portuguese",
  tr: "Turkish",
}

function validLocale(value: unknown): Lang {
  return typeof value === "string" && SUPPORTED_LANGS.includes(value as Lang) ? (value as Lang) : "en"
}

export function createRequestContext(input: ClientRequestContext, now = new Date()): RequestContext {
  const locale = validLocale(input.locale)
  const timeZone = resolveTimeZone(input.timeZone)
  return { locale, timeZone, ...zonedDateTimeParts(now, timeZone) }
}

export function preferRussianForCyrillicMessage(text: string, fallback: unknown): Lang {
  if (/[а-яё]/iu.test(text)) return "ru"
  return validLocale(fallback)
}

export function languageRule(locale: Lang): string {
  return `LANGUAGE IS A HARD RULE: answer only in ${LANGUAGE_NAMES[locale]}. Keep original team, player, league and tournament names when translating them would be misleading. Do not switch languages because a tool returned English field names.`
}
