"use client"

import { generateSocialReplyDraft, publishSocialDraftsNow, sendSocialDraftsToPostiz } from "@/app/actions/social-agent"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { generateSocialDrafts, SOCIAL_CHARACTER_LIMITS } from "@/lib/social/content-generator"
import type { SocialDraft, SocialPrediction } from "@/lib/social/types"
import { CheckCircle2, Copy, FilePenLine, MessageCircleReply, ShieldCheck } from "lucide-react"
import { useState, useTransition, type ReactNode } from "react"

const initialPrediction: SocialPrediction = { sport: "Футбол", league: "", homeTeam: "", awayTeam: "", startsAt: "", prediction: "", reasons: [] }

export function SocialAgentForm() {
  const [prediction, setPrediction] = useState(initialPrediction)
  const [reasons, setReasons] = useState("")
  const [drafts, setDrafts] = useState<SocialDraft[]>([])
  const [message, setMessage] = useState("")
  const [externalComment, setExternalComment] = useState("")
  const [replyDraft, setReplyDraft] = useState<SocialDraft | null>(null)
  const [replyMessage, setReplyMessage] = useState("")
  const [isReplyPending, startReplyTransition] = useTransition()
  const [isPending, startTransition] = useTransition()

  function update(field: keyof SocialPrediction, value: string | number | undefined) {
    setPrediction((current) => ({ ...current, [field]: value }))
  }

  function generate() {
    setMessage("")
    setDrafts(generateSocialDrafts({ ...prediction, reasons: reasons.split("\n").map((reason) => reason.trim()).filter(Boolean) }))
  }

  function sendDrafts(mode: "draft" | "now") {
    if (mode === "now" && !window.confirm("Опубликовать пост в Threads сейчас? Он сразу появится в аккаунте.")) return
    startTransition(async () => {
      try {
        const result = mode === "now" ? await publishSocialDraftsNow(drafts) : await sendSocialDraftsToPostiz(drafts)
        setMessage(mode === "now"
          ? `Опубликовано постов в Threads: ${result.length}.`
          : `Создано черновиков Threads в Postiz: ${result.length}. Ничего не опубликовано.`)
        setDrafts([])
      } catch (error) {
        const code = error instanceof Error ? error.message : "social_agent_failed"
        setMessage(code === "social_publishing_disabled"
          ? "Для публикации включите SOCIAL_PUBLISH_ENABLED=true."
          : code === "social_agent_disabled"
            ? "Включите SOCIAL_AGENT_ENABLED=true в окружении."
            : code === "postiz_not_configured"
              ? "Postiz не настроен: нужны POSTIZ_API_KEY и POSTIZ_THREADS_INTEGRATION_ID."
              : code === "postiz_timeout"
                ? "Postiz мог принять запрос. Проверьте Postiz перед повтором."
                : "Не удалось отправить пост в Postiz.")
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
        setReplyMessage(code === "social_agent_disabled"
          ? "Включите SOCIAL_AGENT_ENABLED=true в окружении."
          : "Не удалось подготовить безопасный ответ.")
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

  const canGenerate = prediction.league && prediction.homeTeam && prediction.awayTeam && prediction.prediction

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]">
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
      </section>

      <section className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <p className="font-medium">Безопасный режим</p>
            <p className="mt-1 text-muted-foreground">Carry ничего не публикует без явного подтверждения. Ответы всегда остаются редактируемыми черновиками.</p>
          </div>
        </div>

        {drafts.length === 0 ? <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Заполните прогноз, чтобы увидеть версию для Threads.</div> : drafts.map((draft, index) => (
          <div key={draft.platform} className="rounded-xl border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Threads</h3><span className="text-xs text-muted-foreground">{draft.content.length} символов</span></div>
            <Textarea maxLength={SOCIAL_CHARACTER_LIMITS[draft.platform]} rows={11} value={draft.content} onChange={(e) => setDrafts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, content: e.target.value } : item))} />
          </div>
        ))}
        {drafts.length > 0 && <div className="grid gap-2 sm:grid-cols-2"><Button variant="secondary" onClick={() => sendDrafts("draft")} disabled={isPending}>{isPending ? "Отправляю…" : "Сохранить в Postiz"}</Button><Button onClick={() => sendDrafts("now")} disabled={isPending}>Опубликовать сейчас</Button></div>}
        {message && <div className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p>{message}</p></div>}

        <div className="rounded-xl border border-border bg-card p-5">
          <div className="mb-2 flex items-center gap-2"><MessageCircleReply className="h-5 w-5 text-primary" /><h2 className="font-semibold">Ответ на комментарий Threads</h2></div>
          <p className="mb-4 text-sm text-muted-foreground">Вставьте комментарий: Carry подготовит безопасный черновик на его языке.</p>
          <Textarea maxLength={1000} rows={5} value={externalComment} onChange={(event) => { setExternalComment(event.target.value); setReplyMessage("") }} placeholder="@user: ..." />
          <Button type="button" className="mt-3 w-full" onClick={generateReply} disabled={isReplyPending || externalComment.trim().length === 0}>{isReplyPending ? "Carry готовит ответ…" : "Подготовить ответ"}</Button>
          {replyDraft && <div className="mt-4 space-y-3"><Textarea maxLength={SOCIAL_CHARACTER_LIMITS[replyDraft.platform]} rows={6} value={replyDraft.content} onChange={(event) => setReplyDraft({ ...replyDraft, content: event.target.value })} /><Button type="button" variant="secondary" className="w-full" onClick={copyReply}><Copy className="h-4 w-4" />Скопировать ответ</Button></div>}
          {replyMessage && <p role="status" className="mt-3 text-sm text-muted-foreground">{replyMessage}</p>}
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Сейчас ответ готовится как черновик: проверьте его и вставьте вручную в Threads.</p>
        </div>
      </section>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-1.5"><Label>{label}</Label>{children}</div>
}
