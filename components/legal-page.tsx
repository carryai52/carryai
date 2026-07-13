import type { ReactNode } from "react"
import Link from "next/link"
import { AicarryLogo } from "@/components/aicarry-logo"
import { SiteFooter } from "@/components/site-footer"

export function LegalPage({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#090a0c] text-zinc-100">
      <header className="border-b border-white/10 px-5 py-4">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Link href="/" aria-label="На главную"><AicarryLogo className="h-7" /></Link>
          <Link className="text-sm text-zinc-400 transition-colors hover:text-white" href="/">На главную</Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-14">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-zinc-500">Обновлено 13 июля 2026</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-5 max-w-3xl text-lg leading-8 text-zinc-400">{intro}</p>
        <article className="legal-copy mt-12 space-y-9">{children}</article>
      </main>
      <SiteFooter />
    </div>
  )
}
