import { describe, expect, it } from "vitest"
import { telegramProfileFromSender, telegramProfileName } from "./telegram-profile"

describe("Telegram profile mapping", () => {
  it("maps Telegram sender fields into the database profile", () => {
    const profile = telegramProfileFromSender({ username: "paracetamolhaze", first_name: "Paracetamol" })
    expect(profile.telegramUsername).toBe("paracetamolhaze")
    expect(telegramProfileName(profile)).toBe("Paracetamol")
  })
})
