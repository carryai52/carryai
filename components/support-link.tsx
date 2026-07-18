"use client"

import { useEffect, useId, useState, type ReactNode } from "react"
import { useI18n } from "@/lib/i18n"
import { buildSupportMailto, copySupportAddress, SUPPORT_EMAIL, type SupportContext } from "@/lib/support"

function legacyCopy(value: string): boolean {
  const textarea = document.createElement("textarea")
  textarea.value = value
  textarea.readOnly = true
  textarea.setAttribute("aria-hidden", "true")
  textarea.style.position = "fixed"
  textarea.style.left = "-9999px"
  document.body.appendChild(textarea)
  textarea.select()

  try {
    return document.execCommand("copy")
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}

export function SupportLink({
  children,
  className,
  context,
  feedbackClassName = "mt-1 block text-[11px] text-muted-foreground",
}: {
  children: ReactNode
  className?: string
  context: SupportContext
  feedbackClassName?: string
}) {
  const { lang, t } = useI18n()
  const [pageUrl, setPageUrl] = useState<string>()
  const [feedback, setFeedback] = useState<string>()
  const feedbackId = useId()

  useEffect(() => {
    setPageUrl(window.location.href)
  }, [])

  const href = buildSupportMailto({ ...context, lang, pageUrl })
  const handleClick = () => {
    const clipboard = navigator.clipboard?.writeText.bind(navigator.clipboard)
    void copySupportAddress({ writeText: clipboard, fallbackCopy: legacyCopy }).then((copied) => {
      setFeedback(copied ? `${t("copied")}: ${SUPPORT_EMAIL}` : SUPPORT_EMAIL)
    })
    // Keep the native mailto navigation. If the browser has no mail handler,
    // the copied address and visible status below are the fallback.
  }

  return (
    <>
      <a
        href={href}
        target="_self"
        className={className}
        aria-describedby={feedback ? feedbackId : undefined}
        onClick={handleClick}
      >
        {children}
      </a>
      {feedback && <span id={feedbackId} role="status" className={feedbackClassName}>{feedback}</span>}
    </>
  )
}
