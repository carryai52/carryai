"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { detectPreferredLang, detectPreferredTheme, LANG_STORAGE_KEY, THEME_STORAGE_KEY, type Lang, type Theme } from "./preferences"
import { extraTranslations } from "./i18n-extra"

export { detectPreferredLang, detectPreferredTheme, type Lang, type Theme } from "./preferences"

const ru = {
  paymentAutoRenew: "Автопродление каждые 30 дней",
  paymentPay: "Перейти к оплате",
  title: "Готов сегодня побеждать?",
  chatSubtitle: "Интеллектуальная платформа анализа спортивных матчей",
  quickWhoWins: "Кто выиграет?",
  quickBestBet: "Подскажи самую выгодную ставку на сегодня",
  quickAnalysis: "Дай анализ игры команды А и команды Б",
  quickBestBetShort: "Выгодная ставка",
  quickAnalysisShort: "Анализ игры",
  placeholder: "Спросите о матче…",
  profile: "Профиль",
  profileNickname: "Никнейм",
  profileChangeAvatar: "Изменить аватар",
  profileRemoveAvatar: "Удалить аватар",
  profileSave: "Сохранить",
  profileSaved: "Профиль сохранён",
  profileAvatarHint: "JPG, PNG или WebP до 5 МБ. Изображение будет уменьшено до 256 × 256.",
  profileUpdateError: "Не удалось сохранить профиль. Проверьте никнейм и изображение.",
  settings: "Настройки",
  pricing: "Тарифы",
  language: "Язык",
  theme: "Тема",
  dark: "Тёмная",
  light: "Светлая",
  chatHistory: "История чатов",
  noChats: "История пока пуста",
  noMessages: "Сообщений пока нет",
  close: "Закрыть",
  tokenPacks: "ПАКЕТЫ ТОКЕНОВ",
  tokens: "токенов",
  tokenOne: "токен",
  tokenFew: "токена",
  tokens10: "10 токенов",
  tokens50: "50 токенов",
  tokens100: "100 токенов",
  perMonth: "/30 дней",
  free: "Free",
  pro: "Pro",
  high: "High",
  freeDesc: "Базовый доступ для знакомства с сервисом",
  proDesc: "Расширенные возможности анализа и прогнозов",
  highDesc: "Максимум аналитики без ограничений",
  choosePlan: "Выбрать",
  currentPlan: "Текущий тариф",
  buy: "Купить",
  paymentPlan: "Тариф",
  paymentTokenPack: "Пакет токенов",
  paymentPlanAccess: "30 дней доступа. Автопродление можно выбрать при оплате.",
  paymentTokenPurchase: "Разовая покупка пакета токенов.",
  paymentCheckout: "Оплата через Whop",
  paymentSecure: "Вы завершите оплату на защищённой странице Whop.",
  paymentReadyUsd: "Whop покажет доступные для вашего региона карты, электронные кошельки, банковские и локальные способы оплаты, а также криптовалюту.",
  paymentReadyLocal: "Whop покажет доступные карты, электронные кошельки, банковские и локальные способы. Оплата будет проведена в валюте",
  paymentCryptoUsdOnly: "Криптовалюта доступна только в отдельной оплате в USD.",
  paymentContinueUsd: "Продолжить: доступные способы и крипто",
  paymentContinueLocal: "Оплатить в своей валюте",
  paymentContinueCrypto: "Оплатить криптовалютой в USD",
  paymentLoadingLocal: "Открываем локальную оплату…",
  paymentLoadingCrypto: "Открываем оплату в криптовалюте…",
  paymentError: "Не удалось начать оплату. Попробуйте ещё раз.",
  analysisInstant: "Instant",
  analysisMedium: "Medium",
  analysisHigh: "High",
  analysisFull: "Full",
  analysisInstantDesc: "Быстрый ответ: вероятность и короткий вывод.",
  analysisMediumDesc: "Стандартный анализ: форма команд и базовые факторы.",
  analysisHighDesc: "Глубокий анализ: форма, составы, новости, личные встречи и риски.",
  analysisFullDesc: "Полный анализ: источники, коэффициенты, личные встречи и расширенные факторы.",
  analysisMode: "Режим анализа",
  yourPlan: "Ваш тариф",
  tokensLeft: "Осталось токенов",
  back: "Назад",
  welcomeTitle: "Добро пожаловать в AiCarry",
  welcomeSubtitle: "Интеллектуальная платформа анализа спортивных матчей",
  welcomeAboutTitle: "О сервисе",
  welcomeAboutText: "AiCarry анализирует предстоящие матчи, форму команд, составы, личные встречи, коэффициенты и актуальные новости, а затем объясняет вероятный исход.",
  welcomePlansTitle: "Тарифные планы",
  welcomePlanFreeDesc: "Базовый доступ для ознакомления с сервисом",
  welcomePlanProDesc: "Расширенный анализ и увеличенный лимит токенов",
  welcomePlanHighDesc: "Максимальная аналитика без ограничений",
  welcomeCostTitle: "Стоимость запросов",
  welcomeCostText: "Каждый запрос оплачивается токенами. Стоимость зависит от выбранного режима анализа:",
  welcomeCostInstant: "Быстрый ответ: вероятность и краткий вывод",
  welcomeCostMedium: "Стандартный анализ: форма команд и базовые факторы",
  welcomeCostHigh: "Глубокий анализ: составы, новости, личные встречи",
  welcomeCostFull: "Полный анализ: источники, коэффициенты, расширенные факторы",
  welcomeToken: "токен",
  welcomeTokens2: "токена",
  welcomeTokens5: "токенов",
  welcomeContinue: "Продолжить",
  welcomeLegalPrefix: "Продолжая, вы соглашаетесь с",
  welcomeLegalAnd: "и",
  welcomeLogin: "Войти",
  welcomeSignup: "Создать аккаунт",
  welcomePlanFreeTokens: "5 токенов при регистрации",
  planTokenAllowance: "{tokens} токенов на 30 дней",
  chatThinking: "AiCarry анализирует…",
  chatError: "Произошла ошибка. Попробуйте ещё раз.",
  newChat: "Новый чат",
  notEnoughTokens: "Недостаточно токенов. Обновите тариф или дождитесь пополнения.",
  tokensEmpty: "Токены закончились. Пополните баланс, чтобы продолжить.",
  tokensShortPrefix: "Для выбранного режима не хватает токенов:",
  chatDisclaimer: "AiCarry может допускать ошибки и не гарантирует результат.",
  stop: "Остановить",
  send: "Отправить",
  copy: "Копировать",
  copied: "Скопировано",
  repeatAnswer: "Повторить ответ",
  repeat: "Повторить",
  jumpToLatest: "К новому ответу",
  responseContinues: "Ответ продолжается",
  sources: "Источники",
  reasoningBusy: "Анализирую данные…",
  reasoningDone: "Как строился анализ",
  processingData: "Обрабатываю данные",
  help: "Справка",
  privacyPolicy: "Privacy Policy",
  termsOfService: "Terms of Service",
  refundPolicy: "Refund Policy",
  support: "Поддержка",
  adminPanel: "Админ-панель",
  home: "На главную",
  updatedAt: "Обновлено 14 июля 2026",
  legalNavigation: "Юридические документы",
  footerCopy: "© 2026 Carry AI. Информационно-аналитический сервис. Прогнозы не гарантируют результат.",
  login: "Войти",
  signup: "Создать аккаунт",
  signInTitle: "Вход в AiCarry",
  signUpTitle: "Создать аккаунт AiCarry",
  phoneIntro: "Укажите номер телефона — мы отправим код подтверждения в Telegram",
  codeIntro: "Введите код, отправленный в Telegram",
  phoneLabel: "Номер телефона",
  countrySearch: "Поиск страны…",
  countrySearchLabel: "Поиск страны",
  countryEmpty: "Ничего не найдено",
  getCode: "Получить код",
  codeTelegramHint: "Код придёт в Telegram. При первом входе откройте бота, нажмите Start и поделитесь контактом — бот сразу пришлёт код.",
  codeSent: "Код отправлен для номера",
  codeLabel: "Код подтверждения",
  openTelegram: "Открыть Telegram и получить код",
  noCodeHint: "Не пришёл код? Откройте бота, нажмите Start и подтвердите номер — код придёт мгновенно.",
  changePhone: "Изменить номер",
  enterTelegramCode: "Введите код из Telegram",
  invalidCode: "Неверный код",
  codeVerifyError: "Ошибка проверки кода. Попробуйте ещё раз.",
  phoneRequired: "Введите номер телефона",
  codeRequestError: "Не удалось отправить код. Попробуйте ещё раз.",
  signupLegal: "Продолжая, вы принимаете Terms of Service и подтверждаете, что ознакомились с Privacy Policy.",
} as const

const en: Record<keyof typeof ru, string> = {
  paymentAutoRenew: "Renew automatically every 30 days",
  paymentPay: "Continue to payment",
  title: "Ready to win today?",
  chatSubtitle: "An intelligent platform for sports match analysis",
  quickWhoWins: "Who will win?",
  quickBestBet: "Suggest the best bet for today",
  quickAnalysis: "Analyze the game between Team A and Team B",
  quickBestBetShort: "Best bet today",
  quickAnalysisShort: "Game analysis",
  placeholder: "Ask about a match…",
  profile: "Profile",
  profileNickname: "Nickname",
  profileChangeAvatar: "Change avatar",
  profileRemoveAvatar: "Remove avatar",
  profileSave: "Save",
  profileSaved: "Profile saved",
  profileAvatarHint: "JPG, PNG or WebP up to 5 MB. The image will be resized to 256 × 256.",
  profileUpdateError: "Could not save the profile. Check the nickname and image.",
  settings: "Settings",
  pricing: "Pricing",
  language: "Language",
  theme: "Theme",
  dark: "Dark",
  light: "Light",
  chatHistory: "Chat history",
  noChats: "No chat history yet",
  noMessages: "No messages yet",
  close: "Close",
  tokenPacks: "TOKEN PACKS",
  tokens: "tokens",
  tokenOne: "token",
  tokenFew: "tokens",
  tokens10: "10 tokens",
  tokens50: "50 tokens",
  tokens100: "100 tokens",
  perMonth: "/30 days",
  free: "Free",
  pro: "Pro",
  high: "High",
  freeDesc: "Basic access to explore the service",
  proDesc: "Advanced analysis and predictions",
  highDesc: "Maximum analytics without limits",
  choosePlan: "Choose",
  currentPlan: "Current plan",
  buy: "Buy",
  paymentPlan: "Plan",
  paymentTokenPack: "Token pack",
  paymentPlanAccess: "30 days of access. Auto-renewal can be selected at checkout.",
  paymentTokenPurchase: "One-time token pack purchase.",
  paymentCheckout: "Checkout with Whop",
  paymentSecure: "You’ll finish payment on Whop’s secure hosted checkout.",
  paymentReadyUsd: "Whop will show eligible card, digital wallet, bank, local payment and crypto options for your region.",
  paymentReadyLocal: "Whop will show eligible card, digital wallet, bank and local payment options. Your local checkout will be charged in",
  paymentCryptoUsdOnly: "Crypto is available only through the separate USD checkout.",
  paymentContinueUsd: "Continue: eligible methods & crypto",
  paymentContinueLocal: "Pay in your currency",
  paymentContinueCrypto: "Pay with crypto in USD",
  paymentLoadingLocal: "Opening local checkout…",
  paymentLoadingCrypto: "Opening crypto checkout…",
  paymentError: "We couldn’t start checkout. Please try again.",
  analysisInstant: "Instant",
  analysisMedium: "Medium",
  analysisHigh: "High",
  analysisFull: "Full",
  analysisInstantDesc: "Quick answer: probability and a short conclusion.",
  analysisMediumDesc: "Standard analysis: team form and basic factors.",
  analysisHighDesc: "Deep analysis: form, lineups, news, head-to-head and risks.",
  analysisFullDesc: "Full analysis: sources, odds, head-to-head and extended factors.",
  analysisMode: "Analysis mode",
  yourPlan: "Your plan",
  tokensLeft: "Tokens left",
  back: "Back",
  welcomeTitle: "Welcome to AiCarry",
  welcomeSubtitle: "An intelligent platform for sports match analysis",
  welcomeAboutTitle: "About the service",
  welcomeAboutText: "AiCarry analyzes upcoming matches, team form, lineups, head-to-head records, odds and current news, then explains the likely outcome.",
  welcomePlansTitle: "Pricing plans",
  welcomePlanFreeDesc: "Basic access to explore the service",
  welcomePlanProDesc: "Advanced analysis and a larger token allowance",
  welcomePlanHighDesc: "Maximum analytics without limits",
  welcomeCostTitle: "Request pricing",
  welcomeCostText: "Each request uses tokens. The cost depends on the selected analysis mode:",
  welcomeCostInstant: "Quick answer: probability and a short conclusion",
  welcomeCostMedium: "Standard analysis: team form and basic factors",
  welcomeCostHigh: "Deep analysis: lineups, news and head-to-head records",
  welcomeCostFull: "Full analysis: sources, odds and extended factors",
  welcomeToken: "token",
  welcomeTokens2: "tokens",
  welcomeTokens5: "tokens",
  welcomeContinue: "Continue",
  welcomeLegalPrefix: "By continuing, you agree to the",
  welcomeLegalAnd: "and",
  welcomeLogin: "Log in",
  welcomeSignup: "Create account",
  welcomePlanFreeTokens: "5 tokens at sign-up",
  planTokenAllowance: "{tokens} tokens for 30 days",
  chatThinking: "AiCarry is analyzing…",
  chatError: "Something went wrong. Please try again.",
  newChat: "New chat",
  notEnoughTokens: "Not enough tokens. Upgrade your plan or wait for a refill.",
  tokensEmpty: "You are out of tokens. Top up your balance to continue.",
  tokensShortPrefix: "More tokens are required for this mode:",
  chatDisclaimer: "AiCarry may make mistakes and does not guarantee results.",
  stop: "Stop",
  send: "Send",
  copy: "Copy",
  copied: "Copied",
  repeatAnswer: "Regenerate response",
  repeat: "Retry",
  jumpToLatest: "Jump to latest",
  responseContinues: "Response is streaming",
  sources: "Sources",
  reasoningBusy: "Analyzing data…",
  reasoningDone: "How the analysis was built",
  processingData: "Processing data",
  help: "Help",
  privacyPolicy: "Privacy Policy",
  termsOfService: "Terms of Service",
  refundPolicy: "Refund Policy",
  support: "Support",
  adminPanel: "Admin panel",
  home: "Home",
  updatedAt: "Updated July 14, 2026",
  legalNavigation: "Legal documents",
  footerCopy: "© 2026 Carry AI. Information and analytics service. Predictions do not guarantee results.",
  login: "Log in",
  signup: "Create account",
  signInTitle: "Log in to AiCarry",
  signUpTitle: "Create an AiCarry account",
  phoneIntro: "Enter your phone number and we will send a verification code in Telegram",
  codeIntro: "Enter the code sent in Telegram",
  phoneLabel: "Phone number",
  countrySearch: "Search country…",
  countrySearchLabel: "Search country",
  countryEmpty: "No countries found",
  getCode: "Get code",
  codeTelegramHint: "The code arrives in Telegram. On your first login, open the bot, tap Start and share your contact — the bot will send the code immediately.",
  codeSent: "Code sent for",
  codeLabel: "Verification code",
  openTelegram: "Open Telegram and get the code",
  noCodeHint: "No code? Open the bot, tap Start and confirm your number — the code will arrive immediately.",
  changePhone: "Change number",
  enterTelegramCode: "Enter the code from Telegram",
  invalidCode: "Invalid code",
  codeVerifyError: "Could not verify the code. Please try again.",
  phoneRequired: "Enter your phone number",
  codeRequestError: "Could not send the code. Please try again.",
  signupLegal: "By continuing, you accept the Terms of Service and confirm that you have read the Privacy Policy.",
}

export type TranslationKey = keyof typeof ru
const translations: Record<Lang, Record<TranslationKey, string>> = { ru, en, ...extraTranslations }

export function getTranslation(lang: Lang, key: TranslationKey): string {
  return translations[lang][key]
}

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
  const [theme, setThemeState] = useState<Theme>(() => (
    typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light"
  ))

  useEffect(() => {
    const browserLanguages = navigator.languages?.length ? navigator.languages : [navigator.language]
    const nextLang = detectPreferredLang(browserLanguages, localStorage.getItem(LANG_STORAGE_KEY))
    const nextTheme = detectPreferredTheme(localStorage.getItem(THEME_STORAGE_KEY))
    setLangState(nextLang)
    setThemeState(nextTheme)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  useEffect(() => {
    document.documentElement.classList.toggle("light", theme === "light")
    document.documentElement.classList.toggle("dark", theme === "dark")
    document.documentElement.style.colorScheme = theme
  }, [theme])

  const setLang = (next: Lang) => {
    setLangState(next)
    localStorage.setItem(LANG_STORAGE_KEY, next)
  }

  const setTheme = (next: Theme) => {
    setThemeState(next)
    localStorage.setItem(THEME_STORAGE_KEY, next)
  }

  return <I18nContext.Provider value={{ lang, setLang, theme, setTheme, t: (key) => getTranslation(lang, key) }}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const context = useContext(I18nContext)
  if (!context) throw new Error("useI18n must be used within I18nProvider")
  return context
}
