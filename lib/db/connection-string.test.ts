import { describe, expect, it } from "vitest"
import { strictDatabaseConnectionString } from "./connection-string"

describe("strict database TLS connection string", () => {
  it("makes the current strict certificate and hostname verification explicit", () => {
    expect(strictDatabaseConnectionString("postgresql://user:pass@db.example/app?sslmode=require"))
      .toContain("sslmode=verify-full")
  })

  it("does not let libpq compatibility weaken certificate verification", () => {
    const value = "postgresql://user:pass@db.example/app?uselibpqcompat=true&sslmode=require"
    const normalized = strictDatabaseConnectionString(value)
    expect(normalized).toContain("sslmode=verify-full")
    expect(normalized).not.toContain("uselibpqcompat")
  })
})
