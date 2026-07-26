"use client"

import { disconnectThreads, generateSocialReplyDraft, getSocialAgentState, publishGeneratedThreadsDraft } from "@/app/actions/social-agent"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { generateSocialDrafts, generateThreadsSearchQueries, SOCIAL_CHARACTER_LIMITS, threadsSearchUrl } from "@/lib/social/content-generator"
import type { SocialDraft, SocialPrediction, ThreadsConnectionStatus } from "@/lib/social/types"
import { CheckCircle2, Copy, ExternalLink, FilePenLine, Link2, MessageCircleReply, PlugZap, Search, Send, ShieldCheck } from "lucide-react"
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react"

const initialPrediction: SocialPrediction = { sport: "Футбол", league: "", homeTeam: "", awayTeam: "", startsAt: "", prediction: "", reasons: [] }

function socialErrorMessage(code: string) {
  if (code === "social_agent_disabled") return "Включите SOCIAL_AGENT_ENABLED=true в окружении."
  if (code === "social_publishing_disabled") return "Для отправки включите SOCIAL_PUBLISH_ENABLED=true."
  if (code === "threads_not_configured" || code === "threads_invalid_configuration") return "Threads API не настроен: нужны THREADS_APP_ID, THREADS_APP_SECRET и redirect URL."
  if (code === "threads_auth_required") return "Сначала подключите аккаунт Threads."
  if (code === "threads_auth_failed") return "Threads отклонил авторизацию. Подключите аккаунт заново."
  if (code === "threads_rate_limited") return "Threads ограничил частоту запросов. Повторите позже."
  if (code === "social_invalid_input") return "Проверьте текст и ID поста. Для ответа нужен числовой Threads post ID, не ссылка."
  if (code === "threads_timeout") return "Threads не ответил вовремя. Проверьте аккаунт перед повтором."
  return "Не удалось выполнить действие Threads."
}

export function SocialAgentForm() {
  const [prediction, setPrediction] = useState(initialPrediction)
  const [reasons, setReasons] = useState("")
  const [drafts, setDrafts] = useState<SocialDraft[]>([])
  const [message, setMessage] = useState("")
  const [targetPostId, setTargetPostId] = useState("")
  const [externalComment, setExternalComment] = useState("")
  const [replyTargetPostId, setReplyTargetPostId] = useState("")
  const [replyDraft, setReplyDraft] = useState<SocialDraft | null>(null)
  const [replyMessage, setReplyMessage] = useState("")
  const [agentState, setAgentState] = useState<ThreadsConnectionStatus | null>(null)
  const [isStatePending, startStateTransition] = useTransition()
  const [isReplyPending, startReplyTransition] = useTransition()
  const [isPending, startTransition] = useTransition()

  const searchQueries = useMemo(() => generateThreadsSearchQueries(prediction), [prediction])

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
  }, [])

  function update(field: keyof SocialPrediction, value: string | number | undefined) {
    setPrediction((current) => ({ ...current, [field]: value }))
  }

  function generate() {
    setMessage("")
    setDrafts(generateSocialDrafts({ ...prediction, reasons: reasons.split("\n").map((reason) => reason.trim()).filter(Boolean) }))
  }

  function publish(content: string, replyToId: string, setStatus: (message: string) => void) {
    const action = replyToId.trim() ? "ответ" : "пост"
    if (!window.confirm(`Отправить ${action} в Threads сейчас?`)) return
    startTransition(async () => {
      try {
        const result = await publishGeneratedThreadsDraft({ content, replyToId: replyToId.trim() || null })
        setStatus(result.permalink ? `Отправлено в Threads: ${result.permalink}` : `Отправлено в Threads. ID: ${result.postId}`)
        refreshState()
      } catch (error) {
        const code = error instanceof Error ? error.message : "social_agent_failed"
        setStatus(socialErrorMessage(code))
      }
    })
  }

  function generateReply() {
    setReplyMessage("")
    startReplyTransition(async () => {
      try {
        const draft = await generateSocialReplyDraft({ platform: "threads", externalComment })
        setReplyDraft(draft)
      } catch (error) {
        const code = error instanceof Error ? error.message : "social_reply_generation_failed"
        setReplyMessage(code === "social_external_comment_rejected" ? "Комментарий отклонён фильтром безопасности." : socialErrorMessage(code))
      }
    })
  }

  async function copyReply() {
    if (!replyDraft) return
    try {
      await navigator.clipboard.writeText(replyDraft.content)
      setReplyMessage("Ответ скопирован.")
    } catch {
      setReplyMessage("Не удалось скопировать ответ.")
    }
  }

  function disconnect() {
    startStateTransition(async () => {
      try {
        setAgentState(await disconnectThreads())
      } catch (error) {
        const code = error instanceof Error ? error.message : "social_agent_failed"
        setMessage(socialErrorMessage(code))
      }
    })
  }

  const canGenerate = prediction.league && prediction.homeTeam && prediction.awayTeam && prediction.prediction
  const connected = agentState?.connected
  const canPublish = connected && agentState?.publishEnabled

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]">
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <PlugZap className="h-5 w-5 text-primary" />
            <h2 className="font-semibold">Threads API</h2>
          </div>
          <Button asChild size="sm" disabled={isStatePending || !agentState?.configured}>
            <a href="/api/social/threads/oauth/start">Подключить Threads</a>
          </Button>
        </div>
        <div className="rounded-lg border border-border bg-secondary/35 p-3 text-sm text-muted-foreground">
          {connected ? <p>Подключён аккаунт @{agentState?.username || agentState?.providerUserId}. Токен до {agentState?.accessTokenExpiresAt ? new Date(agentState.accessTokenExpiresAt).toLocaleDateString("ru-RU") : "неизвестно"}.</p> : <p>Threads не подключён. Добавьте Redirect URI в Meta и подключите аккаунт.</p>}
          <p className="mt-1 break-all">Redirect URI: {agentState?.redirectUri || "https://aicarry.online/api/social/threads/oauth/callback"}</p>
          {!agentState?.publishEnabled && <p className="mt-1 text-amber-700 dark:text-amber-300">Публикация выключена: SOCIAL_PUBLISH_ENABLED=false.</p>}
        </div>
        {connected && <Button type="button" variant="outline" size="sm" onClick={disconnect} disabled={isStatePending}>Отключить Threads</Button>}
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
        <Button className="mt-5" onClick={generate} disabled={!canGenerate}>Создать черновик Threads</Button>

        {searchQueries.length > 0 && <div className="mt-5 rounded-lg border border-border bg-secondary/35 p-3">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium"><Search className="h-4 w-4" />Поиск постов по матчу</div>
          <div className="flex flex-wrap gap-2">
            {searchQueries.map((query) => <a key={query} href={threadsSearchUrl(query)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-3 py-1.5 text-xs hover:bg-accent"><ExternalLink className="h-3.5 w-3.5" />{query}</a>)}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Официальный Threads API не даёт публичный keyword search, поэтому ссылки открывают поиск Threads. Для ответа вставьте числовой ID найденного поста ниже.</p>
        </div>}
      </section>

      <section className="space-y-4 lg:col-span-2">
        <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <p className="font-medium">Безопасный режим</p>
            <p className="mt-1 text-muted-foreground">Carry ничего не отправляет без нажатия кнопки. Каждый пост и ответ можно отредактировать перед отправкой.</p>
          </div>
        </div>

        {drafts.length === 0 ? <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Заполните прогноз, чтобы увидеть версию для Threads.</div> : drafts.map((draft, index) => (
          <div key={draft.platform} className="rounded-xl border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Threads</h3><span className="text-xs text-muted-foreground">{draft.content.length} символов</span></div>
            <Textarea maxLength={SOCIAL_CHARACTER_LIMITS[draft.platform]} rows={9} value={draft.content} onChange={(e) => setDrafts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, content: e.target.value } : item))} />
            <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <Input value={targetPostId} onChange={(event) => setTargetPostId(event.target.value)} placeholder="ID поста для ответа, пусто = новый пост" />
              <Button type="button" onClick={() => publish(draft.content, targetPostId, setMessage)} disabled={isPending || !canPublish}><Send className="h-4 w-4" />Отправить в Threads</Button>
            </div>
          </div>
        ))}
        {message && <div className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p className="break-words">{message}</p></div>}

        <div className="rounded-xl border border-border bg-card p-5">
          <div className="mb-2 flex items-center gap-2"><MessageCircleReply className="h-5 w-5 text-primary" /><h2 className="font-semibold">Ответ на пост или комментарий Threads</h2></div>
          <p className="mb-4 text-sm text-muted-foreground">Вставьте текст поста/комментария и числовой ID поста, под которым нужно ответить. Carry подготовит ответ, а вы отправите его кнопкой.</p>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_280px]">
            <Textarea maxLength={1000} rows={5} value={externalComment} onChange={(event) => { setExternalComment(event.target.value); setReplyMessage("") }} placeholder="Текст поста или комментария..." />
            <div className="space-y-2">
              <Label>Threads post ID</Label>
              <Input value={replyTargetPostId} onChange={(event) => setReplyTargetPostId(event.target.value)} placeholder="123456789012345" />
              <p className="flex items-start gap-1 text-xs text-muted-foreground"><Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />Нужен именно ID поста, не ссылка.</p>
            </div>
          </div>
          <Button type="button" className="mt-3" onClick={generateReply} disabled={isReplyPending || externalComment.trim().length === 0}>{isReplyPending ? "Carry готовит ответ…" : "Подготовить ответ"}</Button>
          {replyDraft && <div className="mt-4 space-y-3"><Textarea maxLength={SOCIAL_CHARACTER_LIMITS[replyDraft.platform]} rows={6} value={replyDraft.content} onChange={(event) => setReplyDraft({ ...replyDraft, content: event.target.value })} /><div className="grid gap-2 sm:grid-cols-2"><Button type="button" variant="secondary" onClick={copyReply}><Copy className="h-4 w-4" />Скопировать ответ</Button><Button type="button" onClick={() => publish(replyDraft.content, replyTargetPostId, setReplyMessage)} disabled={isPending || !canPublish || !replyTargetPostId.trim()}><Send className="h-4 w-4" />Отправить ответ</Button></div></div>}
          {replyMessage && <p role="status" className="mt-3 break-words text-sm text-muted-foreground">{replyMessage}</p>}
        </div>
      </section>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-1.5"><Label>{label}</Label>{children}</div>
}
