"use client"

import {
  disconnectThreads,
  findThreadsReplyDraftCandidates,
  generateSocialReplyDraft,
  getSocialAgentState,
  publishGeneratedThreadsDraft,
} from "@/app/actions/social-agent"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  generateSocialDrafts,
  generateThreadsDiscoveryQueries,
  SOCIAL_CHARACTER_LIMITS,
  threadsSearchUrl,
} from "@/lib/social/content-generator"
import type { SocialDraft, SocialPrediction, ThreadsConnectionStatus, ThreadsReplyDraftCandidate } from "@/lib/social/types"
import { CheckCircle2, ExternalLink, FilePenLine, MessageCircleReply, PlugZap, Search, Send, ShieldCheck } from "lucide-react"
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react"

const initialPrediction: SocialPrediction = { sport: "Футбол", league: "", homeTeam: "", awayTeam: "", startsAt: "", prediction: "", reasons: [] }

function socialErrorMessage(code: string) {
  if (code === "social_agent_disabled") return "Включите SOCIAL_AGENT_ENABLED=true в окружении."
  if (code === "social_publishing_disabled") return "Для отправки включите SOCIAL_PUBLISH_ENABLED=true."
  if (code === "threads_not_configured" || code === "threads_invalid_configuration") return "Threads API не настроен: нужны THREADS_APP_ID, THREADS_APP_SECRET и redirect URL."
  if (code === "threads_auth_required") return "Сначала подключите аккаунт Threads. Для поиска тоже нужен OAuth-доступ."
  if (code === "threads_auth_failed") return "Threads отклонил авторизацию. Подключите аккаунт заново и проверьте scopes."
  if (code === "threads_rate_limited") return "Threads ограничил частоту запросов. Повторите позже."
  if (code === "threads_request_rejected") return "Threads отклонил обмен кода на токен. Проверьте Threads App ID/Secret и Redirect URI."
  if (code === "threads_state_mismatch") return "Сессия подключения истекла или не совпал OAuth state. Нажмите подключить Threads ещё раз из этой же вкладки."
  if (code === "threads_connect_failed") return "Threads разрешение есть, но сайт не смог сохранить токен. Повторите подключение; если ошибка останется, смотрите код ошибки в URL."
  if (code === "unauthorized") return "Админ-сессия истекла. Войдите в админку заново и повторите подключение."
  if (code === "forbidden") return "Текущий пользователь не админ. Подключение Threads доступно только админу."
  if (code === "threads_search_failed") return "Threads keyword search не вернул данные или был отклонён Meta. Проверьте, что permission threads_keyword_search активен, а приложение имеет доступ к поиску."
  if (code === "social_invalid_input") return "Проверьте текст. Для автоответа нужен запрос поиска или данные матча."
  if (code === "threads_timeout") return "Threads не ответил вовремя. Повторите позже."
  if (code === "social_external_comment_rejected") return "Пост отклонён фильтром безопасности."
  if (code === "social_reply_timeout") return "Carry не успел подготовить ответ. Повторите ещё раз."
  return "Не удалось выполнить действие Threads."
}

function formatTimestamp(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString("ru-RU")
}

function splitReasons(value: string) {
  return value.split("\n").map((reason) => reason.trim()).filter(Boolean)
}

export function SocialAgentForm() {
  const [prediction, setPrediction] = useState(initialPrediction)
  const [reasons, setReasons] = useState("")
  const [drafts, setDrafts] = useState<SocialDraft[]>([])
  const [message, setMessage] = useState("")
  const [connectionMessage, setConnectionMessage] = useState("")
  const [externalComment, setExternalComment] = useState("")
  const [manualReplyDraft, setManualReplyDraft] = useState<SocialDraft | null>(null)
  const [manualReplyMessage, setManualReplyMessage] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  const [replyCandidates, setReplyCandidates] = useState<ThreadsReplyDraftCandidate[]>([])
  const [searchMessage, setSearchMessage] = useState("")
  const [agentState, setAgentState] = useState<ThreadsConnectionStatus | null>(null)
  const [isStatePending, startStateTransition] = useTransition()
  const [isReplyPending, startReplyTransition] = useTransition()
  const [isSearchPending, startSearchTransition] = useTransition()
  const [isPending, startTransition] = useTransition()

  const predictionWithReasons = useMemo<SocialPrediction>(() => ({ ...prediction, reasons: splitReasons(reasons) }), [prediction, reasons])
  const discoveryQueries = useMemo(() => generateThreadsDiscoveryQueries(predictionWithReasons, searchQuery, 6), [predictionWithReasons, searchQuery])

  function refreshState() {
    startStateTransition(async () => {
      try {
        setAgentState(await getSocialAgentState())
      } catch {
        setAgentState(null)
      }
    })
  }

  useEffect(() => {
    refreshState()
    const params = new URLSearchParams(window.location.search)
    const threadsStatus = params.get("threads")
    if (threadsStatus === "connected") {
      setConnectionMessage("Threads подключён и сохранён в AICarry.")
    }
    if (threadsStatus === "connect_failed") {
      setConnectionMessage(socialErrorMessage(params.get("threads_error") || "threads_connect_failed"))
    }
  }, [])

  function update(field: keyof SocialPrediction, value: string | number | undefined) {
    setPrediction((current) => ({ ...current, [field]: value }))
  }

  function generatePostDraft() {
    setMessage("")
    setDrafts(generateSocialDrafts(predictionWithReasons))
  }

  function findAndDraftReplies() {
    setSearchMessage("")
    setReplyCandidates([])
    const hasSearchInput = searchQuery.trim() || prediction.homeTeam.trim() || prediction.awayTeam.trim() || prediction.league.trim() || prediction.sport.trim()
    if (!hasSearchInput) {
      setSearchMessage("Введите матч, команды, лигу или ключевые слова для поиска.")
      return
    }

    startSearchTransition(async () => {
      try {
        const candidates = await findThreadsReplyDraftCandidates({ query: searchQuery, prediction: predictionWithReasons, limit: 3 })
        setReplyCandidates(candidates)
        if (candidates.length === 0) {
          setSearchMessage("Threads API вернул 0 постов по этим запросам. Подключение может быть нормальным — Meta иногда не отдаёт keyword results в текущем режиме приложения. Попробуйте конкретные команды или откройте поиск вручную ниже.")
        } else {
          setSearchMessage(`Найдено и подготовлено ответов: ${candidates.length}`)
        }
      } catch (error) {
        const code = error instanceof Error ? error.message : "threads_search_failed"
        setSearchMessage(socialErrorMessage(code))
      }
    })
  }

  function updateReplyCandidate(index: number, content: string) {
    setReplyCandidates((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, draft: { ...item.draft, content } } : item))
  }

  function publish(content: string, replyToId: string | null, setStatus: (message: string) => void) {
    const action = replyToId ? "ответ" : "новый пост"
    if (!window.confirm(`Отправить ${action} в Threads сейчас?`)) return
    startTransition(async () => {
      try {
        const result = await publishGeneratedThreadsDraft({ content, replyToId })
        setStatus(result.permalink ? `Отправлено в Threads: ${result.permalink}` : `Отправлено в Threads. ID: ${result.postId}`)
        refreshState()
      } catch (error) {
        const code = error instanceof Error ? error.message : "social_agent_failed"
        setStatus(socialErrorMessage(code))
      }
    })
  }

  function generateManualReply() {
    setManualReplyMessage("")
    startReplyTransition(async () => {
      try {
        const draft = await generateSocialReplyDraft({ platform: "threads", externalComment, prediction: predictionWithReasons })
        setManualReplyDraft(draft)
      } catch (error) {
        const code = error instanceof Error ? error.message : "social_reply_generation_failed"
        setManualReplyMessage(socialErrorMessage(code))
      }
    })
  }

  function disconnect() {
    startStateTransition(async () => {
      try {
        setAgentState(await disconnectThreads())
        setConnectionMessage("Threads отключён.")
      } catch (error) {
        const code = error instanceof Error ? error.message : "social_agent_failed"
        setConnectionMessage(socialErrorMessage(code))
      }
    })
  }

  const canGenerate = prediction.league && prediction.homeTeam && prediction.awayTeam && prediction.prediction
  const connected = agentState?.connected
  const canPublish = connected && agentState?.publishEnabled
  const redirectUri = agentState?.redirectUri || "https://aicarry.online/api/social/threads/oauth/callback"
  const deauthorizeCallbackUrl = agentState?.deauthorizeCallbackUrl || "https://aicarry.online/api/social/threads/deauthorize"
  const dataDeletionCallbackUrl = agentState?.dataDeletionCallbackUrl || "https://aicarry.online/api/social/threads/data-deletion"

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]">
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <PlugZap className="h-5 w-5 text-primary" />
            <h2 className="font-semibold">Threads API</h2>
          </div>
          {connected ? (
            <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">Подключён</span>
          ) : agentState?.configured ? (
            <Button asChild size="sm" disabled={isStatePending}>
              <a href="/api/social/threads/oauth/start">Подключить Threads</a>
            </Button>
          ) : (
            <Button size="sm" disabled>Подключить Threads</Button>
          )}
        </div>
        <div className="rounded-lg border border-border bg-secondary/35 p-3 text-sm text-muted-foreground">
          {connected ? <p>Подключён аккаунт @{agentState?.username || agentState?.providerUserId}. Токен до {agentState?.accessTokenExpiresAt ? new Date(agentState.accessTokenExpiresAt).toLocaleDateString("ru-RU") : "неизвестно"}.</p> : <p>Threads не подключён. Добавьте URL ниже в Meta и подключите аккаунт.</p>}
          <p className="mt-1 break-all">Redirect Callback URL: {redirectUri}</p>
          <p className="mt-1 break-all">Deauthorize Callback URL: {deauthorizeCallbackUrl}</p>
          <p className="mt-1 break-all">Data Deletion Request URL: {dataDeletionCallbackUrl}</p>
          <p className="mt-2 text-xs">В Meta поле redirect нужно не только ввести, но и выбрать появившийся dropdown-чип.</p>
          {!agentState?.publishEnabled && <p className="mt-1 text-amber-700 dark:text-amber-300">Публикация выключена: SOCIAL_PUBLISH_ENABLED=false.</p>}
          {connectionMessage && <p className="mt-3 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground">{connectionMessage}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {connected && <Button type="button" variant="outline" size="sm" asChild><a href="/api/social/threads/oauth/start">Переподключить</a></Button>}
          {connected && <Button type="button" variant="outline" size="sm" onClick={disconnect} disabled={isStatePending}>Отключить Threads</Button>}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <div className="mb-5 flex items-center gap-2">
          <FilePenLine className="h-5 w-5 text-primary" />
          <h2 className="font-semibold">Данные прогноза</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Вид спорта"><Input value={prediction.sport} onChange={(e) => update("sport", e.target.value)} /></Field>
          <Field label="Лига"><Input value={prediction.league} onChange={(e) => update("league", e.target.value)} placeholder="Premier League" /></Field>
          <Field label="Хозяева"><Input value={prediction.homeTeam} onChange={(e) => update("homeTeam", e.target.value)} /></Field>
          <Field label="Гости"><Input value={prediction.awayTeam} onChange={(e) => update("awayTeam", e.target.value)} /></Field>
          <Field label="Начало матча"><Input type="datetime-local" value={prediction.startsAt} onChange={(e) => update("startsAt", e.target.value)} /></Field>
          <Field label="Вероятность, %"><Input type="number" min="0" max="100" value={prediction.probability === undefined ? "" : Math.round(prediction.probability * 100)} onChange={(e) => update("probability", e.target.value ? Number(e.target.value) / 100 : undefined)} /></Field>
        </div>
        <div className="mt-4 grid gap-4">
          <Field label="Прогноз"><Input value={prediction.prediction} onChange={(e) => update("prediction", e.target.value)} placeholder="Arsenal не проиграет (1X)" /></Field>
          <Field label="Аргументы — по одному на строку"><Textarea rows={5} value={reasons} onChange={(e) => setReasons(e.target.value)} /></Field>
        </div>
        <Button className="mt-5" onClick={generatePostDraft} disabled={!canGenerate}>Создать пост Threads</Button>
      </section>

      <section className="space-y-4 lg:col-span-2">
        <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <p className="font-medium">Безопасный режим</p>
            <p className="mt-1 text-muted-foreground">Carry ничего не отправляет без нажатия кнопки. Ответы можно отредактировать перед публикацией.</p>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <div className="mb-2 flex items-center gap-2"><Search className="h-5 w-5 text-primary" /><h2 className="font-semibold">Автоответы по Threads</h2></div>
          <p className="mb-4 text-sm text-muted-foreground">Carry сам ищет посты по матчу, готовит ответы с аргументами прогноза, а вы только редактируете и подтверждаете отправку.</p>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Матч, команды, лига или ключевые слова" />
            <Button type="button" onClick={findAndDraftReplies} disabled={isSearchPending || !connected}>
              {isSearchPending ? "Ищу и готовлю…" : "Найти посты и подготовить ответы"}
            </Button>
          </div>
          {discoveryQueries.length > 0 && <div className="mt-3 flex flex-wrap gap-2">
            {discoveryQueries.map((query) => <a key={query} href={threadsSearchUrl(query)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-3 py-1.5 text-xs hover:bg-accent"><ExternalLink className="h-3.5 w-3.5" />Открыть: {query}</a>)}
          </div>}
          {!connected && <p className="mt-2 text-xs text-muted-foreground">Для API-поиска сначала подключите Threads аккаунт. В app permissions должен быть `threads_keyword_search`.</p>}
          {searchMessage && <p role="status" className="mt-3 text-sm text-muted-foreground">{searchMessage}</p>}
          {replyCandidates.length > 0 && <div className="mt-4 grid gap-4">
            {replyCandidates.map((candidate, index) => (
              <div key={`${candidate.post.id}-${index}`} className="rounded-lg border border-border bg-secondary/25 p-4">
                <div className="mb-3 rounded-md border border-border bg-background p-3 text-sm">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{candidate.post.username ? `@${candidate.post.username}` : "Threads"}{formatTimestamp(candidate.post.timestamp) ? ` · ${formatTimestamp(candidate.post.timestamp)}` : ""}</span>
                    <span>найдено по: {candidate.searchQuery}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{candidate.post.text || "Без текста в ответе API."}</p>
                  {candidate.post.permalink && <a href={candidate.post.permalink} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline"><ExternalLink className="h-3.5 w-3.5" />Открыть пост</a>}
                </div>
                <Textarea maxLength={SOCIAL_CHARACTER_LIMITS[candidate.draft.platform]} rows={6} value={candidate.draft.content} onChange={(event) => updateReplyCandidate(index, event.target.value)} />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">Ответ отправится в найденный пост. ID используется только внутри API.</span>
                  <Button type="button" onClick={() => publish(candidate.draft.content, candidate.post.id, setSearchMessage)} disabled={isPending || !canPublish}><Send className="h-4 w-4" />Отправить ответ</Button>
                </div>
              </div>
            ))}
          </div>}
        </div>

        {drafts.length === 0 ? <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Заполните прогноз, чтобы увидеть версию для нового поста Threads.</div> : drafts.map((draft, index) => (
          <div key={draft.platform} className="rounded-xl border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Новый пост Threads</h3><span className="text-xs text-muted-foreground">{draft.content.length} символов</span></div>
            <Textarea maxLength={SOCIAL_CHARACTER_LIMITS[draft.platform]} rows={9} value={draft.content} onChange={(e) => setDrafts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, content: e.target.value } : item))} />
            <div className="mt-3 flex justify-end">
              <Button type="button" onClick={() => publish(draft.content, null, setMessage)} disabled={isPending || !canPublish}><Send className="h-4 w-4" />Отправить новый пост</Button>
            </div>
          </div>
        ))}
        {message && <div className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p className="break-words">{message}</p></div>}

        <details className="rounded-xl border border-border bg-card p-5">
          <summary className="cursor-pointer list-none"><span className="inline-flex items-center gap-2 font-semibold"><MessageCircleReply className="h-5 w-5 text-primary" />Ручной черновик по тексту поста</span></summary>
          <p className="mb-4 mt-2 text-sm text-muted-foreground">Если API-поиск Meta ничего не вернул, можно вставить текст поста вручную и получить черновик для копирования.</p>
          <Textarea maxLength={1000} rows={5} value={externalComment} onChange={(event) => { setExternalComment(event.target.value); setManualReplyMessage("") }} placeholder="Текст поста или комментария..." />
          <Button type="button" className="mt-3" onClick={generateManualReply} disabled={isReplyPending || externalComment.trim().length === 0}>{isReplyPending ? "Carry готовит ответ…" : "Подготовить черновик"}</Button>
          {manualReplyDraft && <Textarea className="mt-4" maxLength={SOCIAL_CHARACTER_LIMITS[manualReplyDraft.platform]} rows={6} value={manualReplyDraft.content} onChange={(event) => setManualReplyDraft({ ...manualReplyDraft, content: event.target.value })} />}
          {manualReplyMessage && <p role="status" className="mt-3 break-words text-sm text-muted-foreground">{manualReplyMessage}</p>}
        </details>
      </section>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-1.5"><Label>{label}</Label>{children}</div>
}
