import { auth } from "@/lib/auth"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { PhoneAuthForm } from "@/components/phone-auth-form"

export default async function SignInPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (session?.user) redirect("/")

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <PhoneAuthForm />
    </main>
  )
}
