import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import * as schema from "./schema"
import { strictDatabaseConnectionString } from "./connection-string"

const connectionString = strictDatabaseConnectionString(process.env.DATABASE_URL)

export const pool = new Pool({ connectionString })
/**
 * Session advisory locks must never consume the same pool that forecast work
 * uses for reads and persistence, otherwise waiters can starve the lock owner.
 * This small pool is deliberately reserved for cross-instance coordination.
 */
export const forecastLockPool = new Pool({ connectionString, max: 2 })
export const db = drizzle(pool, { schema })
