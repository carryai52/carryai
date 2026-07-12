"use client"

import { useEffect, useRef } from "react"
import { HelpCircle, Loader2 } from "lucide-react"
import { useI18n } from "@/lib/i18n"
import type { CarryUIMessage, ClarificationData, ClarificationOption } from "@/lib/ai/types"

function renderInline(text: string) {
  // minimal markdown: **bold**
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i} className="font-semibold text-foreground">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <span key={i}>{part}</span>
    ),
  )
}

function MessageText({ text }: { text: string }) {
  const blocks = text.split("\n")
  return (
    <div className="flex flex-col gap-1.5">
      {blocks.map((line, i) => {
        const trimmed = line.trim()
        if (!trimmed) return null
        if (trimmed.startsWith("### ") || trimmed.startsWith("## ")) {
          return (
            <p key={i} className="text-sm font-semibold text-foreground mt-2">
              {renderInline(trimmed.replace(/^#+\s*/, ""))}
            </p>
          )
        }
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <p key={i} className="text-sm text-foreground/90 leading-relaxed pl-4 relative">
              <span className="absolute left-1 top-[0.55em] w-1 h-1 rounded-full bg-primary" aria-hidden="true" />
              {renderInline(trimmed.slice(2))}
            </p>
          )
        }
        return (
          <p key={i} className="text-sm text-foreground/90 leading-relaxed">
            {renderInline(trimmed)}
          </p>
        )
      })}
    </div>
  )
}

function ClarificationCard({
  data,
  disabled,
  onSelect,
}: {
  data: ClarificationData
  disabled: boolean
  onSelect: (option: ClarificationOption) => void
}) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
      <div className="flex items-center gap-2">
        <HelpCircle className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">{data.question}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {data.options.map((option) => (
          <button
            key={`${option.kind}-${option.label}`}
            type="button"
            disabled={disabled}
            className="btn-3d rounded-full border border-border/60 bg-secondary/70 px-4 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
            onClick={() => onSelect(option)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function ChatMessages({
  messages,
  status,
  onClarify,
}: {
  messages: CarryUIMessage[]
  status: string
  onClarify: (option: ClarificationOption) => void
}) {
  const { t } = useI18n()
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, status])

  const isBusy = status === "submitted" || status === "streaming"

  return (
    <div className="w-full max-w-3xl mx-auto flex flex-col gap-4 px-6 py-6">
      {messages.map((message, mi) => {
        const isLast = mi === messages.length - 1
        if (message.role === "user") {
          return (
            <div key={message.id} className="self-end max-w-[85%]">
              <div className="rounded-2xl rounded-br-md bg-primary/15 border border-primary/20 px-4 py-2.5">
                {message.parts.map((part, i) =>
                  part.type === "text" ? (
                    <p key={i} className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">
                      {part.text}
                    </p>
                  ) : null,
                )}
              </div>
            </div>
          )
        }
        return (
          <div key={message.id} className="self-start w-full max-w-[95%] flex flex-col gap-3">
            {message.parts.map((part, i) => {
              if (part.type === "text" && part.text.trim()) {
                return (
                  <div key={i} className="rounded-2xl rounded-bl-md bg-secondary/50 border border-border/40 px-4 py-3">
                    <MessageText text={part.text} />
                  </div>
                )
              }
              if (part.type === "data-clarification") {
                return (
                  <ClarificationCard
                    key={i}
                    data={part.data as ClarificationData}
                    disabled={!isLast || isBusy}
                    onSelect={onClarify}
                  />
                )
              }
              if (part.type.startsWith("tool-")) {
                return null
              }
              return null
            })}
          </div>
        )
      })}

      {isBusy && (
        <div className="self-start flex items-center gap-2 rounded-2xl bg-secondary/40 border border-border/40 px-4 py-2.5">
          <Loader2 className="w-4 h-4 animate-spin text-primary" aria-hidden="true" />
          <span className="text-sm text-muted-foreground">{t("chatThinking")}</span>
        </div>
      )}

      {status === "error" && (
        <div className="self-start rounded-2xl bg-destructive/10 border border-destructive/30 px-4 py-2.5">
          <p className="text-sm text-destructive">{t("chatError")}</p>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  )
}
