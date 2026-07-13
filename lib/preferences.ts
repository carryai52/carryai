export type Lang = "ru" | "en"
export type Theme = "dark" | "light"

export const LANG_STORAGE_KEY = "app-lang"
export const THEME_STORAGE_KEY = "app-theme"
export const RUSSIAN_UI_LOCALES = ["ru", "uk", "be", "kk", "ky", "uz", "tg"] as const

export function detectPreferredLang(languages: readonly string[], saved?: string | null): Lang {
  if (saved === "ru" || saved === "en") return saved
  const primary = (languages[0] ?? "en").toLowerCase().split("-")[0]
  return RUSSIAN_UI_LOCALES.some((locale) => locale === primary) ? "ru" : "en"
}

export function detectPreferredTheme(saved: string | null | undefined, prefersDark: boolean): Theme {
  if (saved === "dark" || saved === "light") return saved
  return prefersDark ? "dark" : "light"
}

export const preferenceBootstrapScript = `(function(){try{var l=localStorage.getItem(${JSON.stringify(LANG_STORAGE_KEY)});if(l!=='ru'&&l!=='en'){var p=(navigator.languages&&navigator.languages[0]||navigator.language||'en').toLowerCase().split('-')[0];l=${JSON.stringify(RUSSIAN_UI_LOCALES)}.includes(p)?'ru':'en'}var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t!=='dark'&&t!=='light')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.lang=l;document.documentElement.classList.add(t);document.documentElement.style.colorScheme=t}catch(e){document.documentElement.classList.add('dark')}})()`
