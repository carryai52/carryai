"use client"

import { useEffect, useMemo, useRef, useState } from "react"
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

const chatTransport = new DefaultChatTransport({ api: "/api/chat" })

const ANALYSIS_MODES: { id: AnalysisMode; labelKey: TranslationKey; descKey: TranslationKey }[] = [
  { id: "instant", labelKey: "analysisInstant", descKey: "analysisInstantDesc" },
  { id: "medium", labelKey: "analysisMedium", descKey: "analysisMediumDesc" },
  { id: "high", labelKey: "analysisHigh", descKey: "analysisHighDesc" },
  { id: "full", labelKey: "analysisFull", descKey: "analysisFullDesc" },
]

export function ChatArea({ initialTokens }: { initialTokens: number }) {
  const { t } = useI18n()
  const [tokens, setTokens] = useState(initialTokens)
  const [inputValue, setInputValue] = useState("")
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>(() => selectAffordableMode(initialTokens, "medium") ?? "instant")
  const [modeMenuOpen, setModeMenuOpen] = useState(false)
  const [tokensError, setTokensError] = useState(false)
  const [clarificationPlaceholder, setClarificationPlaceholder] = useState<string | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const modeMenuRef = useRef<HTMLDivElement>(null)
  const chatIdRef = useRef<number | null>(null)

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
  const canSend = tokens >= selectedCost
  const currentMode = ANALYSIS_MODES.find((mode) => mode.id === analysisMode)!

  useEffect(() => {
    if (tokens >= selectedCost) return
    const fallback = selectAffordableMode(tokens, analysisMode)
    if (fallback) setAnalysisMode(fallback)
  }, [analysisMode, selectedCost, tokens])

  useEffect(() => {
    if (!modeMenuOpen) return
    const close = (event: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(event.target as Node)) setModeMenuOpen(false)
    }
    document.addEventListener("mousedown", close)
    return () => document.removeEventListener("mousedown", close)
  }, [modeMenuOpen])

  const resizeInput = () => {
    const element = inputRef.current
    if (!element) return
    element.style.height = "auto"
    element.style.height = `${Math.min(element.scrollHeight, 180)}px`
  }

  const submitMessage = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || isBusy) return
    if (!canSend) {
      setTokensError(true)
      return
    }
    setTokensError(false)
    sendMessage({ text: trimmed }, { body: { mode: analysisMode, chatId: chatIdRef.current ?? undefined } })
    setInputValue("")
    setClarificationPlaceholder(null)
    requestAnimationFrame(resizeInput)
  }

  const repeatLastAnswer = () => {
    if (isBusy || !canSend) {
      setTokensError(!canSend)
      return
    }
    regenerate({ body: { mode: analysisMode, chatId: chatIdRef.current ?? undefined, regenerate: true } })
  }

  const startNewChat = () => {
    chatIdRef.current = null
    setTokensError(false)
    setMessages([])
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const insertPrompt = (text: string) => {
    setInputValue(text)
    requestAnimationFrame(() => { inputRef.current?.focus(); resizeInput() })
  }

  const handleClarification = (option: ClarificationOption) => {
    const action = resolveClarificationAction(option)
    if (action.kind === "send") return submitMessage(action.text)
    setInputValue("")
    setClarificationPlaceholder(action.placeholder ?? t("placeholder"))
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const shortage = Math.max(selectedCost - tokens, 0)
  const balanceLabel = useMemo(() => `${tokens} ${tokens === 1 ? "токен" : tokens > 1 && tokens < 5 ? "токена" : "токенов"}`, [tokens])

  return (
    <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[#08090b]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_15%,rgba(255,255,255,.06),transparent_32%),linear-gradient(rgba(255,255,255,.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.025)_1px,transparent_1px)] bg-[size:auto,56px_56px,56px_56px]" />

      <header className="relative z-20 flex h-16 shrink-0 items-center justify-between border-b border-white/8 bg-black/30 px-4 pl-16 backdrop-blur-xl md:pl-5">
        <AicarryLogo className="h-6" />
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-300"><Coins className="h-3.5 w-3.5" />{balanceLabel}</span>
          {hasMessages && <Button variant="ghost" size="sm" className="rounded-full text-zinc-300 hover:bg-white/10 hover:text-white" onClick={startNewChat} disabled={isBusy}><Plus className="h-4 w-4" /><span className="hidden sm:inline">{t("newChat")}</span></Button>}
        </div>
      </header>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        {hasMessages ? (
          <ChatMessages messages={messages} status={status} onClarify={handleClarification} onRegenerate={repeatLastAnswer} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5 py-10 text-center">
            <div className="relative scale-75 sm:scale-90"><ParticleOrb /></div>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Что разберём сегодня?</h1>
            <p className="mt-3 max-w-lg text-sm leading-6 text-zinc-500">Назовите команды и турнир — aicarry найдёт матч, проверит данные и объяснит прогноз.</p>
            <div className="mt-7 flex max-w-2xl flex-wrap justify-center gap-2">
              <button className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-zinc-300 transition hover:bg-white/10 hover:text-white" onClick={() => insertPrompt(t("quickWhoWins"))}><Trophy className="mr-2 inline h-4 w-4" />{t("quickWhoWins")}</button>
              <button className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-zinc-300 transition hover:bg-white/10 hover:text-white" onClick={() => insertPrompt(t("quickBestBet"))}><TrendingUp className="mr-2 inline h-4 w-4" />{t("quickBestBetShort")}</button>
              <button className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-zinc-300 transition hover:bg-white/10 hover:text-white" onClick={() => insertPrompt(t("quickAnalysis"))}><BarChart3 className="mr-2 inline h-4 w-4" />{t("quickAnalysisShort")}</button>
            </div>
          </div>
        )}

        <div className="shrink-0 bg-gradient-to-t from-[#08090b] via-[#08090b] to-transparent px-3 pb-3 pt-5 sm:px-5 sm:pb-5">
          <div className="mx-auto max-w-3xl">
            {(tokensError || !canSend) && (
              <div role="alert" className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-amber-400/20 bg-amber-400/8 px-4 py-2.5 text-sm text-amber-100">
                <span>{tokens === 0 ? "Токены закончились. Пополните баланс, чтобы продолжить." : `Для ${t(currentMode.labelKey)} не хватает ${shortage} токен${shortage === 1 ? "а" : "ов"}.`}</span>
                <button className="shrink-0 text-xs font-semibold underline underline-offset-4" onClick={() => setTokensError(false)}>Закрыть</button>
              </div>
            )}
            <div className="rounded-[24px] border border-white/12 bg-[#14161a]/95 p-2 shadow-2xl shadow-black/40 backdrop-blur-xl focus-within:border-white/25">
              <textarea ref={inputRef} rows={1} value={inputValue} onChange={(event) => { setInputValue(event.target.value); resizeInput() }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); submitMessage(inputValue) } }} placeholder={clarificationPlaceholder ?? "Спросите о матче…"} className="no-scrollbar max-h-[180px] min-h-11 w-full resize-none bg-transparent px-3 py-2 text-[15px] leading-6 text-white outline-none placeholder:text-zinc-600" />
              <div className="flex items-center justify-between gap-2 px-1">
                <div ref={modeMenuRef} className="relative">
                  <button type="button" aria-label={t("analysisMode")} className="flex h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 text-xs font-medium text-zinc-300 transition hover:bg-white/10" onClick={() => setModeMenuOpen((open) => !open)}><Gauge className="h-3.5 w-3.5" />{t(currentMode.labelKey)} · {selectedCost}<ChevronDown className="h-3 w-3" /></button>
                  {modeMenuOpen && <div className="absolute bottom-full left-0 mb-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-white/10 bg-[#17191d] p-1.5 shadow-2xl">
                    {ANALYSIS_MODES.map((mode) => { const cost = MODE_COST[mode.id]; const affordable = tokens >= cost; return <button key={mode.id} type="button" disabled={!affordable} className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition ${analysisMode === mode.id ? "bg-white/10" : "hover:bg-white/5"} disabled:cursor-not-allowed disabled:opacity-40`} onClick={() => { setAnalysisMode(mode.id); setModeMenuOpen(false); setTokensError(false) }}><span className="mt-0.5 flex h-4 w-4 items-center justify-center">{analysisMode === mode.id && <Check className="h-3.5 w-3.5" />}</span><span className="min-w-0 flex-1"><span className="block text-sm font-medium text-white">{t(mode.labelKey)}</span><span className="block text-xs leading-5 text-zinc-500">{t(mode.descKey)}</span></span><span className="rounded-full bg-white/8 px-2 py-1 text-[11px] text-zinc-300">{cost}</span></button> })}
                  </div>}
                </div>
                {isBusy ? <Button size="icon" className="h-9 w-9 rounded-full bg-white text-black hover:bg-zinc-200" onClick={stop} aria-label="Остановить"><CircleStop className="h-4 w-4" /></Button> : <Button size="icon" disabled={!inputValue.trim() || !canSend} className="h-9 w-9 rounded-full bg-white text-black hover:bg-zinc-200 disabled:bg-zinc-700 disabled:text-zinc-500" onClick={() => submitMessage(inputValue)} aria-label="Отправить"><ArrowUp className="h-4 w-4" /></Button>}
              </div>
            </div>
            <p className="mt-2 text-center text-[11px] text-zinc-600">AI может ошибаться. Проверяйте важные решения по источникам.</p>
          </div>
        </div>
      </div>
    </main>
  )
}
