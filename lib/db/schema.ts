import { boolean, date, index, integer, pgTable, serial, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core"

// --- Better Auth required tables -------------------------------------------
// Column names are camelCase to match Better Auth's defaults. Do not rename.

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("emailVerified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  // phone-number plugin
  phoneNumber: text("phoneNumber").unique(),
  phoneNumberVerified: boolean("phoneNumberVerified").notNull().default(false),
  // aicarry fields
  plan: text("plan").notNull().default("free"),
  tokens: integer("tokens").notNull().default(5),
  isAdmin: boolean("isAdmin").notNull().default(false),
  telegramChatId: text("telegramChatId"),
  telegramUsername: text("telegramUsername"),
  telegramFirstName: text("telegramFirstName"),
  telegramLastName: text("telegramLastName"),
  lastSeenAt: timestamp("lastSeenAt"),
})

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
})

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt"),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow(),
})

// --- aicarry app tables ------------------------------------------------------

/** Pending OTP codes waiting to be delivered via the Telegram bot. */
export const phoneVerification = pgTable("phone_verification", {
  id: serial("id").primaryKey(),
  phone: text("phone").notNull(),
  code: text("code").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  verified: boolean("verified").notNull().default(false),
  attempts: integer("attempts").notNull().default(0),
  telegramChatId: text("telegramChatId"),
  telegramUsername: text("telegramUsername"),
  telegramFirstName: text("telegramFirstName"),
  telegramLastName: text("telegramLastName"),
  loginToken: text("loginToken").unique(),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
})

export const chat = pgTable(
  "chat",
  {
    id: serial("id").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("Новый чат"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => [index("chat_user_id_idx").on(t.userId), index("chat_updated_at_idx").on(t.updatedAt)],
)

export const chatMessage = pgTable(
  "chat_message",
  {
    id: serial("id").primaryKey(),
    chatId: integer("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientMessageId: text("clientMessageId"),
    role: text("role").notNull(), // 'user' | 'assistant'
    content: text("content").notNull(),
    mode: text("mode"),
    tokensCharged: integer("tokensCharged").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => [
    index("chat_message_chat_id_idx").on(t.chatId),
    index("chat_message_user_id_idx").on(t.userId),
    uniqueIndex("chat_message_user_client_id_uidx").on(t.userId, t.clientMessageId),
  ],
)

export const tokenReservation = pgTable(
  "token_reservation",
  {
    id: text("id").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    cost: integer("cost").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => [
    index("token_reservation_user_id_idx").on(t.userId),
    index("token_reservation_status_created_idx").on(t.status, t.createdAt),
  ],
)

export const apiUsage = pgTable(
  "api_usage",
  {
    id: serial("id").primaryKey(),
    provider: text("provider").notNull(),
    keyLabel: text("keyLabel").notNull(),
    date: date("date").notNull().defaultNow(),
    requests: integer("requests").notNull().default(0),
    errors: integer("errors").notNull().default(0),
    rateLimited: boolean("rateLimited").notNull().default(false),
  },
  (t) => [unique().on(t.provider, t.keyLabel, t.date)],
)
