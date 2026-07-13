"use client"

import { useEffect, useRef, useState } from "react"
import { Check, ChevronDown, ChevronRight, Copy, Loader2, RefreshCcw, RotateCcw, Sparkles } from "lucide-react"
import { AicarryLogo } from "@/components/aicarry-logo"
import { useI18n } from "@/lib/i18n"
import type { CarryUIMessage, ClarificationData, ClarificationOption, SourceData } from "@/lib/ai/types"

function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)]+)/g)
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index} className="font-semibold text-white">{part.slice(2, -2)}</strong>
    if (/^https?:\/\//.test(part)) return <a key={index} className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white" href={part} target="_blank" rel="noreferrer">{part}</a>
    return <span key={index}>{part}</span>
  })
}

function MessageText({ text, streaming }: { text: string; streaming?: boolean }) {
  return <div className="space-y-2.5 text-[15px] leading-7 text-zinc-200">
    {text.split("\n").map((line, index) => {
      const value = line.trim()
      if (!value) return <div key={index} className="h-1" />
      if (/^#{1,3}\s/.test(value)) return <h3 key={index} className="pt-2 text-base font-semibold text-white">{renderInline(value.replace(/^#{1,3}\s*/, ""))}</h3>
      if (/^[-*]\s/.test(value)) return <div key={index} className="relative pl-5"><span className="absolute left-1 top-[.72em] h-1 w-1 rounded-full bg-zinc-500" />{renderInline(value.slice(2))}</div>
      if (/^\d+[.)]\s/.test(value)) return <div key={index} className="pl-1">{renderInline(value)}</div>
      return <p key={index}>{renderInline(value)}</p>
    })}
    {streaming && <span className="inline-block h-4 w-1 animate-pulse rounded-full bg-zinc-300 align-middle" aria-label="Ответ продолжается" />}
  </div>
}

function ClarificationCard({ data, disabled, onSelect }: { data: ClarificationData; disabled: boolean; onSelect: (option: ClarificationOption) => void }) {
  return <div className="rounded-2xl border border-white/10 bg-white/[.035] p-4"><div className="flex items-start gap-2"><Sparkles className="mt-0.5 h-4 w-4 text-zinc-400" /><p className="text-sm font-medium leading-6 text-white">{data.question}</p></div><div className="mt-3 flex flex-wrap gap-2">{data.options.map((option) => <button key={`${option.kind}-${option.label}`} type="button" disabled={disabled} className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-zinc-200 transition hover:bg-white/10 disabled:opacity-40" onClick={() => onSelect(option)}>{option.label}</button>)}</div></div>
}

function CopyButton({ text, label = "Копировать" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1600) }
  return <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200" onClick={copy}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Скопировано" : label}</button>
}

const TOOL_LABELS: Record<string, string> = {
  findEsportsMatches: "Ищу событие",
  getEsportsTeamForm: "Проверяю форму",
  findFootballTeamAndFixtures: "Ищу матч",
  getFootballMatchContext: "Проверяю составы и контекст",
  getFootballHeadToHead: "Сравниваю личные встречи",
  getFootballTeamForm: "Сравниваю форму команд",
  listOddsSports: "Проверяю доступные рынки",
  getMatchOdds: "Сверяю коэффициенты",
}

function ReasoningBlock({ reasoning, tools, busy }: { reasoning: string; tools: Array<{ name: string; state?: string }>; busy: boolean }) {
  if (!reasoning && tools.length === 0) return null
  return <details className="group rounded-xl border border-white/8 bg-white/[.025] px-3 py-2" open={busy}>
    <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-zinc-400"><ChevronRight className="h-3.5 w-3.5 transition group-open:rotate-90" />{busy ? "Анализирую данные…" : "Как строился анализ"}</summary>
    <div className="mt-3 space-y-2 border-t border-white/8 pt-3 text-xs leading-5 text-zinc-500">
      {tools.map((tool, index) => <div key={`${tool.name}-${index}`} className="flex items-center gap-2">{tool.state === "output-available" || tool.state === "result" ? <Check className="h-3.5 w-3.5 text-zinc-300" /> : <Loader2 className="h-3.5 w-3.5 animate-spin" />}<span>{TOOL_LABELS[tool.name] ?? "Обрабатываю данные"}</span></div>)}
      {reasoning && <p className="whitespace-pre-wrap">{reasoning}</p>}
    </div>
  </details>
}

function SourcesBlock({ sources }: { sources: Array<{ title: string; url: string }> }) {
  if (sources.length === 0) return null
  return <details className="group"><summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200">Источники · {sources.length}<ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" /></summary><div className="mt-2 flex flex-wrap gap-2">{sources.map((source) => <a key={`${source.url}-${source.title}`} href={source.url} target="_blank" rel="noreferrer" className="max-w-full truncate rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-400 transition hover:bg-white/10 hover:text-white">{source.title}</a>)}</div></details>
}

export function ChatMessages({ messages, status, onClarify, onRegenerate }: { messages: CarryUIMessage[]; status: string; onClarify: (option: ClarificationOption) => void; onRegenerate: () => void }) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement>(null)
  const followRef = useRef(true)
  const [atBottom, setAtBottom] = useState(true)
  const isBusy = status === "submitted" || status === "streaming"

  const scrollToBottom = (smooth = true) => {
    const element = scrollRef.current
    if (!element) return
    followRef.current = true
    element.scrollTo({ top: element.scrollHeight, behavior: smooth ? "smooth" : "auto" })
    setAtBottom(true)
  }

  useEffect(() => { if (status === "submitted") followRef.current = true }, [status])
  useEffect(() => { if (followRef.current) scrollToBottom(status !== "streaming") }, [messages, status])

  return <div className="relative min-h-0 flex-1">
    <div ref={scrollRef} className="h-full overflow-y-auto overscroll-contain" onScroll={(event) => { const element = event.currentTarget; const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 96; followRef.current = nearBottom; setAtBottom(nearBottom) }}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
        {messages.map((message, messageIndex) => {
          const text = message.parts.filter((part) => part.type === "text").map((part) => part.text).join("\n")
          const isLast = messageIndex === messages.length - 1
          if (message.role === "user") return <div key={message.id} className="group flex justify-end"><div className="max-w-[88%]"><div className="rounded-[22px] rounded-br-md bg-zinc-800 px-4 py-2.5 text-[15px] leading-6 text-zinc-100 shadow-sm"><p className="whitespace-pre-wrap">{text}</p></div><div className="flex justify-end opacity-0 transition group-hover:opacity-100"><CopyButton text={text} /></div></div></div>

          const reasoning = message.parts.filter((part) => part.type === "reasoning").map((part) => part.text).join("\n")
          const tools = message.parts.filter((part) => part.type.startsWith("tool-")).map((part) => ({ name: part.type.slice(5), state: "state" in part ? String(part.state) : undefined }))
          const nativeSources = message.parts.filter((part) => part.type === "source-url").map((part) => ({ title: part.title ?? new URL(part.url).hostname, url: part.url }))
          const dataSources = message.parts.filter((part) => part.type === "data-sources").flatMap((part) => (part.data as SourceData).items)
          const sources = [...nativeSources, ...dataSources].filter((source, index, all) => all.findIndex((candidate) => candidate.url === source.url) === index)
          const clarifications = message.parts.filter((part) => part.type === "data-clarification")
          const isStreaming = isLast && status === "streaming"

          return <div key={message.id} className="group flex items-start gap-3 sm:gap-4">
            <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5"><AicarryLogo mark className="h-4" /></div>
            <div className="min-w-0 flex-1 space-y-3">
              <ReasoningBlock reasoning={reasoning} tools={tools} busy={isStreaming} />
              {text && <MessageText text={text} streaming={isStreaming} />}
              {clarifications.map((part, index) => <ClarificationCard key={index} data={part.data as ClarificationData} disabled={!isLast || isBusy} onSelect={onClarify} />)}
              {!isStreaming && <SourcesBlock sources={sources} />}
              {text && !isStreaming && <div className="flex flex-wrap items-center gap-1 opacity-70 transition group-hover:opacity-100"><CopyButton text={text} />{isLast && <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200" onClick={onRegenerate}><RefreshCcw className="h-3.5 w-3.5" />Повторить ответ</button>}</div>}
            </div>
          </div>
        })}

        {status === "submitted" && <div className="flex items-start gap-4"><div className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5"><AicarryLogo mark className="h-4" /></div><div className="flex items-center gap-2 pt-1 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" />{t("chatThinking")}</div></div>}
        {status === "error" && <div className="ml-11 rounded-2xl border border-red-400/20 bg-red-400/8 p-4"><p className="text-sm text-red-200">{t("chatError")}</p><button type="button" onClick={onRegenerate} className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-red-100 underline underline-offset-4"><RotateCcw className="h-3.5 w-3.5" />Повторить</button></div>}
      </div>
    </div>
    {!atBottom && <button type="button" className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-[#191b1f] px-4 py-2 text-xs font-medium text-zinc-200 shadow-xl" onClick={() => scrollToBottom(true)}><ChevronDown className="h-4 w-4" />К новому ответу</button>}
  </div>
}
