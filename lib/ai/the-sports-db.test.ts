import { afterEach, describe, expect, it, vi } from "vitest"
import { getTheSportsDbTeamSnapshot, theSportsDbV1Url } from "./the-sports-db"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("TheSportsDB credential boundary", () => {
  it("fails closed without an explicit production credential", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("THESPORTSDB_API_KEY", "")
    expect(() => theSportsDbV1Url("/searchteams.php?t=Carry"))
      .toThrow("thesportsdb_production_credential_required")
  })

  it("uses the configured production credential", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("THESPORTSDB_API_KEY", "paid-key")
    expect(theSportsDbV1Url("/searchteams.php?t=Carry"))
      .toContain("/api/v1/json/paid-key/searchteams.php")
  })

  it("rejects the public development key in production even when explicitly configured", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("THESPORTSDB_API_KEY", "123")
    expect(() => theSportsDbV1Url("/searchteams.php?t=Carry"))
      .toThrow("thesportsdb_production_credential_required")
  })

  it("rejects an unrelated first search result instead of borrowing its history", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ teams: [{ idTeam: "wrong", strTeam: "Carry United Women", strSport: "Soccer" }] }),
    }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(getTheSportsDbTeamSnapshot("Carry United Identity Test")).resolves.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
