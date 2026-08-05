"use client"

import Link from "next/link"
import { useI18n } from "@/lib/i18n"
import { SupportLink } from "@/components/support-link"

export function SiteFooter() {
  const { t } = useI18n()
  return (
    <footer className="border-t border-border px-5 py-8 text-sm text-muted-foreground">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <p>{t("footerCopy")}</p>
        <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label={t("legalNavigation")}>
          <Link className="transition-colors hover:text-foreground" href="/privacy">Privacy Policy</Link>
          <Link className="transition-colors hover:text-foreground" href="/terms">Terms of Service</Link>
          <Link className="transition-colors hover:text-foreground" href="/refund">Refund Policy</Link>
          <a className="transition-colors hover:text-foreground" href="https://brave.com/search/api/" rel="noreferrer" target="_blank">Search powered by Brave</a>
          <SupportLink context={{ kind: "general" }} className="transition-colors hover:text-foreground" feedbackClassName="basis-full text-[11px] text-muted-foreground">support@aicarry.online</SupportLink>
        </nav>
      </div>
    </footer>
  )
}
