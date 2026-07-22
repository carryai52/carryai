import type { Metadata } from "next"
import { auth } from "@/lib/auth"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { PhoneAuthForm } from "@/components/phone-auth-form"
import { AicarryLogo } from "@/components/aicarry-logo"
import { NO_INDEX_ROBOTS } from "@/lib/seo"
import Link from "next/link"

export const metadata: Metadata = {
  title: "Вход и регистрация",
  robots: NO_INDEX_ROBOTS,
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (session?.user) redirect("/")
  const params = await searchParams
  const mode = params?.mode === "signup" ? "signup" : "login"

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10 text-foreground">
      <div className="grid-background pointer-events-none absolute inset-0 opacity-55" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-2/3 bg-gradient-to-b from-muted/40 to-transparent" />
      <div className="relative z-10 flex w-full flex-col items-center gap-6">
        <Link href="/" aria-label="AiCarry"><AicarryLogo className="h-9" /></Link>
        <PhoneAuthForm mode={mode} />
      </div>
    </main>
  )
}
