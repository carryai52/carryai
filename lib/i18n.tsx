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
    quickBestBetShort: "Выгодная ставка",
    quickAnalysisShort: "Анализ игры",
    analysisInstant: "Instant",
    analysisMedium: "Medium",
    analysisHigh: "High",
    analysisFull: "Full",
    analysisInstantDesc: "Быстрый ответ: вероятность и короткий вывод.",
    analysisMediumDesc: "Обычный анализ: форма команд и базовые факторы.",
    analysisHighDesc: "Глубокий анализ: форма, составы, новости, личные встречи и риски.",
    analysisFullDesc: "Полный анализ: источники, карты, коэффициенты, личные встречи и расширенные факторы.",
    analysisMode: "Режим анализа",
    yourPlan: "Ваш тариф",
    tokensLeft: "Осталось токенов",
    userName: "Пользователь",
    back: "Назад",
    demoAnswer: "Это демонстрационный ответ ассистента.",
    welcomeTitle: "Добро пожаловать в CarryAI",
    welcomeSubtitle: "Интеллектуальная платформа анализа спортивных матчей",
    welcomeAboutTitle: "О сервисе",
    welcomeAboutText:
      "CarryAI — это аналитическая система на основе искусственного интеллекта, которая анализирует предстоящие матчи и рассчитывает вероятность победы каждой из команд. Система учитывает форму команд, составы, статистику личных встреч и актуальные новости.",
    welcomePlansTitle: "Тарифные планы",
    welcomePlanFreeDesc: "Базовый доступ для ознакомления с сервисом",
    welcomePlanProDesc: "Расширенный анализ и увеличенный лимит токенов",
    welcomePlanHighDesc: "Максимальная аналитика без ограничений",
    welcomeCostTitle: "Стоимость запросов",
    welcomeCostText:
      "Каждый запрос оплачивается токенами. Стоимость зависит от выбранного режима анализа:",
    welcomeCostInstant: "Быстрый ответ: вероятность и краткий вывод",
    welcomeCostMedium: "Стандартный анализ: форма команд и базовые факторы",
    welcomeCostHigh: "Глубокий анализ: составы, новости, личные встречи",
    welcomeCostFull: "Полный анализ: источники, коэффициенты, расширенные факторы",
    welcomeToken: "токен",
    welcomeTokens2: "токена",
    welcomeTokens5: "токенов",
    welcomeStart: "Начать работу",
    welcomePlanFreeTokens: "5 токенов при регистрации",
    welcomePlanProTokens: "50 токенов в месяц",
    welcomePlanHighTokens: "100 токенов в месяц",
    chatThinking: "CarryAI анализирует...",
    chatError: "Произошла ошибка. Попробуйте ещё раз.",
    newChat: "Новый чат",
    notEnoughTokens: "Недостаточно токенов. Обновите тариф или дождитесь пополнения.",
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
    quickBestBetShort: "Best bet today",
    quickAnalysisShort: "Game analysis",
    analysisInstant: "Instant",
    analysisMedium: "Medium",
    analysisHigh: "High",
    analysisFull: "Full",
    analysisInstantDesc: "Quick answer: probability and a short conclusion.",
    analysisMediumDesc: "Standard analysis: team form and basic factors.",
    analysisHighDesc: "Deep analysis: form, lineups, news, head-to-head and risks.",
    analysisFullDesc: "Full analysis: sources, maps, odds, head-to-head and extended factors.",
    analysisMode: "Analysis mode",
    yourPlan: "Your plan",
    tokensLeft: "Tokens left",
    userName: "User",
    back: "Back",
    demoAnswer: "This is a demo assistant answer.",
    welcomeTitle: "Welcome to CarryAI",
    welcomeSubtitle: "An intelligent platform for sports match analysis",
    welcomeAboutTitle: "About the service",
    welcomeAboutText:
      "CarryAI is an AI-powered analytical system that analyzes upcoming matches and calculates the probability of victory for each team. The system takes into account team form, lineups, head-to-head statistics and current news.",
    welcomePlansTitle: "Pricing plans",
    welcomePlanFreeDesc: "Basic access to explore the service",
    welcomePlanProDesc: "Advanced analysis and an increased token limit",
    welcomePlanHighDesc: "Maximum analytics with no limits",
    welcomeCostTitle: "Request pricing",
    welcomeCostText:
      "Each request is paid with tokens. The cost depends on the selected analysis mode:",
    welcomeCostInstant: "Quick answer: probability and a short conclusion",
    welcomeCostMedium: "Standard analysis: team form and basic factors",
    welcomeCostHigh: "Deep analysis: lineups, news, head-to-head records",
    welcomeCostFull: "Full analysis: sources, odds, extended factors",
    welcomeToken: "token",
    welcomeTokens2: "tokens",
    welcomeTokens5: "tokens",
    welcomeStart: "Get started",
    welcomePlanFreeTokens: "5 tokens at sign-up",
    welcomePlanProTokens: "50 tokens per month",
    welcomePlanHighTokens: "100 tokens per month",
    chatThinking: "CarryAI is analyzing...",
    chatError: "Something went wrong. Please try again.",
    newChat: "New chat",
    notEnoughTokens: "Not enough tokens. Upgrade your plan or wait for a refill.",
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
