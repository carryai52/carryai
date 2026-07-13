"use client"

import { useEffect, useRef, useState } from "react"
import { Check, ChevronDown, ChevronRight, Copy, Loader2, RefreshCcw, RotateCcw, Sparkles } from "lucide-react"
import { AicarryLogo } from "@/components/aicarry-logo"
import { useI18n } from "@/lib/i18n"
import type { CarryUIMessage, ClarificationData, ClarificationOption, SourceData } from "@/lib/ai/types"
import type { Lang } from "@/lib/preferences"

function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)]+)/g)
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>
    if (/^https?:\/\//.test(part)) return <a key={index} className="text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground" href={part} target="_blank" rel="noreferrer">{part}</a>
    return <span key={index}>{part}</span>
  })
}

function MessageText({ text, streaming }: { text: string; streaming?: boolean }) {
  const { t } = useI18n()
  return <div className="space-y-2.5 text-[15px] leading-7 text-foreground/90">
    {text.split("\n").map((line, index) => {
      const value = line.trim()
      if (!value) return <div key={index} className="h-1" />
      if (/^#{1,3}\s/.test(value)) return <h3 key={index} className="pt-2 text-base font-semibold text-foreground">{renderInline(value.replace(/^#{1,3}\s*/, ""))}</h3>
      if (/^[-*]\s/.test(value)) return <div key={index} className="relative pl-5"><span className="absolute left-1 top-[.72em] h-1 w-1 rounded-full bg-muted-foreground" />{renderInline(value.slice(2))}</div>
      if (/^\d+[.)]\s/.test(value)) return <div key={index} className="pl-1">{renderInline(value)}</div>
      return <p key={index}>{renderInline(value)}</p>
    })}
    {streaming && <span className="inline-block h-4 w-1 animate-pulse rounded-full bg-foreground/70 align-middle" aria-label={t("responseContinues")} />}
  </div>
}

function ClarificationCard({ data, disabled, onSelect }: { data: ClarificationData; disabled: boolean; onSelect: (option: ClarificationOption) => void }) {
  return <div className="rounded-2xl border border-border bg-secondary/40 p-4"><div className="flex items-start gap-2"><Sparkles className="mt-0.5 h-4 w-4 text-muted-foreground" /><p className="text-sm font-medium leading-6 text-foreground">{data.question}</p></div><div className="mt-3 flex flex-wrap gap-2">{data.options.map((option) => <button key={`${option.kind}-${option.label}`} type="button" disabled={disabled} className="btn-3d rounded-full border border-border bg-secondary px-4 py-2 text-sm text-secondary-foreground transition hover:bg-accent disabled:opacity-40" onClick={() => onSelect(option)}>{option.label}</button>)}</div></div>
}

function CopyButton({ text }: { text: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }
  return <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs text-muted-foreground transition hover:bg-secondary hover:text-foreground" onClick={copy}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? t("copied") : t("copy")}</button>
}

const TOOL_LABELS = {
  ru: {
    searchEsportsMatches: "Ищу событие",
    getEsportsTeamStats: "Проверяю форму",
    searchFootballMatches: "Ищу матч",
    getFootballMatchContext: "Проверяю составы и контекст",
    getFootballHeadToHead: "Сравниваю личные встречи",
    getFootballDailySlate: "Собираю все матчи дня",
    searchAnyTeam: "Проверяю дополнительные данные",
    listOddsSports: "Проверяю доступные рынки",
    getMatchOdds: "Сверяю коэффициенты",
  },
  en: {
    searchEsportsMatches: "Finding the event",
    getEsportsTeamStats: "Checking current form",
    searchFootballMatches: "Finding the match",
    getFootballMatchContext: "Checking lineups and context",
    getFootballHeadToHead: "Comparing head-to-head results",
    getFootballDailySlate: "Collecting the full daily slate",
    searchAnyTeam: "Checking additional data",
    listOddsSports: "Checking available markets",
    getMatchOdds: "Comparing odds",
  },
  es: {
    searchEsportsMatches: "Buscando el evento",
    getEsportsTeamStats: "Comprobando el estado de forma",
    searchFootballMatches: "Buscando el partido",
    getFootballMatchContext: "Revisando alineaciones y contexto",
    getFootballHeadToHead: "Comparando enfrentamientos directos",
    getFootballDailySlate: "Recopilando todos los partidos del día",
    searchAnyTeam: "Consultando datos adicionales",
    listOddsSports: "Revisando mercados disponibles",
    getMatchOdds: "Comparando cuotas",
  },
  de: {
    searchEsportsMatches: "Event wird gesucht",
    getEsportsTeamStats: "Aktuelle Form wird geprüft",
    searchFootballMatches: "Spiel wird gesucht",
    getFootballMatchContext: "Aufstellungen und Kontext werden geprüft",
    getFootballHeadToHead: "Direkte Duelle werden verglichen",
    getFootballDailySlate: "Alle Spiele des Tages werden gesammelt",
    searchAnyTeam: "Zusätzliche Daten werden geprüft",
    listOddsSports: "Verfügbare Märkte werden geprüft",
    getMatchOdds: "Quoten werden verglichen",
  },
  fr: {
    searchEsportsMatches: "Recherche de l’événement",
    getEsportsTeamStats: "Vérification de la forme actuelle",
    searchFootballMatches: "Recherche du match",
    getFootballMatchContext: "Vérification des compositions et du contexte",
    getFootballHeadToHead: "Comparaison des confrontations directes",
    getFootballDailySlate: "Collecte de tous les matchs du jour",
    searchAnyTeam: "Vérification de données supplémentaires",
    listOddsSports: "Vérification des marchés disponibles",
    getMatchOdds: "Comparaison des cotes",
  },
  pt: {
    searchEsportsMatches: "Procurando o evento",
    getEsportsTeamStats: "Verificando o momento atual",
    searchFootballMatches: "Procurando a partida",
    getFootballMatchContext: "Verificando escalações e contexto",
    getFootballHeadToHead: "Comparando confrontos diretos",
    getFootballDailySlate: "Reunindo todos os jogos do dia",
    searchAnyTeam: "Verificando dados adicionais",
    listOddsSports: "Verificando mercados disponíveis",
    getMatchOdds: "Comparando odds",
  },
  tr: {
    searchEsportsMatches: "Etkinlik aranıyor",
    getEsportsTeamStats: "Güncel form kontrol ediliyor",
    searchFootballMatches: "Maç aranıyor",
    getFootballMatchContext: "Kadrolar ve bağlam kontrol ediliyor",
    getFootballHeadToHead: "İkili rekabet karşılaştırılıyor",
    getFootballDailySlate: "Günün tüm maçları toplanıyor",
    searchAnyTeam: "Ek veriler kontrol ediliyor",
    listOddsSports: "Kullanılabilir piyasalar kontrol ediliyor",
    getMatchOdds: "Oranlar karşılaştırılıyor",
  },
} as const satisfies Record<Lang, Record<string, string>>

function ReasoningBlock({ reasoning, tools, busy }: { reasoning: string; tools: Array<{ name: string; state?: string }>; busy: boolean }) {
  const { lang, t } = useI18n()
  const toolLabels = TOOL_LABELS[lang]
  if (!reasoning && tools.length === 0) return null
  return <details className="group rounded-xl border border-border bg-secondary/35 px-3 py-2" open={busy}>
    <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-muted-foreground"><ChevronRight className="h-3.5 w-3.5 transition group-open:rotate-90" />{busy ? t("reasoningBusy") : t("reasoningDone")}</summary>
    <div className="mt-3 space-y-2 border-t border-border pt-3 text-xs leading-5 text-muted-foreground">
      {tools.map((tool, index) => <div key={`${tool.name}-${index}`} className="flex items-center gap-2">{tool.state === "output-available" || tool.state === "result" ? <Check className="h-3.5 w-3.5 text-foreground/70" /> : <Loader2 className="h-3.5 w-3.5 animate-spin" />}<span>{toolLabels[tool.name as keyof typeof TOOL_LABELS.ru] ?? t("processingData")}</span></div>)}
      {reasoning && <p className="whitespace-pre-wrap">{reasoning}</p>}
    </div>
  </details>
}

function SourcesBlock({ sources }: { sources: Array<{ title: string; url: string }> }) {
  const { t } = useI18n()
  if (sources.length === 0) return null
  return <details className="card-3d group overflow-hidden rounded-xl border border-border bg-secondary/40 px-3 py-2"><summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40">{t("sources")} · {sources.length}<ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" /></summary><div className="mt-2 flex flex-wrap gap-2 border-t border-border pt-2">{sources.map((source) => <a key={`${source.url}-${source.title}`} href={source.url} target="_blank" rel="noreferrer" className="btn-3d max-w-full truncate rounded-full border border-border bg-secondary/70 px-3 py-1.5 text-xs text-muted-foreground transition hover:bg-accent hover:text-foreground">{source.title}</a>)}</div></details>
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
          if (message.role === "user") return <div key={message.id} className="group flex justify-end"><div className="max-w-[88%]"><div className="rounded-[22px] rounded-br-md bg-primary px-4 py-2.5 text-[15px] leading-6 text-primary-foreground shadow-sm"><p className="whitespace-pre-wrap">{text}</p></div><div className="flex justify-end opacity-0 transition group-hover:opacity-100"><CopyButton text={text} /></div></div></div>

          const reasoning = message.parts.filter((part) => part.type === "reasoning").map((part) => part.text).join("\n")
          const tools = message.parts.filter((part) => part.type.startsWith("tool-")).map((part) => ({ name: part.type.slice(5), state: "state" in part ? String(part.state) : undefined }))
          const nativeSources = message.parts.filter((part) => part.type === "source-url").map((part) => ({ title: part.title ?? new URL(part.url).hostname, url: part.url }))
          const dataSources = message.parts.filter((part) => part.type === "data-sources").flatMap((part) => (part.data as SourceData).items)
          const sources = [...nativeSources, ...dataSources].filter((source, index, all) => all.findIndex((candidate) => candidate.url === source.url) === index)
          const clarifications = message.parts.filter((part) => part.type === "data-clarification")
          const isStreaming = isLast && status === "streaming"

          return <div key={message.id} className="group flex items-start gap-3 sm:gap-4">
            <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-secondary"><AicarryLogo mark className="h-4" /></div>
            <div className="min-w-0 flex-1 space-y-3">
              <ReasoningBlock reasoning={reasoning} tools={tools} busy={isStreaming} />
              {text && <MessageText text={text} streaming={isStreaming} />}
              {clarifications.map((part, index) => <ClarificationCard key={index} data={part.data as ClarificationData} disabled={!isLast || isBusy} onSelect={onClarify} />)}
              {!isStreaming && <SourcesBlock sources={sources} />}
              {text && !isStreaming && <div className="flex flex-wrap items-center gap-1 opacity-70 transition group-hover:opacity-100"><CopyButton text={text} />{isLast && <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs text-muted-foreground transition hover:bg-secondary hover:text-foreground" onClick={onRegenerate}><RefreshCcw className="h-3.5 w-3.5" />{t("repeatAnswer")}</button>}</div>}
            </div>
          </div>
        })}

        {status === "submitted" && <div className="flex items-start gap-4"><div className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-secondary"><AicarryLogo mark className="h-4" /></div><div className="flex items-center gap-2 pt-1 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("chatThinking")}</div></div>}
        {status === "error" && <div className="ml-11 rounded-2xl border border-destructive/30 bg-destructive/10 p-4"><p className="text-sm text-foreground">{t("chatError")}</p><button type="button" onClick={onRegenerate} className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-foreground underline underline-offset-4"><RotateCcw className="h-3.5 w-3.5" />{t("repeat")}</button></div>}
      </div>
    </div>
    {!atBottom && <button type="button" className="btn-3d absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-popover px-4 py-2 text-xs font-medium text-popover-foreground shadow-xl" onClick={() => scrollToBottom(true)}><ChevronDown className="h-4 w-4" />{t("jumpToLatest")}</button>}
  </div>
}
