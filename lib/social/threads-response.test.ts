import { describe, expect, it } from "vitest"
import { longTokenSchema, shortTokenSchema, threadsSearchSchema } from "./threads-response"

describe("Threads response schemas", () => {
  it("accepts numeric Meta ids and normalizes them to strings", () => {
    const token = shortTokenSchema.parse({ access_token: "short-token", user_id: 123456789012345 })
    const search = threadsSearchSchema.parse({ data: [{ id: 987654321, username: 42, shortcode: 123 }] })

    expect(token.user_id).toBe("123456789012345")
    expect(search.data[0].id).toBe("987654321")
    expect(search.data[0].username).toBe("42")
    expect(search.data[0].shortcode).toBe("123")
  })

  it("accepts string expires_in values from token responses", () => {
    const token = longTokenSchema.parse({ access_token: "long-token", expires_in: "5184000" })

    expect(token.expires_in).toBe(5_184_000)
  })
})
