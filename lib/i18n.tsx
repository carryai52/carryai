"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"

export type Lang = "ru" | "en"
export type Theme = "dark" | "light"

const translations = {
  ru: {
    title: "Готов сегодня побеждать?",
    quickWhoWins: "Кто выиграет?",
    quickBestBet: "Подскажи самую выгодную ставку на сегодня",
    quickAnalysis: "Дай анализ игры команды А и команды Б",
    placeholder: "Спроси что угодно...",
    recording: "Запись...",
    profile: "Профиль",
    settings: "Настройки",
    pricing: "Тарифы",
    language: "Язык",
    theme: "Тема",
    dark: "Тёмная",
    light: "Светлая",
    chatHistory: "История чатов",
    noChats: "Пока нет чатов",
    close: "Закрыть",
    tokenPacks: "ПАКЕТЫ ТОКЕНОВ",
    tokens: "токенов",
    tokens10: "10 токенов",
    tokens50: "50 токенов",
    tokens100: "100 токенов",
    perMonth: "/мес",
    free: "Free",
    pro: "Pro",
    high: "High",
    freeDesc: "Базовый доступ для знакомства с сервисом",
    proDesc: "Расширенные возможности анализа и прогнозов",
    highDesc: "Максимум аналитики без ограничений",
    choosePlan: "Выбрать",
    currentPlan: "Текущий тариф",
    buy: "Купить",
    historyItem1: "Анализ матча: Реал — Барселона",
    historyItem2: "Лучшая ставка на выходные",
    historyItem3: "Кто выиграет: Ливерпуль или Арсенал?",
  },
  en: {
    title: "Ready to win today?",
    quickWhoWins: "Who will win?",
    quickBestBet: "Suggest the best bet for today",
    quickAnalysis: "Analyze the game between Team A and Team B",
    placeholder: "Ask anything...",
    recording: "Recording...",
    profile: "Profile",
    settings: "Settings",
    pricing: "Pricing",
    language: "Language",
    theme: "Theme",
    dark: "Dark",
    light: "Light",
    chatHistory: "Chat history",
    noChats: "No chats yet",
    close: "Close",
    tokenPacks: "TOKEN PACKS",
    tokens: "tokens",
    tokens10: "10 tokens",
    tokens50: "50 tokens",
    tokens100: "100 tokens",
    perMonth: "/mo",
    free: "Free",
    pro: "Pro",
    high: "High",
    freeDesc: "Basic access to get started",
    proDesc: "Advanced analysis and predictions",
    highDesc: "Maximum analytics with no limits",
    choosePlan: "Choose",
    currentPlan: "Current plan",
    buy: "Buy",
    historyItem1: "Match analysis: Real Madrid vs Barcelona",
    historyItem2: "Best bet for the weekend",
    historyItem3: "Who will win: Liverpool or Arsenal?",
  },
} as const

export type TranslationKey = keyof (typeof translations)["ru"]

interface I18nContextValue {
  lang: Lang
  setLang: (lang: Lang) => void
  theme: Theme
  setTheme: (theme: Theme) => void
  t: (key: TranslationKey) => string
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ru")
  const [theme, setThemeState] = useState<Theme>("dark")

  useEffect(() => {
    const savedLang = window.localStorage.getItem("app-lang") as Lang | null
    const savedTheme = window.localStorage.getItem("app-theme") as Theme | null
    if (savedLang === "ru" || savedLang === "en") setLangState(savedLang)
    if (savedTheme === "dark" || savedTheme === "light") setThemeState(savedTheme)
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle("light", theme === "light")
    document.documentElement.classList.toggle("dark", theme === "dark")
  }, [theme])

  const setLang = (l: Lang) => {
    setLangState(l)
    window.localStorage.setItem("app-lang", l)
  }

  const setTheme = (t: Theme) => {
    setThemeState(t)
    window.localStorage.setItem("app-theme", t)
  }

  const t = (key: TranslationKey) => translations[lang][key]

  return <I18nContext.Provider value={{ lang, setLang, theme, setTheme, t }}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error("useI18n must be used within I18nProvider")
  return ctx
}
