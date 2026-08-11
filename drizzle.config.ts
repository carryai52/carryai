import { config } from "dotenv"
import { defineConfig } from "drizzle-kit"
import { strictDatabaseConnectionString } from "./lib/db/connection-string"

config({ path: ".env.local" })

const url = strictDatabaseConnectionString(process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL)

if (!url) {
  throw new Error("DATABASE_URL_UNPOOLED or DATABASE_URL is required")
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url },
  strict: true,
  verbose: true,
})
