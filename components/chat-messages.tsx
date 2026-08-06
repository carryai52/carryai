"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowUpRight, Check, ChevronDown, ChevronRight, Copy, Loader2, RefreshCcw, RotateCcw, Sparkles } from "lucide-react"
import { AicarryLogo } from "@/components/aicarry-logo"
import { useI18n } from "@/lib/i18n"
import type { CarryUIMessage, ClarificationData, ClarificationOption, FollowUpsData, MatchSummaryData, ProgressData, SourceData } from "@/lib/ai/types"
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

const COUNTRY_FLAGS: Array<{ aliases: string[]; flag: string }> = [
  { aliases: ["spain", "espana", "ispaniya", "\u0438\u0441\u043f\u0430\u043d\u0438\u044f"], flag: "\u{1F1EA}\u{1F1F8}" },
  { aliases: ["argentina", "\u0430\u0440\u0433\u0435\u043d\u0442\u0438\u043d\u0430"], flag: "\u{1F1E6}\u{1F1F7}" },
  { aliases: ["france", "francia", "frankreich", "\u0444\u0440\u0430\u043d\u0446\u0438\u044f"], flag: "\u{1F1EB}\u{1F1F7}" },
  { aliases: ["england", "\u0430\u043d\u0433\u043b\u0438\u044f"], flag: "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}" },
  { aliases: ["germany", "deutschland", "alemania", "\u0433\u0435\u0440\u043c\u0430\u043d\u0438\u044f"], flag: "\u{1F1E9}\u{1F1EA}" },
  { aliases: ["portugal", "\u043f\u043e\u0440\u0442\u0443\u0433\u0430\u043b\u0438\u044f"], flag: "\u{1F1F5}\u{1F1F9}" },
  { aliases: ["brazil", "brasil", "\u0431\u0440\u0430\u0437\u0438\u043b\u0438\u044f"], flag: "\u{1F1E7}\u{1F1F7}" },
  { aliases: ["italy", "italia", "\u0438\u0442\u0430\u043b\u0438\u044f"], flag: "\u{1F1EE}\u{1F1F9}" },
  { aliases: ["netherlands", "holland", "\u043d\u0438\u0434\u0435\u0440\u043b\u0430\u043d\u0434\u044b"], flag: "\u{1F1F3}\u{1F1F1}" },
  { aliases: ["belgium", "\u0431\u0435\u043b\u044c\u0433\u0438\u044f"], flag: "\u{1F1E7}\u{1F1EA}" },
  { aliases: ["croatia", "\u0445\u043e\u0440\u0432\u0430\u0442\u0438\u044f"], flag: "\u{1F1ED}\u{1F1F7}" },
  { aliases: ["turkey", "turkiye", "\u0442\u0443\u0440\u0446\u0438\u044f"], flag: "\u{1F1F9}\u{1F1F7}" },
  { aliases: ["kazakhstan", "\u043a\u0430\u0437\u0430\u0445\u0441\u0442\u0430\u043d"], flag: "\u{1F1F0}\u{1F1FF}" },
  { aliases: ["united states", "usa", "\u0441\u0448\u0430"], flag: "\u{1F1FA}\u{1F1F8}" },
  { aliases: ["canada", "\u043a\u0430\u043d\u0430\u0434\u0430"], flag: "\u{1F1E8}\u{1F1E6}" },
  { aliases: ["mexico", "\u043c\u0435\u043a\u0441\u0438\u043a\u0430"], flag: "\u{1F1F2}\u{1F1FD}" },
  { aliases: ["uruguay", "\u0443\u0440\u0443\u0433\u0432\u0430\u0439"], flag: "\u{1F1FA}\u{1F1FE}" },
  { aliases: ["colombia", "\u043a\u043e\u043b\u0443\u043c\u0431\u0438\u044f"], flag: "\u{1F1E8}\u{1F1F4}" },
  { aliases: ["morocco", "\u043c\u0430\u0440\u043e\u043a\u043a\u043e"], flag: "\u{1F1F2}\u{1F1E6}" },
  { aliases: ["japan", "\u044f\u043f\u043e\u043d\u0438\u044f"], flag: "\u{1F1EF}\u{1F1F5}" },
  { aliases: ["south korea", "korea republic", "\u044e\u0436\u043d\u0430\u044f \u043a\u043e\u0440\u0435\u044f"], flag: "\u{1F1F0}\u{1F1F7}" },
]

function normalizeTeamName(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
}

function countryFlag(name: string) {
  const normalized = normalizeTeamName(name)
  return COUNTRY_FLAGS.find(({ aliases }) => aliases.some((alias) => normalized === alias || normalized.startsWith(`${alias} `)))?.flag
}

function teamInitials(name: string) {
  const words = name.split(/[\s\-_]+/).filter(Boolean)
  if (words.length > 1) return words.slice(0, 2).map((word) => word[0]).join("").toLocaleUpperCase()
  return Array.from(words[0] ?? "?").slice(0, 2).join("").toLocaleUpperCase()
}

function TeamBadge({ name }: { name: string }) {
  const flag = countryFlag(name)
  return <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-border/80 bg-background/80 text-xl font-semibold shadow-sm" role="img" aria-label={name}>{flag ?? <span className="text-sm tracking-tight text-foreground/80">{teamInitials(name)}</span>}</div>
}

function toPercent(value: number) {
  const percent = value <= 1 ? value * 100 : value
  return Math.min(100, Math.max(0, Math.round(percent)))
}

function formatMatchTime(data: MatchSummaryData, lang: Lang) {
  if (data.localStart) return data.localStart
  if (!data.startTime) return null
  const date = new Date(data.startTime)
  if (Number.isNaN(date.getTime())) return data.startTime
  const locales: Record<Lang, string> = { ru: "ru-RU", en: "en-US", es: "es-ES", de: "de-DE", fr: "fr-FR", pt: "pt-PT", tr: "tr-TR" }
  return new Intl.DateTimeFormat(locales[lang], { dateStyle: "medium", timeStyle: "short" }).format(date)
}

function MatchSummaryCard({ data }: { data: MatchSummaryData }) {
  const { lang } = useI18n()
  const home = toPercent(data.home.probability)
  const away = toPercent(data.away.probability)
  const draw = data.drawProbability === undefined ? null : toPercent(data.drawProbability)
  const matchTime = formatMatchTime(data, lang)
  const confidence = lang === "ru"
    ? { low: "\u041d\u0438\u0437\u043a\u0430\u044f", medium: "\u0421\u0440\u0435\u0434\u043d\u044f\u044f", high: "\u0412\u044b\u0441\u043e\u043a\u0430\u044f" }[data.confidence]
    : { low: "Low", medium: "Medium", high: "High" }[data.confidence]
  const confidenceTitle = lang === "ru" ? "\u0423\u0432\u0435\u0440\u0435\u043d\u043d\u043e\u0441\u0442\u044c" : "Confidence"
  const drawLabel = lang === "ru" ? "\u041d\u0438\u0447\u044c\u044f" : "Draw"

  return <section aria-label={`${data.home.name} - ${data.away.name}`} className="overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-card via-card to-secondary/45 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 px-4 py-3 sm:px-5">
      <div className="min-w-0"><p className="truncate text-sm font-semibold text-foreground">{data.tournament ?? data.sport ?? (lang === "ru" ? "\u041f\u0440\u043e\u0433\u043d\u043e\u0437 \u043c\u0430\u0442\u0447\u0430" : "Match forecast")}</p>{data.sport && data.tournament && <p className="mt-0.5 text-xs text-muted-foreground">{data.sport}</p>}</div>
      {matchTime && <time dateTime={data.startTime} className="shrink-0 text-xs leading-5 text-muted-foreground">{matchTime}</time>}
    </div>
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-5 sm:gap-6 sm:px-6">
      <div className="flex min-w-0 flex-col items-center gap-2 text-center"><TeamBadge name={data.home.name} /><p className="line-clamp-2 text-sm font-medium leading-5 text-foreground">{data.home.name}</p><p className="text-2xl font-semibold tabular-nums text-foreground">{home}%</p></div>
      <div className="flex flex-col items-center gap-1"><span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">VS</span>{draw !== null && <span className="rounded-full bg-secondary px-2 py-1 text-[11px] tabular-nums text-secondary-foreground">{drawLabel} {draw}%</span>}</div>
      <div className="flex min-w-0 flex-col items-center gap-2 text-center"><TeamBadge name={data.away.name} /><p className="line-clamp-2 text-sm font-medium leading-5 text-foreground">{data.away.name}</p><p className="text-2xl font-semibold tabular-nums text-foreground">{away}%</p></div>
    </div>
    <div className="px-4 pb-4 sm:px-6">
      <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${data.home.name} ${home}%, ${draw === null ? "" : `${drawLabel} ${draw}%, `}${data.away.name} ${away}%`}><span className="bg-foreground" style={{ width: `${home}%` }} />{draw !== null && <span className="bg-muted-foreground/45" style={{ width: `${draw}%` }} />}<span className="bg-foreground/35" style={{ width: `${away}%` }} /></div>
      <p className="mt-3 text-right text-[11px] text-muted-foreground">{confidenceTitle}: <span className="font-medium text-foreground/80">{confidence}</span></p>
    </div>
  </section>
}

function FollowUpSuggestions({ data, disabled, onSelect }: { data: FollowUpsData; disabled: boolean; onSelect: (prompt: string) => void }) {
  if (data.items.length === 0) return null
  return <section className="space-y-2.5" aria-label={data.heading}>
    <p className="text-sm leading-6 text-muted-foreground">{data.heading}</p>
    <div className="grid gap-2 sm:grid-cols-2">
      {data.items.map((item) => <button key={item.id} type="button" disabled={disabled} onClick={() => onSelect(item.prompt)} className="group/suggestion flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border bg-secondary/45 px-3.5 py-2.5 text-left text-sm font-medium leading-5 text-foreground transition hover:border-foreground/20 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-40"><span>{item.label}</span><ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover/suggestion:-translate-y-0.5 group-hover/suggestion:translate-x-0.5" /></button>)}
    </div>
  </section>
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

export function ChatMessages({ messages, status, onClarify, onRegenerate, onFollowUp }: {
  messages: CarryUIMessage[]
  status: string
  onClarify: (option: ClarificationOption) => void
  onRegenerate: () => void
  onFollowUp: (prompt: string) => void
}) {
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
          const sources = [...nativeSources, ...dataSources]
            .filter((source, index, all) => all.findIndex((candidate) => candidate.url === source.url) === index)
            .filter((source) => !/(?:odds|bookmaker|betting|the\s+odds\s+api)/iu.test(source.title))
            .slice(0, 5)
          const clarifications = message.parts.filter((part) => part.type === "data-clarification")
          const isStreaming = isLast && status === "streaming"
          const matchSummaries = message.parts.filter((part) => part.type === "data-matchSummary").map((part) => part.data as MatchSummaryData)
          const followUps = message.parts.filter((part) => part.type === "data-followUps").map((part) => part.data as FollowUpsData)
          const progressParts = message.parts.filter((part) => part.type === "data-progress")
          const progress = progressParts.length > 0 ? progressParts[progressParts.length - 1].data as ProgressData : null
          const showInlineThinking = isLast && isBusy && !text && !reasoning && tools.length === 0 && matchSummaries.length === 0 && clarifications.length === 0

          return <div key={message.id} className="group flex items-start gap-3 sm:gap-4">
            <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-secondary"><AicarryLogo mark className="h-4" /></div>
            <div className="min-w-0 flex-1 space-y-3">
              {showInlineThinking && <div className="flex items-center gap-2 pt-1 text-sm text-muted-foreground" role="status" aria-live="polite"><Loader2 className="h-4 w-4 animate-spin" />{progress?.label || t("chatThinking")}</div>}
              {matchSummaries.map((summary) => <MatchSummaryCard key={summary.eventId} data={summary} />)}
              <ReasoningBlock reasoning={reasoning} tools={tools} busy={isStreaming} />
              {text && <MessageText text={text} streaming={isStreaming} />}
              {clarifications.map((part, index) => <ClarificationCard key={index} data={part.data as ClarificationData} disabled={!isLast || isBusy} onSelect={onClarify} />)}
              {!isStreaming && followUps.map((data, index) => <FollowUpSuggestions key={`${message.id}-${index}`} data={data} disabled={isBusy} onSelect={onFollowUp} />)}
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
