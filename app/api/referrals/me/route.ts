import { auth } from "@/lib/auth"
import { getReferralSummary } from "@/lib/referrals"

export const dynamic = "force-dynamic"

function trustedAppOrigin(requestUrl: string): string {
  if (process.env.BETTER_AUTH_URL) return new URL(process.env.BETTER_AUTH_URL).origin
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL
  if (process.env.VERCEL_URL) return "https://" + process.env.VERCEL_URL
  if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {
    return new URL(requestUrl).origin
  }
  return "https://aicarry.online"
}

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) {
    return Response.json({ error: "unauthorized" }, { status: 401 })
  }

  const summary = await getReferralSummary(session.user.id)
  const url = new URL("/r/" + encodeURIComponent(summary.code), trustedAppOrigin(request.url)).toString()

  return Response.json(
    {
      referral: {
        code: summary.code,
        url,
        registeredCount: summary.registeredCount,
        paidCount: summary.paidCount,
        tokensEarned: summary.tokensEarned,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  )
}
