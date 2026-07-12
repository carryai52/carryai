"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { adminUpdateUser } from "@/app/actions/admin"

export function UserPlanEditor({
  userId,
  currentPlan,
  currentTokens,
}: {
  userId: string
  currentPlan: string
  currentTokens: number
}) {
  const [plan, setPlan] = useState(currentPlan)
  const [tokens, setTokens] = useState(String(currentTokens))
  const [isPending, startTransition] = useTransition()
  const [saved, setSaved] = useState(false)
  const router = useRouter()

  const save = () => {
    startTransition(async () => {
      await adminUpdateUser(userId, { plan, tokens: Number(tokens) })
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      router.refresh()
    })
  }

  return (
    <div className="mt-3 flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Тариф
        <select
          value={plan}
          onChange={(e) => setPlan(e.target.value)}
          className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="free">Free</option>
          <option value="pro">Pro</option>
          <option value="high">High</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Токены
        <input
          type="number"
          min={0}
          value={tokens}
          onChange={(e) => setTokens(e.target.value)}
          className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </label>
      <button
        type="button"
        onClick={save}
        disabled={isPending}
        className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
      >
        {isPending ? "Сохранение..." : saved ? "Сохранено" : "Сохранить"}
      </button>
    </div>
  )
}
