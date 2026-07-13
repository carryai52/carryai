import { auth } from "@/lib/auth"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { PhoneAuthForm } from "@/components/phone-auth-form"
import { AicarryLogo } from "@/components/aicarry-logo"
import Link from "next/link"

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (session?.user) redirect("/chat")
  const params = await searchParams
  const mode = params?.mode === "signup" ? "signup" : "login"

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#08090b] px-4 py-16">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_25%,rgba(255,255,255,.07),transparent_34%),linear-gradient(rgba(255,255,255,.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.025)_1px,transparent_1px)] bg-[size:auto,56px_56px,56px_56px]" />
      <Link href="/" className="absolute left-5 top-5 z-10"><AicarryLogo className="h-7" /></Link>
      <div className="relative z-10 flex w-full justify-center"><PhoneAuthForm mode={mode} /></div>
    </main>
  )
}
