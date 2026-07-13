import { db } from "@/lib/db"
import { phoneVerification, user as userTable } from "@/lib/db/schema"
import { and, desc, eq, gt } from "drizzle-orm"
import { randomBytes } from "node:crypto"
import { parseTelegramLoginToken } from "@/lib/telegram-login"
import { telegramProfileFromSender, telegramProfileName } from "@/lib/telegram-profile"

const TG_API = `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`

/** Normalize a phone number to digits-only with leading + kept out. */
export function normalizePhone(phone: string): string {
  return phone.replace(/[^0-9]/g, "")
}

async function tgSendMessage(chatId: string | number, text: string, replyMarkup?: unknown) {
  const res = await fetch(`${TG_API}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
  })
  return res.json()
}

/**
 * Called by Better Auth's sendOTP. Stores the code; if we already know the
 * user's Telegram chat (repeat login), delivers the code immediately.
 * Otherwise the code is delivered when the user shares their contact with the bot.
 */
export async function sendOtpViaTelegram(phone: string, code: string) {
  const normalized = normalizePhone(phone)
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000)
  const loginToken = randomBytes(18).toString("base64url")

  // Known chat id from a previous verification or existing user?
  const [existingVerif] = await db
    .select({ telegramChatId: phoneVerification.telegramChatId })
    .from(phoneVerification)
    .where(
      and(
        eq(phoneVerification.phone, normalized),
        eq(phoneVerification.verified, true),
        gt(phoneVerification.createdAt, new Date(Date.now() - 30 * 24 * 3600 * 1000)),
      ),
    )
    .orderBy(desc(phoneVerification.id))
    .limit(1)

  let chatId = existingVerif?.telegramChatId ?? null
  if (!chatId) {
    const [existingUser] = await db
      .select({ telegramChatId: userTable.telegramChatId })
      .from(userTable)
      .where(eq(userTable.phoneNumber, phone))
      .limit(1)
    chatId = existingUser?.telegramChatId ?? null
  }

  await db.insert(phoneVerification).values({
    phone: normalized,
    code,
    expiresAt,
    telegramChatId: chatId,
    loginToken,
  })

  if (chatId) {
    await tgSendMessage(
      chatId,
      `Ваш код подтверждения aicarry: <b>${code}</b>\n\nКод действителен 5 минут. Никому его не сообщайте.`,
    )
  }
}

/**
 * Telegram webhook update handler.
 * - /start: ask the user to share their contact (button).
 * - contact shared: match the verified phone against pending codes and deliver.
 */
export async function handleTelegramUpdate(update: Record<string, unknown>) {
  const message = update.message as
    | {
        chat?: { id?: number }
        from?: { id?: number; username?: string; first_name?: string; last_name?: string }
        text?: string
        contact?: { phone_number?: string; user_id?: number }
      }
    | undefined
  if (!message?.chat?.id) return

  const chatId = message.chat.id
  const loginToken = parseTelegramLoginToken(message.text)

  if (loginToken) {
    // The deep link only proves that the browser had a current login request.
    // Never trust its Telegram chat id until this sender shares their own contact.
    const linked = await db
      .select({ id: phoneVerification.id })
      .from(phoneVerification)
      .where(
        and(
          eq(phoneVerification.loginToken, loginToken),
          eq(phoneVerification.verified, false),
          gt(phoneVerification.expiresAt, new Date()),
        ),
      )
      .limit(1)

    if (linked.length === 0) {
      await tgSendMessage(chatId, "Ссылка на вход устарела. Запросите новый код на сайте aicarry.")
      return
    }
  }

  if (message.contact?.phone_number) {
    // Only trust the contact if it belongs to the sender
    if (message.contact.user_id !== message.from?.id) {
      await tgSendMessage(chatId, "Пожалуйста, отправьте свой собственный контакт.")
      return
    }
    const normalized = normalizePhone(message.contact.phone_number)
    const telegramProfile = telegramProfileFromSender(message.from ?? {})
    const profileName = telegramProfileName(telegramProfile)

    // Find the latest pending code for this phone
    const [pending] = await db
      .select()
      .from(phoneVerification)
      .where(
        and(
          eq(phoneVerification.phone, normalized),
          eq(phoneVerification.verified, false),
          gt(phoneVerification.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(phoneVerification.id))
      .limit(1)

    // Remember the chat id for this phone for future logins
    await db
      .update(phoneVerification)
      .set({ telegramChatId: String(chatId), ...telegramProfile })
      .where(eq(phoneVerification.phone, normalized))

    // Also persist on the user if they already exist
    await db
      .update(userTable)
      .set({
        telegramChatId: String(chatId),
        ...telegramProfile,
        ...(profileName ? { name: profileName } : {}),
      })
      .where(eq(userTable.phoneNumber, `+${normalized}`))

    if (pending) {
      await tgSendMessage(
        chatId,
        `Ваш код подтверждения aicarry: <b>${pending.code}</b>\n\nВведите его на сайте. Код действителен 5 минут.`,
        { remove_keyboard: true },
      )
    } else {
      await tgSendMessage(
        chatId,
        "Активных запросов на вход нет. Запросите код на сайте aicarry, затем вернитесь сюда.",
        { remove_keyboard: true },
      )
    }
    return
  }

  // /start or any text: prompt for contact
  await tgSendMessage(
    chatId,
    "Добро пожаловать в aicarry!\n\nЧтобы получить код входа, подтвердите свой номер телефона кнопкой ниже.",
    {
      keyboard: [[{ text: "Подтвердить номер телефона", request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  )
}
