export interface TelegramProfile {
  telegramUsername: string | null
  telegramFirstName: string | null
  telegramLastName: string | null
}

export function telegramProfileFromSender(sender: {
  username?: string
  first_name?: string
  last_name?: string
}): TelegramProfile {
  return {
    telegramUsername: sender.username ?? null,
    telegramFirstName: sender.first_name ?? null,
    telegramLastName: sender.last_name ?? null,
  }
}

export function telegramProfileName(profile: TelegramProfile): string | null {
  return [profile.telegramFirstName, profile.telegramLastName].filter(Boolean).join(" ") || null
}
