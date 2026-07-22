import type { Metadata } from "next"
import type { ReactNode } from "react"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { user } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { AdminNav } from "@/components/admin/admin-nav"
import { NO_INDEX_ROBOTS } from "@/lib/seo"

export const metadata: Metadata = {
  title: "Администрирование",
  robots: {
    ...NO_INDEX_ROBOTS,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
}

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect("/sign-in")

  const [me] = await db.select({ isAdmin: user.isAdmin }).from(user).where(eq(user.id, session.user.id))
  if (!me?.isAdmin) redirect("/")

  return (
    <div className="min-h-screen bg-background">
      <AdminNav />
      <main className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</main>
    </div>
  )
}
