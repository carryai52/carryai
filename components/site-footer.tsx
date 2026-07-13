import Link from "next/link"

export function SiteFooter() {
  return (
    <footer className="border-t border-white/10 px-5 py-8 text-sm text-zinc-400">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} aicarry. Аналитика, а не гарантия результата.</p>
        <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Юридические документы">
          <Link className="transition-colors hover:text-white" href="/privacy">Privacy Policy</Link>
          <Link className="transition-colors hover:text-white" href="/terms">Terms of Service</Link>
          <Link className="transition-colors hover:text-white" href="/refund">Refund Policy</Link>
          <a className="transition-colors hover:text-white" href="mailto:support@aicarry.online">support@aicarry.online</a>
        </nav>
      </div>
    </footer>
  )
}
