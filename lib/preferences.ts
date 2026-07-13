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
export const RUSSIAN_UI_LOCALES = ["ru", "uk", "be", "kk", "ky", "uz", "tg"] as const

export function detectPreferredLang(languages: readonly string[], saved?: string | null): Lang {
  if (SUPPORTED_LANGS.includes(saved as Lang)) return saved as Lang
  const primary = (languages[0] ?? "en").toLowerCase().split("-")[0]
  if (RUSSIAN_UI_LOCALES.some((locale) => locale === primary)) return "ru"
  return SUPPORTED_LANGS.includes(primary as Lang) ? (primary as Lang) : "en"
}

export function detectPreferredTheme(saved: string | null | undefined, prefersDark: boolean): Theme {
  if (saved === "dark" || saved === "light") return saved
  return prefersDark ? "dark" : "light"
}

export const preferenceBootstrapScript = `(function(){try{var s=${JSON.stringify(SUPPORTED_LANGS)},r=${JSON.stringify(RUSSIAN_UI_LOCALES)},l=localStorage.getItem(${JSON.stringify(LANG_STORAGE_KEY)});if(!s.includes(l)){var p=(navigator.languages&&navigator.languages[0]||navigator.language||'en').toLowerCase().split('-')[0];l=r.includes(p)?'ru':s.includes(p)?p:'en'}var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t!=='dark'&&t!=='light')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.lang=l;document.documentElement.classList.add(t);document.documentElement.style.colorScheme=t}catch(e){document.documentElement.classList.add('dark')}})()`
