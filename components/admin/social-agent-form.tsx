"use client"
import { sendSocialDraftsToPostiz } from "@/app/actions/social-agent"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { generateSocialDrafts, SOCIAL_CHARACTER_LIMITS } from "@/lib/social/content-generator"
import type { SocialDraft, SocialPrediction } from "@/lib/social/types"
import { CheckCircle2, FilePenLine, ShieldCheck } from "lucide-react"
import { useState, useTransition, type ReactNode } from "react"

const initialPrediction: SocialPrediction = { sport: "Футбол", league: "", homeTeam: "", awayTeam: "", startsAt: "", prediction: "", reasons: [] }

export function SocialAgentForm() {
  const [prediction, setPrediction] = useState(initialPrediction)
  const [reasons, setReasons] = useState("")
  const [drafts, setDrafts] = useState<SocialDraft[]>([])
  const [message, setMessage] = useState("")
  const [isPending, startTransition] = useTransition()
  function update(field: keyof SocialPrediction, value: string | number | undefined) {
    setPrediction((current) => ({ ...current, [field]: value }))
  }
  function generate() {
    setMessage("")
    setDrafts(generateSocialDrafts({ ...prediction, reasons: reasons.split("\n").map((reason) => reason.trim()).filter(Boolean) }))
  }
  function sendDrafts() {
    startTransition(async () => {
      try {
        const result = await sendSocialDraftsToPostiz(drafts)
        setMessage(`Создано черновиков в Postiz: ${result.length}. Ничего не опубликовано.`)
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Не удалось создать черновики")
      }
    })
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
          <div><p className="font-medium">Безопасный режим</p><p className="mt-1 text-muted-foreground">AICarry создаёт только черновики. Публикация и расписание доступны после проверки в Postiz.</p></div>
        </div>
        {drafts.length === 0 ? <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Заполните прогноз, чтобы увидеть версии для X и Threads.</div> : drafts.map((draft, index) => (
          <div key={draft.platform} className="rounded-xl border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">{draft.platform === "x" ? "X" : "Threads"}</h3><span className="text-xs text-muted-foreground">{draft.content.length} символов</span></div>
            <Textarea maxLength={SOCIAL_CHARACTER_LIMITS[draft.platform]} rows={draft.platform === "x" ? 7 : 11} value={draft.content} onChange={(e) => setDrafts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, content: e.target.value } : item))} />
          </div>
        ))}
        {drafts.length > 0 && <Button className="w-full" variant="secondary" onClick={sendDrafts} disabled={isPending}>{isPending ? "Создаю черновики…" : "Отправить как черновики в Postiz"}</Button>}
        {message && <div className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p>{message}</p></div>}
      </section>
    </div>
  )
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-1.5"><Label>{label}</Label>{children}</div>
}
