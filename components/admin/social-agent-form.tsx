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
  const [replyPlatform, setReplyPlatform] = useState<"x" | "threads">("x")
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
    if (mode === "now" && !window.confirm("\u041e\u043f\u0443\u0431\u043b\u0438\u043a\u043e\u0432\u0430\u0442\u044c \u043e\u0431\u0430 \u043f\u043e\u0441\u0442\u0430 \u0441\u0435\u0439\u0447\u0430\u0441? \u041e\u043d\u0438 \u0441\u0440\u0430\u0437\u0443 \u043f\u043e\u044f\u0432\u044f\u0442\u0441\u044f \u0432 X \u0438 Threads.")) return
    startTransition(async () => {
      try {
        const result = mode === "now" ? await publishSocialDraftsNow(drafts) : await sendSocialDraftsToPostiz(drafts)
        setMessage(mode === "now"
          ? `\u041e\u043f\u0443\u0431\u043b\u0438\u043a\u043e\u0432\u0430\u043d\u043e \u043f\u043e\u0441\u0442\u043e\u0432: ${result.length}.`
          : `\u0421\u043e\u0437\u0434\u0430\u043d\u043e \u0447\u0435\u0440\u043d\u043e\u0432\u0438\u043a\u043e\u0432 \u0432 Postiz: ${result.length}. \u041d\u0438\u0447\u0435\u0433\u043e \u043d\u0435 \u043e\u043f\u0443\u0431\u043b\u0438\u043a\u043e\u0432\u0430\u043d\u043e.`)
        setDrafts([])
      } catch (error) {
        const code = error instanceof Error ? error.message : "social_agent_failed"
        setMessage(code === "social_publishing_disabled"
          ? "\u0414\u043b\u044f \u043f\u0443\u0431\u043b\u0438\u043a\u0430\u0446\u0438\u0438 \u0432\u043a\u043b\u044e\u0447\u0438\u0442\u0435 SOCIAL_PUBLISH_ENABLED=true."
          : code === "postiz_timeout"
            ? "Postiz \u043c\u043e\u0433 \u043f\u0440\u0438\u043d\u044f\u0442\u044c \u0437\u0430\u043f\u0440\u043e\u0441. \u041f\u0440\u043e\u0432\u0435\u0440\u044c\u0442\u0435 Postiz \u043f\u0435\u0440\u0435\u0434 \u043f\u043e\u0432\u0442\u043e\u0440\u043e\u043c."
            : "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043e\u0442\u043f\u0440\u0430\u0432\u0438\u0442\u044c \u043f\u043e\u0441\u0442\u044b \u0432 Postiz.")
      }
    })
  }
  function generateReply() {
    setReplyMessage("")
    startReplyTransition(async () => {
      try {
        const draft = await generateSocialReplyDraft({ platform: replyPlatform, externalComment })
        setReplyDraft(draft)
      } catch (error) {
        const code = error instanceof Error ? error.message : "social_reply_generation_failed"
        setReplyMessage(code === "social_agent_disabled"
          ? "\u0412\u043a\u043b\u044e\u0447\u0438\u0442\u0435 SOCIAL_AGENT_ENABLED=true \u0432 \u043e\u043a\u0440\u0443\u0436\u0435\u043d\u0438\u0438."
          : "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043f\u043e\u0434\u0433\u043e\u0442\u043e\u0432\u0438\u0442\u044c \u0431\u0435\u0437\u043e\u043f\u0430\u0441\u043d\u044b\u0439 \u043e\u0442\u0432\u0435\u0442.")
      }
    })
  }
  async function copyReply() {
    if (!replyDraft) return
    try {
      await navigator.clipboard.writeText(replyDraft.content)
      setReplyMessage("\u041e\u0442\u0432\u0435\u0442 \u0441\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u043d.")
    } catch {
      setReplyMessage("\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0441\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u043e\u0442\u0432\u0435\u0442.")
    }
  }
  const canGenerate = prediction.league && prediction.homeTeam && prediction.awayTeam && prediction.prediction
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]">
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="mb-5 flex items-center gap-2"><FilePenLine className="h-5 w-5 text-primary" /><h2 className="font-semibold">Данные прогноза</h2></div>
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
        <Button className="mt-5" onClick={generate} disabled={!canGenerate}>Создать черновики</Button>
      </section>
      <section className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div><p className="font-medium">{"\u0411\u0435\u0437\u043e\u043f\u0430\u0441\u043d\u044b\u0439 \u0440\u0435\u0436\u0438\u043c"}</p><p className="mt-1 text-muted-foreground">{"Carry \u043d\u0438\u0447\u0435\u0433\u043e \u043d\u0435 \u043f\u0443\u0431\u043b\u0438\u043a\u0443\u0435\u0442 \u0431\u0435\u0437 \u0432\u0430\u0448\u0435\u0433\u043e \u044f\u0432\u043d\u043e\u0433\u043e \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043d\u0438\u044f. \u041e\u0442\u0432\u0435\u0442\u044b \u0432\u0441\u0435\u0433\u0434\u0430 \u043e\u0441\u0442\u0430\u044e\u0442\u0441\u044f \u0440\u0435\u0434\u0430\u043a\u0442\u0438\u0440\u0443\u0435\u043c\u044b\u043c\u0438 \u0447\u0435\u0440\u043d\u043e\u0432\u0438\u043a\u0430\u043c\u0438."}</p></div>
        </div>
        {drafts.length === 0 ? <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Заполните прогноз, чтобы увидеть версии для X и Threads.</div> : drafts.map((draft, index) => (
          <div key={draft.platform} className="rounded-xl border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">{draft.platform === "x" ? "X" : "Threads"}</h3><span className="text-xs text-muted-foreground">{draft.content.length} символов</span></div>
            <Textarea maxLength={SOCIAL_CHARACTER_LIMITS[draft.platform]} rows={draft.platform === "x" ? 7 : 11} value={draft.content} onChange={(e) => setDrafts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, content: e.target.value } : item))} />
          </div>
        ))}
        {drafts.length > 0 && <div className="grid gap-2 sm:grid-cols-2"><Button variant="secondary" onClick={() => sendDrafts("draft")} disabled={isPending}>{isPending ? "\u041e\u0442\u043f\u0440\u0430\u0432\u043b\u044f\u044e\u2026" : "\u0421\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u044c \u0432 Postiz"}</Button><Button onClick={() => sendDrafts("now")} disabled={isPending}>{"\u041e\u043f\u0443\u0431\u043b\u0438\u043a\u043e\u0432\u0430\u0442\u044c \u0441\u0435\u0439\u0447\u0430\u0441"}</Button></div>}
        {message && <div className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p>{message}</p></div>}
        <div className="rounded-xl border border-border bg-card p-5">
          <div className="mb-2 flex items-center gap-2"><MessageCircleReply className="h-5 w-5 text-primary" /><h2 className="font-semibold">{"\u041e\u0442\u0432\u0435\u0442 \u043d\u0430 \u043a\u043e\u043c\u043c\u0435\u043d\u0442\u0430\u0440\u0438\u0439"}</h2></div>
          <p className="mb-4 text-sm text-muted-foreground">{"\u0412\u0441\u0442\u0430\u0432\u044c\u0442\u0435 \u043a\u043e\u043c\u043c\u0435\u043d\u0442\u0430\u0440\u0438\u0439: Carry \u043f\u043e\u0434\u0433\u043e\u0442\u043e\u0432\u0438\u0442 \u0431\u0435\u0437\u043e\u043f\u0430\u0441\u043d\u044b\u0439 \u0447\u0435\u0440\u043d\u043e\u0432\u0438\u043a \u043d\u0430 \u0435\u0433\u043e \u044f\u0437\u044b\u043a\u0435."}</p>
          <div className="mb-3 flex gap-2">
            {(["x", "threads"] as const).map((platform) => <Button key={platform} type="button" size="sm" variant={replyPlatform === platform ? "default" : "outline"} onClick={() => { setReplyPlatform(platform); setReplyDraft(null); setReplyMessage("") }}>{platform === "x" ? "X" : "Threads"}</Button>)}
          </div>
          <Textarea maxLength={1000} rows={5} value={externalComment} onChange={(event) => { setExternalComment(event.target.value); setReplyMessage("") }} placeholder="@user: ..." />
          <Button type="button" className="mt-3 w-full" onClick={generateReply} disabled={isReplyPending || externalComment.trim().length === 0}>{isReplyPending ? "Carry \u0433\u043e\u0442\u043e\u0432\u0438\u0442 \u043e\u0442\u0432\u0435\u0442\u2026" : "\u041f\u043e\u0434\u0433\u043e\u0442\u043e\u0432\u0438\u0442\u044c \u043e\u0442\u0432\u0435\u0442"}</Button>
          {replyDraft && <div className="mt-4 space-y-3"><Textarea maxLength={SOCIAL_CHARACTER_LIMITS[replyDraft.platform]} rows={6} value={replyDraft.content} onChange={(event) => setReplyDraft({ ...replyDraft, content: event.target.value })} /><Button type="button" variant="secondary" className="w-full" onClick={copyReply}><Copy className="h-4 w-4" />{"\u0421\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u043e\u0442\u0432\u0435\u0442"}</Button></div>}
          {replyMessage && <p role="status" className="mt-3 text-sm text-muted-foreground">{replyMessage}</p>}
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{"Postiz \u043d\u0435 \u0434\u0430\u0451\u0442 API \u0434\u043b\u044f \u043e\u0442\u0432\u0435\u0442\u0430 \u043d\u0430 \u0447\u0443\u0436\u043e\u0439 \u043a\u043e\u043c\u043c\u0435\u043d\u0442\u0430\u0440\u0438\u0439, \u043f\u043e\u044d\u0442\u043e\u043c\u0443 \u043e\u0442\u0432\u0435\u0442 \u0441\u043d\u0430\u0447\u0430\u043b\u0430 \u043a\u043e\u043f\u0438\u0440\u0443\u0435\u0442\u0441\u044f \u0438 \u043f\u0440\u043e\u0432\u0435\u0440\u044f\u0435\u0442\u0441\u044f \u0432\u0440\u0443\u0447\u043d\u0443\u044e."}</p>
        </div>
      </section>
    </div>
  )
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-1.5"><Label>{label}</Label>{children}</div>
}
