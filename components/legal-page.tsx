"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { AicarryLogo } from "@/components/aicarry-logo"
import { SiteFooter } from "@/components/site-footer"
import { useI18n } from "@/lib/i18n"

export function LegalPage({ title, introRu, introEn, children, childrenEn }: { title: string; introRu: string; introEn: string; children: ReactNode; childrenEn: ReactNode }) {
  const { lang, t } = useI18n()
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border px-5 py-4">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Link href="/" aria-label={t("home")}><AicarryLogo className="h-7" /></Link>
          <Link className="text-sm text-muted-foreground transition-colors hover:text-foreground" href="/">{t("home")}</Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-14">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-muted-foreground">{t("updatedAt")}</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-5 max-w-3xl text-lg leading-8 text-muted-foreground">{lang === "ru" ? introRu : introEn}</p>
        <article className="legal-copy mt-12 space-y-9">{lang === "ru" ? children : childrenEn}</article>
      </main>
      <SiteFooter />
    </div>
  )
}
