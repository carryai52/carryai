import { handleTelegramUpdate } from "@/lib/telegram"
import { isTelegramWebhookAuthorized } from "@/lib/telegram-login"

export async function POST(req: Request) {
  // Verify the request comes from Telegram via the secret token header
  const secret = req.headers.get("x-telegram-bot-api-secret-token")
  if (!isTelegramWebhookAuthorized(process.env.TELEGRAM_WEBHOOK_SECRET, secret)) {
    return new Response("Unauthorized", { status: 401 })
  }

  try {
    const update = await req.json()
    await handleTelegramUpdate(update)
  } catch (e) {
    console.error("[telegram-webhook]", e)
  }
  // Always 200 so Telegram doesn't retry endlessly
  return new Response("ok")
}
