"use client"

import { Trophy, TrendingUp, BarChart3, Mic, ArrowUp, X, Check, Gauge, ChevronDown, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useEffect, useRef, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import { ParticleOrb } from "@/components/particle-orb"
import { ChatMessages } from "@/components/chat-messages"
import { useI18n, type TranslationKey } from "@/lib/i18n"
import type { AnalysisMode, CarryUIMessage, ClarificationOption } from "@/lib/ai/types"
import { resolveClarificationAction } from "@/lib/ai/clarification"

const chatTransport = new DefaultChatTransport({ api: "/api/chat" })

const ANALYSIS_MODES: { id: AnalysisMode; labelKey: TranslationKey; descKey: TranslationKey }[] = [
  { id: "instant", labelKey: "analysisInstant", descKey: "analysisInstantDesc" },
  { id: "medium", labelKey: "analysisMedium", descKey: "analysisMediumDesc" },
  { id: "high", labelKey: "analysisHigh", descKey: "analysisHighDesc" },
  { id: "full", labelKey: "analysisFull", descKey: "analysisFullDesc" },
]

export function ChatArea() {
  const { t } = useI18n()
  const [isRecording, setIsRecording] = useState(false)
  const [inputValue, setInputValue] = useState("")
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("medium")
  const [modeMenuOpen, setModeMenuOpen] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const modeMenuRef = useRef<HTMLDivElement>(null)
  const chatIdRef = useRef<number | null>(null)
  const [tokensError, setTokensError] = useState(false)
  const [clarificationPlaceholder, setClarificationPlaceholder] = useState<string | null>(null)

  const { messages, sendMessage, status, setMessages } = useChat<CarryUIMessage>({
    transport: chatTransport,
    onData: (part) => {
      if (part.type === "data-chatId") {
        chatIdRef.current = (part.data as { chatId: number }).chatId
      }
    },
    onError: (error) => {
      if (error.message.includes("not_enough_tokens") || error.message.includes("402")) {
        setTokensError(true)
      }
    },
  })

  const hasMessages = messages.length > 0
  const isBusy = status === "submitted" || status === "streaming"

  const submitMessage = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || isBusy) return
    setTokensError(false)
    sendMessage(
      { text: trimmed },
      { body: { mode: analysisMode, chatId: chatIdRef.current ?? undefined } },
    )
    setInputValue("")
    setClarificationPlaceholder(null)
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (el) {
        el.style.height = "auto"
      }
    })
  }

  const startNewChat = () => {
    chatIdRef.current = null
    setTokensError(false)
    setMessages([])
  }

  const resizeInput = () => {
    const el = inputRef.current
    if (el) {
      el.style.height = "auto"
      el.style.height = `${Math.min(el.scrollHeight, 200)}px`
    }
  }

  useEffect(() => {
    if (!modeMenuOpen) return
    const onClick = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false)
      }
    }
    document.addEventListener("mousedown", onClick)
    return () => document.removeEventListener("mousedown", onClick)
  }, [modeMenuOpen])

  const insertPrompt = (text: string) => {
    setInputValue(text)
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(text.length, text.length)
        resizeInput()
      }
    })
  }

  const handleClarification = (option: ClarificationOption) => {
    const action = resolveClarificationAction(option)
    if (action.kind === "send") {
      submitMessage(action.text)
      return
    }

    setInputValue("")
    setClarificationPlaceholder(action.placeholder ?? t("placeholder"))
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const currentMode = ANALYSIS_MODES.find((m) => m.id === analysisMode)!

  return (
    <main className="flex-1 flex flex-col relative overflow-hidden">
      <div className="absolute inset-0 bg-background" />

      {/* Animated gradient orbs for shader effect */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="shader-orb shader-orb-1" />
        <div className="shader-orb shader-orb-2" />
        <div className="shader-orb shader-orb-3" />
      </div>

      {/* Animated grid overlay */}
      <div className="absolute inset-0 opacity-[0.15] grid-background" />

      {/* Noise texture for depth */}
      <div
        className="absolute inset-0 opacity-[0.03] mix-blend-soft-light pointer-events-none"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 400 400' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
        }}
      />

      {/* Main Content */}
      <div
        className={`relative z-10 flex-1 flex flex-col items-center px-6 pb-6 min-h-0 ${
          hasMessages ? "justify-end" : "justify-center"
        }`}
      >
        {hasMessages && (
          <>
            <div className="absolute top-4 left-6 z-20">
              <Button
                variant="secondary"
                size="sm"
                className="btn-3d gap-2 bg-secondary/70 backdrop-blur-sm text-foreground hover:bg-accent"
                onClick={startNewChat}
                disabled={isBusy}
              >
                <Plus className="w-4 h-4" />
                {t("newChat")}
              </Button>
            </div>
            <div className="flex-1 w-full overflow-y-auto no-scrollbar min-h-0">
              <ChatMessages messages={messages} status={status} onClarify={handleClarification} />
            </div>
          </>
        )}

        {!hasMessages && (
          <div className="relative mb-8">
            <ParticleOrb />
          </div>
        )}

        {/* Title */}
        {!hasMessages && (
          <h1 className="text-4xl font-semibold text-foreground mb-8 text-center font-[var(--font-heading)] tracking-tight text-balance">
            {t("title")}
          </h1>
        )}

        {/* Quick Actions */}
        <div className={`flex-wrap items-center justify-center gap-3 mb-8 ${hasMessages ? "hidden" : "flex"}`}>
          <Button
            variant="secondary"
            className="btn-3d btn-glow gap-2 bg-gradient-to-br from-secondary/90 to-secondary/70 text-foreground hover:from-secondary/70 hover:to-secondary/50 backdrop-blur-sm shadow-lg font-medium"
            onClick={() => insertPrompt(t("quickWhoWins"))}
          >
            <Trophy className="w-4 h-4" />
            {t("quickWhoWins")}
          </Button>
          <Button
            variant="secondary"
            className="btn-3d btn-glow gap-2 bg-gradient-to-br from-secondary/90 to-secondary/70 text-foreground hover:from-secondary/70 hover:to-secondary/50 backdrop-blur-sm shadow-lg font-medium"
            onClick={() => insertPrompt(t("quickBestBet"))}
          >
            <TrendingUp className="w-4 h-4" />
            {t("quickBestBetShort")}
          </Button>
          <Button
            variant="secondary"
            className="btn-3d btn-glow gap-2 bg-gradient-to-br from-secondary/90 to-secondary/70 text-foreground hover:from-secondary/70 hover:to-secondary/50 backdrop-blur-sm shadow-lg font-medium"
            onClick={() => insertPrompt(t("quickAnalysis"))}
          >
            <BarChart3 className="w-4 h-4" />
            {t("quickAnalysisShort")}
          </Button>
        </div>

        {/* Input Area */}
        <div className="w-full max-w-4xl">
          {tokensError && (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive-foreground"
            >
              {t("notEnoughTokens")}
            </div>
          )}
          {isRecording && (
            <div className="mb-3 input-3d bg-gradient-to-r from-black/90 via-black/95 to-black/90 backdrop-blur-xl rounded-full border border-border/50 px-6 py-3 shadow-2xl animate-in slide-in-from-bottom-2 fade-in duration-300">
              <div className="flex items-center justify-between gap-6">
                {/* Left: Recording indicator */}
                <div className="flex items-center gap-2 shrink-0">
                  <div className="w-2 h-2 rounded-full bg-destructive animate-pulse" />
                  <p className="text-sm font-medium text-foreground">{t("recording")}</p>
                </div>

                {/* Center: Voice wave animation spanning full width */}
                <div className="flex-1 flex items-center justify-center gap-[2px] h-10 overflow-hidden">
                  {[...Array(60)].map((_, i) => (
                    <div
                      key={i}
                      className="voice-wave-bar-horizontal bg-foreground/70 rounded-full shrink-0"
                      style={{
                        width: "2px",
                        animationDelay: `${-i * 0.03}s`,
                        animationDirection: "reverse",
                      }}
                    />
                  ))}
                </div>

                {/* Right: Action buttons */}
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="btn-3d h-8 w-8 rounded-full bg-secondary/30 hover:bg-destructive/20 text-white hover:text-destructive"
                    onClick={() => setIsRecording(false)}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                  <Button
                    size="icon"
                    className="btn-3d btn-glow h-8 w-8 rounded-full bg-gradient-to-br from-primary via-gray-900 to-black hover:from-gray-900 hover:to-black text-white shadow-xl"
                    onClick={() => setIsRecording(false)}
                  >
                    <Check className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </div>
          )}

          <div className="input-3d relative bg-gradient-to-br from-secondary/70 via-secondary/60 to-secondary/50 backdrop-blur-xl rounded-[26px] border border-border/50 py-2 pl-5 pr-2 shadow-2xl">
            <div className="flex items-end gap-1.5 sm:gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                value={inputValue}
                onChange={(e) => {
                  setInputValue(e.target.value)
                  resizeInput()
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault()
                    submitMessage(inputValue)
                  }
                }}
                placeholder={clarificationPlaceholder ?? t("placeholder")}
                className="no-scrollbar flex-1 min-w-0 bg-transparent border-none outline-none resize-none text-foreground placeholder:text-muted-foreground text-base font-normal leading-relaxed py-1.5 max-h-[200px] overflow-y-auto"
              />

              {/* Analysis mode selector */}
              <div className="shrink-0" ref={modeMenuRef}>
                <button
                  type="button"
                  aria-label={t("analysisMode")}
                  title={t(currentMode.descKey)}
                  className="btn-3d flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-full bg-secondary/80 border border-border/50 text-sm font-medium text-foreground hover:bg-accent transition-colors"
                  onClick={() => setModeMenuOpen(!modeMenuOpen)}
                >
                  <Gauge className="w-4 h-4" />
                  <span className="hidden sm:inline">{t(currentMode.labelKey)}</span>
                  <ChevronDown className="w-3 h-3 opacity-60" />
                </button>

                {modeMenuOpen && (
                  <div className="absolute bottom-full mb-2 left-0 right-0 sm:left-auto sm:right-0 sm:w-72 mx-2 sm:mx-0 bg-popover border border-border rounded-xl p-1.5 shadow-2xl animate-in fade-in zoom-in-95 z-20">
                    {ANALYSIS_MODES.map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        title={t(mode.descKey)}
                        className={`group w-full flex flex-col items-start gap-0.5 px-3 py-2 rounded-lg text-left transition-colors hover:bg-accent ${
                          analysisMode === mode.id ? "bg-accent/60" : ""
                        }`}
                        onClick={() => {
                          setAnalysisMode(mode.id)
                          setModeMenuOpen(false)
                        }}
                      >
                        <span className="flex items-center gap-2 text-sm font-medium text-popover-foreground">
                          {analysisMode === mode.id && <Check className="w-3.5 h-3.5" />}
                          {t(mode.labelKey)}
                        </span>
                        <span className="text-xs text-muted-foreground leading-snug">{t(mode.descKey)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <Button
                variant="ghost"
                size="icon"
                aria-label="Mic"
                className="btn-3d h-9 w-9 shrink-0 rounded-full text-foreground hover:text-foreground"
                onClick={() => setIsRecording(true)}
              >
                <Mic className="w-4 h-4" />
              </Button>
              <Button
                size="icon"
                aria-label="Send"
                disabled={isBusy || !inputValue.trim()}
                className="btn-3d btn-glow h-9 w-9 shrink-0 rounded-full bg-gradient-to-br from-primary via-gray-900 to-black hover:from-gray-900 hover:to-black text-white shadow-xl disabled:opacity-50"
                onClick={() => submitMessage(inputValue)}
              >
                <ArrowUp className="w-5 h-5" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
