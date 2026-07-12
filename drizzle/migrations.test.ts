import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("database migrations", () => {
  it("contains a complete clean-database baseline and Drizzle snapshot", () => {
    const root = process.cwd()
    const migration = readFileSync(join(root, "drizzle", "0000_carryai_baseline.sql"), "utf8")
    const snapshot = readFileSync(join(root, "drizzle", "meta", "0000_snapshot.json"), "utf8")

    for (const table of [
      "user",
      "session",
      "account",
      "verification",
      "phone_verification",
      "chat",
      "chat_message",
      "api_usage",
    ]) {
      expect(migration).toContain(`CREATE TABLE "${table}"`)
    }
    expect(JSON.parse(snapshot)).toHaveProperty("tables")
  })
})
