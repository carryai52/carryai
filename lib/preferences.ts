export const SUPPORTED_LANGS = ["ru", "en", "es", "de", "fr", "pt", "tr"] as const
export type Lang = (typeof SUPPORTED_LANGS)[number]
export type Theme = "dark" | "light"

export const LANGUAGE_OPTIONS: ReadonlyArray<{ id: Lang; label: string }> = [
  { id: "ru", label: "Русский" },
  { id: "en", label: "English" },
  { id: "es", label: "Español" },
  { id: "de", label: "Deutsch" },
  { id: "fr", label: "Français" },
  { id: "pt", label: "Português" },
  { id: "tr", label: "Türkçe" },
]

export const LANG_STORAGE_KEY = "app-lang"
export const THEME_STORAGE_KEY = "app-theme"
export const TIME_ZONE_STORAGE_KEY = "app-time-zone"
export const TIME_ZONE_PREFERENCE_EVENT = "aicarry:time-zone-preference"
export const RUSSIAN_UI_LOCALES = ["ru", "uk", "be", "kk", "ky", "uz", "tg"] as const

export const TIME_ZONE_OPTIONS = [
  "UTC",
  "Asia/Qyzylorda",
  "Asia/Almaty",
  "Asia/Tashkent",
  "Asia/Bishkek",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Europe/Moscow",
  "Europe/Istanbul",
  "Europe/Berlin",
  "Europe/London",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Australia/Sydney",
] as const

type ReadableStorage = { getItem: (key: string) => string | null }
type WritableStorage = { setItem: (key: string, value: string) => void }

function browserStorage(): Storage | null {
  return typeof window === "undefined" ? null : window.localStorage
}

function isIanaTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !value || value.length > 80) return false
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format()
    return true
  } catch {
    return false
  }
}

export function formatTimeZoneOffset(timeZone: string, at = new Date()): string {
  if (!isIanaTimeZone(timeZone) || !Number.isFinite(at.getTime())) return "UTC+00:00"
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "longOffset",
  })
  const rawOffset = formatter.formatToParts(at).find((part) => part.type === "timeZoneName")?.value
  if (!rawOffset || rawOffset === "GMT" || rawOffset === "UTC") return "UTC+00:00"
  const match = /^(?:GMT|UTC)([+-])(\d{1,2})(?::(\d{2}))?$/u.exec(rawOffset)
  if (!match) return rawOffset.replace(/^(?:GMT|UTC)/u, "UTC")
  const [, sign, hours, minutes = "00"] = match
  return `UTC${sign}${hours.padStart(2, "0")}:${minutes}`
}

export function formatTimeZoneLabel(timeZone: string, at = new Date()): string {
  return `${timeZone} (${formatTimeZoneOffset(timeZone, at)})`
}

export function readTimeZonePreference(storage: ReadableStorage | null = browserStorage()): string {
  try {
    const saved = storage?.getItem(TIME_ZONE_STORAGE_KEY)
    return saved === "auto" || isIanaTimeZone(saved) ? saved : "auto"
  } catch {
    return "auto"
  }
}

export function saveTimeZonePreference(preference: string, storage: WritableStorage | null = browserStorage()) {
  if (preference !== "auto" && !isIanaTimeZone(preference)) return
  try {
    storage?.setItem(TIME_ZONE_STORAGE_KEY, preference)
  } catch {
    // Restricted browser modes can deny localStorage; current UI state still works.
  }
}

export function resolvePreferredTimeZone(preference: string, browserTimeZone: string): string {
  const fallback = isIanaTimeZone(browserTimeZone) ? browserTimeZone : "UTC"
  return preference === "auto" ? fallback : isIanaTimeZone(preference) ? preference : fallback
}

export function resolveClientTimeZone(): string {
  const browserTimeZone = typeof Intl === "undefined" ? "UTC" : Intl.DateTimeFormat().resolvedOptions().timeZone
  return resolvePreferredTimeZone(readTimeZonePreference(), browserTimeZone)
}

export function detectPreferredLang(languages: readonly string[], saved?: string | null): Lang {
  if (SUPPORTED_LANGS.includes(saved as Lang)) return saved as Lang
  const primary = (languages[0] ?? "en").toLowerCase().split("-")[0]
  if (RUSSIAN_UI_LOCALES.some((locale) => locale === primary)) return "ru"
  return SUPPORTED_LANGS.includes(primary as Lang) ? (primary as Lang) : "en"
}

export function detectPreferredTheme(saved: string | null | undefined): Theme {
  if (saved === "dark" || saved === "light") return saved
  return "light"
}

export const preferenceBootstrapScript = `(function(){try{var s=${JSON.stringify(SUPPORTED_LANGS)},r=${JSON.stringify(RUSSIAN_UI_LOCALES)},l=localStorage.getItem(${JSON.stringify(LANG_STORAGE_KEY)});if(!s.includes(l)){var p=(navigator.languages&&navigator.languages[0]||navigator.language||'en').toLowerCase().split('-')[0];l=r.includes(p)?'ru':s.includes(p)?p:'en'}var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t!=='dark'&&t!=='light')t='light';document.documentElement.lang=l;document.documentElement.classList.add(t);document.documentElement.style.colorScheme=t}catch(e){document.documentElement.classList.add('light');document.documentElement.style.colorScheme='light'}})()`
