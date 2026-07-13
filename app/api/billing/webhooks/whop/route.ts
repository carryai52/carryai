import { InvalidSignedWebhookError, processVerifiedWebhook, RetryableWebhookError } from "@/lib/billing/fulfillment"
import { verifyWhopWebhook } from "@/lib/billing/webhook"
import { getWhopClient } from "@/lib/billing/whop"

export const runtime = "nodejs"

export async function POST(request: Request) {
  const rawBody = await request.text()
  const webhookSecret = process.env.WHOP_WEBHOOK_SECRET
  if (!webhookSecret) {
    console.error("[billing] WHOP_WEBHOOK_SECRET is not configured")
    return Response.json({ error: "webhook_not_configured" }, { status: 503 })
  }

  let event: unknown
  try {
    const whop = getWhopClient()
    const requestHeaders = Object.fromEntries(request.headers.entries())
    event = verifyWhopWebhook(rawBody, requestHeaders, whop.webhooks.unwrap.bind(whop.webhooks))
  } catch {
    return Response.json({ error: "invalid_signature" }, { status: 400 })
  }

  try {
    const result = await processVerifiedWebhook(event)
    return Response.json({ received: true, ...result })
  } catch (error) {
    if (error instanceof InvalidSignedWebhookError) {
      return Response.json({ error: error.message }, { status: 400 })
    }
    if (error instanceof RetryableWebhookError) {
      console.error("[billing] Retryable Whop webhook failure", error.message)
      return Response.json({ error: "webhook_retry" }, { status: 503 })
    }
    console.error("[billing] Whop webhook processing failed", error)
    return Response.json({ error: "webhook_processing_failed" }, { status: 500 })
  }
}
