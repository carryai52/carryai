"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import { ArrowUp, BarChart3, Check, ChevronDown, CircleStop, Coins, Gauge, Plus, Trophy, TrendingUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AicarryLogo } from "@/components/aicarry-logo"
import { ChatMessages } from "@/components/chat-messages"
import { ParticleOrb } from "@/components/particle-orb"
import { useI18n, type TranslationKey } from "@/lib/i18n"
import { MODE_COST, selectAffordableMode } from "@/lib/ai/chat-policy"
import type { AnalysisMode, CarryUIMessage, ClarificationOption, UsageData } from "@/lib/ai/types"
import { resolveClarificationAction } from "@/lib/ai/clarification"
import { resolveClientTimeZone, TIME_ZONE_PREFERENCE_EVENT } from "@/lib/preferences"

const chatTransport = new DefaultChatTransport({ api: "/api/chat" })

interface FeaturedMatch {
  id: string
  sportKey?: string
  sport: string
  tournament: string
  home: string
  away: string
  startTime: string
  label: string
  prompt: string
}

type FeaturedMatchHint = {
  id: string
  sportKey: string
  sport: string
  tournament: string
  home: string
  away: string
  startTime: string
}

const ANALYSIS_MODES: { id: AnalysisMode; labelKey: TranslationKey; descKey: TranslationKey }[] = [
  { id: "instant", labelKey: "analysisInstant", descKey: "analysisInstantDesc" },
  { id: "medium", labelKey: "analysisMedium", descKey: "analysisMediumDesc" },
  { id: "high", labelKey: "analysisHigh", descKey: "analysisHighDesc" },
  { id: "full", labelKey: "analysisFull", descKey: "analysisFullDesc" },
]

export function ChatArea({ initialTokens, guest = false }: { initialTokens: number; guest?: boolean }) {
  const { t, lang } = useI18n()
  const router = useRouter()
  const [tokens, setTokens] = useState(initialTokens)
  const [inputValue, setInputValue] = useState("")
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>(() => selectAffordableMode(initialTokens, "medium") ?? "instant")
  const [modeMenuOpen, setModeMenuOpen] = useState(false)
  const [tokensError, setTokensError] = useState(false)
  const [clarificationPlaceholder, setClarificationPlaceholder] = useState<string | null>(null)
  const [featuredMatch, setFeaturedMatch] = useState<FeaturedMatch | null>(null)
  const [featuredMatchHint, setFeaturedMatchHint] = useState<FeaturedMatchHint | null>(null)
  const [timeZone, setTimeZone] = useState<string | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const modeMenuRef = useRef<HTMLDivElement>(null)
  const chatIdRef = useRef<number | null>(null)
  const lastSubmittedFeaturedMatchRef = useRef<FeaturedMatchHint | null>(null)

  const { messages, sendMessage, regenerate, stop, status, setMessages } = useChat<CarryUIMessage>({
    transport: chatTransport,
    onData: (part) => {
      if (part.type === "data-chatId") chatIdRef.current = (part.data as { chatId: number }).chatId
      if (part.type === "data-usage") setTokens((part.data as UsageData).remainingTokens)
    },
    onError: (error) => {
      if (error.message.includes("not_enough_tokens") || error.message.includes("402")) setTokensError(true)
    },
  })

  const hasMessages = messages.length > 0
  const isBusy = status === "submitted" || status === "streaming"
  const selectedCost = MODE_COST[analysisMode]
  const canSend = guest || tokens >= selectedCost
  const currentMode = ANALYSIS_MODES.find((mode) => mode.id === analysisMode)!

  useEffect(() => {
    if (guest || tokens >= selectedCost) return
    const fallback = selectAffordableMode(tokens, analysisMode)
    if (fallback) setAnalysisMode(fallback)
  }, [analysisMode, guest, selectedCost, tokens])

  useEffect(() => {
    const applyTimeZone = () => {
      setTimeZone(resolveClientTimeZone())
    }
    applyTimeZone()
    window.addEventListener(TIME_ZONE_PREFERENCE_EVENT, applyTimeZone)
    return () => window.removeEventListener(TIME_ZONE_PREFERENCE_EVENT, applyTimeZone)
  }, [])

  useEffect(() => {
    if (!modeMenuOpen) return
    const close = (event: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(event.target as Node)) setModeMenuOpen(false)
    }
    document.addEventListener("mousedown", close)
    return () => document.removeEventListener("mousedown", close)
  }, [modeMenuOpen])

  useEffect(() => {
    if (!timeZone) return
    const controller = new AbortController()
    let refreshTimer: number | undefined
    let active = true
    const loadFeaturedMatch = async () => {
      let refreshDelay = 5 * 60 * 1000
      try {
        const response = await fetch(`/api/sports/featured-match?locale=${encodeURIComponent(lang)}&timeZone=${encodeURIComponent(timeZone)}`, {
          cache: "no-store",
          signal: controller.signal,
        })
        if (!response.ok) return
        const payload = await response.json() as { match?: FeaturedMatch | null; refreshAt?: string }
        setFeaturedMatch(payload.match ?? null)
        const refreshAt = payload.refreshAt ? Date.parse(payload.refreshAt) : Number.NaN
        if (Number.isFinite(refreshAt)) {
          refreshDelay = Math.min(Math.max(refreshAt - Date.now(), 30_000), 5 * 60 * 1000)
        }
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) setFeaturedMatch(null)
      } finally {
        if (active) refreshTimer = window.setTimeout(loadFeaturedMatch, refreshDelay)
      }
    }
    void loadFeaturedMatch()
    return () => {
      active = false
      controller.abort()
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer)
    }
  }, [lang, timeZone])

  const resizeInput = () => {
    const element = inputRef.current
    if (!element) return
    element.style.height = "auto"
    element.style.height = `${Math.min(element.scrollHeight, 180)}px`
  }

  const submitMessage = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || isBusy) return
    if (guest) {
      router.push("/sign-in?mode=signup")
      return
    }
    if (!canSend) {
      setTokensError(true)
      return
    }
    const submittedFeaturedMatch = featuredMatchHint ?? undefined
    lastSubmittedFeaturedMatchRef.current = submittedFeaturedMatch ?? null
    setTokensError(false)
    sendMessage({ text: trimmed }, { body: { mode: analysisMode, chatId: chatIdRef.current ?? undefined, locale: lang, timeZone: timeZone ?? resolveClientTimeZone(), featuredMatch: submittedFeaturedMatch } })
    setInputValue("")
    setFeaturedMatchHint(null)
    setClarificationPlaceholder(null)
    requestAnimationFrame(resizeInput)
  }

  const repeatLastAnswer = () => {
    if (isBusy || !canSend) {
      setTokensError(!canSend)
      return
    }
    regenerate({ body: { mode: analysisMode, chatId: chatIdRef.current ?? undefined, regenerate: true, locale: lang, timeZone: timeZone ?? resolveClientTimeZone(), featuredMatch: lastSubmittedFeaturedMatchRef.current ?? undefined } })
  }

  const startNewChat = () => {
    chatIdRef.current = null
    lastSubmittedFeaturedMatchRef.current = null
    setFeaturedMatchHint(null)
    setTokensError(false)
    setMessages([])
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const insertPrompt = (text: string, matchHint: FeaturedMatchHint | null = null) => {
    setInputValue(text)
    setFeaturedMatchHint(matchHint)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      resizeInput()
    })
  }

  const handleClarification = (option: ClarificationOption) => {
    const action = resolveClarificationAction(option)
    if (action.kind === "send") return submitMessage(action.text)
    setInputValue("")
    setClarificationPlaceholder(action.placeholder ?? t("placeholder"))
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const shortage = Math.max(selectedCost - tokens, 0)
  const balanceLabel = useMemo(() => {
    if (lang !== "ru") return `${tokens} ${tokens === 1 ? t("tokenOne") : t("tokens")}`
    const mod10 = tokens % 10
    const mod100 = tokens % 100
    const label = mod10 === 1 && mod100 !== 11 ? t("tokenOne") : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? t("tokenFew") : t("tokens")
    return `${tokens} ${label}`
  }, [lang, t, tokens])

  return (
    <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground">
      <div className="grid-background pointer-events-none absolute inset-0 opacity-55" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-2/3 bg-gradient-to-b from-muted/35 via-muted/10 to-transparent" />

      <AicarryLogo className="absolute left-5 top-5 z-20 h-7" />
      <div className="absolute right-4 top-4 z-20 flex items-center gap-2">
        <span className="btn-3d inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/90 px-3 py-1.5 text-xs font-medium text-secondary-foreground shadow-lg backdrop-blur-xl">
          <Coins className="h-3.5 w-3.5" />
          {balanceLabel}
        </span>
        {hasMessages && (
          <Button variant="outline" size="sm" className="btn-3d btn-glow rounded-full bg-secondary/90 text-secondary-foreground shadow-lg backdrop-blur-xl" onClick={startNewChat} disabled={isBusy}>
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">{t("newChat")}</span>
          </Button>
        )}
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col pt-14">
        {hasMessages ? (
          <ChatMessages messages={messages} status={status} onClarify={handleClarification} onRegenerate={repeatLastAnswer} onFollowUp={submitMessage} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5 py-5 text-center sm:py-8">
            <div className="relative"><ParticleOrb /></div>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{t("title")}</h1>
            <p className="mt-3 max-w-lg text-sm leading-6 text-muted-foreground">{t("chatSubtitle")}</p>
            <div className="mt-7 flex max-w-2xl flex-wrap justify-center gap-2.5">
              <button title={featuredMatch?.label} className="btn-3d btn-glow max-w-full rounded-full border border-border/70 bg-gradient-to-br from-secondary/95 to-secondary/70 px-4 py-2 text-sm font-medium text-secondary-foreground shadow-lg backdrop-blur-sm hover:from-secondary/80 hover:to-accent" onClick={() => insertPrompt(featuredMatch?.prompt ?? t("quickWhoWins"), featuredMatch ? { id: featuredMatch.id, sportKey: featuredMatch.sportKey ?? "", sport: featuredMatch.sport, tournament: featuredMatch.tournament, home: featuredMatch.home, away: featuredMatch.away, startTime: featuredMatch.startTime } : null)}><Trophy className="mr-2 inline h-4 w-4" />{featuredMatch?.label ?? t("quickWhoWins")}</button>
              <button className="btn-3d btn-glow rounded-full border border-border/70 bg-gradient-to-br from-secondary/95 to-secondary/70 px-4 py-2 text-sm font-medium text-secondary-foreground shadow-lg backdrop-blur-sm hover:from-secondary/80 hover:to-accent" onClick={() => insertPrompt(t("quickBestBet"))}><TrendingUp className="mr-2 inline h-4 w-4" />{t("quickBestBetShort")}</button>
              <button className="btn-3d btn-glow rounded-full border border-border/70 bg-gradient-to-br from-secondary/95 to-secondary/70 px-4 py-2 text-sm font-medium text-secondary-foreground shadow-lg backdrop-blur-sm hover:from-secondary/80 hover:to-accent" onClick={() => insertPrompt(t("quickAnalysis"))}><BarChart3 className="mr-2 inline h-4 w-4" />{t("quickAnalysisShort")}</button>
            </div>
          </div>
        )}

        <div className="shrink-0 bg-gradient-to-t from-background via-background to-transparent px-3 pb-3 pt-5 sm:px-5 sm:pb-5">
          <div className="mx-auto max-w-3xl">
            {tokensError && (
              <div role="alert" className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-foreground">
                <span>{tokens === 0 ? t("tokensEmpty") : `${t("tokensShortPrefix")} ${shortage}`}</span>
                <button className="shrink-0 text-xs font-semibold underline underline-offset-4" onClick={() => setTokensError(false)}>{t("close")}</button>
              </div>
            )}
            <div className="input-3d rounded-[24px] border border-border bg-card/95 p-2 shadow-2xl backdrop-blur-xl focus-within:border-ring/40">
              <textarea ref={inputRef} rows={1} value={inputValue} onChange={(event) => { setInputValue(event.target.value); setFeaturedMatchHint(null); resizeInput() }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); submitMessage(inputValue) } }} placeholder={clarificationPlaceholder ?? t("placeholder")} className="no-scrollbar max-h-[180px] min-h-11 w-full resize-none bg-transparent px-3 py-2 text-[15px] leading-6 text-foreground outline-none placeholder:text-muted-foreground" />
              <div className="flex items-center justify-between gap-2 px-1">
                <div ref={modeMenuRef} className="relative">
                  <button type="button" aria-label={t("analysisMode")} className="btn-3d flex h-9 items-center gap-1.5 rounded-full border border-border bg-secondary/80 px-3 text-xs font-medium text-secondary-foreground hover:bg-accent" onClick={() => setModeMenuOpen((open) => !open)}><Gauge className="h-3.5 w-3.5" />{t(currentMode.labelKey)} · {selectedCost}<ChevronDown className="h-3 w-3" /></button>
                  {modeMenuOpen && <div className="absolute bottom-full left-0 mb-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-2xl">
                    {ANALYSIS_MODES.map((mode) => { const cost = MODE_COST[mode.id]; const affordable = guest || tokens >= cost; return <button key={mode.id} type="button" disabled={!affordable} className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition ${analysisMode === mode.id ? "bg-accent" : "hover:bg-secondary"} disabled:cursor-not-allowed disabled:opacity-40`} onClick={() => { setAnalysisMode(mode.id); setModeMenuOpen(false); setTokensError(false) }}><span className="mt-0.5 flex h-4 w-4 items-center justify-center">{analysisMode === mode.id && <Check className="h-3.5 w-3.5" />}</span><span className="min-w-0 flex-1"><span className="block text-sm font-medium text-foreground">{t(mode.labelKey)}</span><span className="block text-xs leading-5 text-muted-foreground">{t(mode.descKey)}</span></span><span className="rounded-full bg-secondary px-2 py-1 text-[11px] text-secondary-foreground">{cost}</span></button> })}
                  </div>}
                </div>
                {isBusy ? <Button size="icon" className="btn-3d h-9 w-9 rounded-full" onClick={stop} aria-label={t("stop")}><CircleStop className="h-4 w-4" /></Button> : <Button size="icon" disabled={!inputValue.trim() || !canSend} className="btn-3d btn-glow h-9 w-9 rounded-full" onClick={() => submitMessage(inputValue)} aria-label={t("send")}><ArrowUp className="h-4 w-4" /></Button>}
              </div>
            </div>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">{t("chatDisclaimer")}</p>
          </div>
        </div>
      </div>
    </main>
  )
}
