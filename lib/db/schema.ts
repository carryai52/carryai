import { sql } from "drizzle-orm"
import { boolean, check, date, doublePrecision, index, integer, jsonb, pgTable, serial, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core"

// --- Better Auth required tables -------------------------------------------
// Column names are camelCase to match Better Auth's defaults. Do not rename.

export const user = pgTable(
  "user",
  {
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
    planExpiresAt: timestamp("planExpiresAt"),
    tokens: integer("tokens").notNull().default(5),
    isAdmin: boolean("isAdmin").notNull().default(false),
    telegramChatId: text("telegramChatId"),
    telegramUsername: text("telegramUsername"),
    telegramFirstName: text("telegramFirstName"),
    telegramLastName: text("telegramLastName"),
    lastSeenAt: timestamp("lastSeenAt"),
    termsAcceptedAt: timestamp("termsAcceptedAt"),
    termsAcceptedVersion: text("termsAcceptedVersion"),
    profileCustomizedAt: timestamp("profileCustomizedAt"),
    referralCode: text("referralCode"),
    referralSignupProcessedAt: timestamp("referralSignupProcessedAt"),
  },
  (t) => [
    index("user_plan_expires_idx").on(t.planExpiresAt),
    uniqueIndex("user_referral_code_uidx").on(t.referralCode),
  ],
)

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
  referrerUserId: text("referrerUserId").references(() => user.id, { onDelete: "set null" }),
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

export const billingOrder = pgTable(
  "billing_order",
  {
    id: text("id").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    requestId: text("requestId").notNull(),
    productId: text("productId").notNull(),
    checkoutMode: text("checkoutMode").notNull().default("local"),
    locale: text("locale").notNull().default("en"),
    checkoutPolicyVersion: integer("checkoutPolicyVersion").notNull().default(2),
    autoRenew: boolean("autoRenew").notNull().default(false),
    currency: text("currency").notNull(),
    amount: integer("amount").notNull(),
    status: text("status").notNull().default("creating"),
    whopCheckoutConfigurationId: text("whopCheckoutConfigurationId"),
    whopPlanId: text("whopPlanId"),
    whopPaymentId: text("whopPaymentId"),
    purchaseUrl: text("purchaseUrl"),
    lastError: text("lastError"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    paidAt: timestamp("paidAt"),
    lastPaymentAt: timestamp("lastPaymentAt"),
  },
  (t) => [
    uniqueIndex("billing_order_user_request_uidx").on(t.userId, t.requestId),
    uniqueIndex("billing_order_whop_checkout_uidx").on(t.whopCheckoutConfigurationId),
    uniqueIndex("billing_order_whop_payment_uidx").on(t.whopPaymentId),
    index("billing_order_user_created_idx").on(t.userId, t.createdAt),
    index("billing_order_status_updated_idx").on(t.status, t.updatedAt),
    index("billing_order_whop_plan_idx").on(t.whopPlanId),
  ],
)

export const billingWebhookEvent = pgTable(
  "billing_webhook_event",
  {
    id: text("id").primaryKey(),
    eventType: text("eventType").notNull(),
    whopPaymentId: text("whopPaymentId"),
    billingOrderId: text("billingOrderId").references(() => billingOrder.id, { onDelete: "set null" }),
    status: text("status").notNull().default("processing"),
    payload: jsonb("payload").notNull(),
    error: text("error"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    processedAt: timestamp("processedAt"),
  },
  (t) => [
    index("billing_webhook_event_type_created_idx").on(t.eventType, t.createdAt),
    index("billing_webhook_event_status_created_idx").on(t.status, t.createdAt),
    index("billing_webhook_event_order_idx").on(t.billingOrderId),
    index("billing_webhook_event_payment_idx").on(t.whopPaymentId),
  ],
)

export const referral = pgTable(
  "referral",
  {
    id: text("id").primaryKey(),
    inviterUserId: text("inviterUserId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    inviteeUserId: text("inviteeUserId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sourceVerificationId: integer("sourceVerificationId").references(() => phoneVerification.id, { onDelete: "set null" }),
    firstPlanBillingOrderId: text("firstPlanBillingOrderId").references(() => billingOrder.id, { onDelete: "restrict" }),
    planRewardTokens: integer("planRewardTokens").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    planRewardedAt: timestamp("planRewardedAt"),
  },
  (t) => [
    uniqueIndex("referral_invitee_uidx").on(t.inviteeUserId),
    uniqueIndex("referral_source_verification_uidx").on(t.sourceVerificationId),
    uniqueIndex("referral_first_plan_order_uidx").on(t.firstPlanBillingOrderId),
    index("referral_inviter_created_idx").on(t.inviterUserId, t.createdAt),
    check("referral_not_self_chk", sql`${t.inviterUserId} <> ${t.inviteeUserId}`),
  ],
)

export const socialAccount = pgTable(
  "social_account",
  {
    id: text("id").primaryKey(),
    platform: text("platform").notNull(),
    providerUserId: text("providerUserId").notNull(),
    username: text("username"),
    accessTokenCiphertext: text("accessTokenCiphertext").notNull(),
    scope: text("scope"),
    status: text("status").notNull().default("active"),
    connectedByUserId: text("connectedByUserId").references(() => user.id, { onDelete: "set null" }),
    accessTokenExpiresAt: timestamp("accessTokenExpiresAt").notNull(),
    refreshedAt: timestamp("refreshedAt"),
    lastPublishedPostId: text("lastPublishedPostId"),
    lastError: text("lastError"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("social_account_platform_uidx").on(t.platform),
    index("social_account_status_idx").on(t.status, t.updatedAt),
  ],
)

/** Shared, short-lived evidence dossier for one resolved sports fixture. */
export const matchResearchCache = pgTable(
  "match_research_cache",
  {
    cacheKey: text("cacheKey").primaryKey(),
    summary: text("summary").notNull(),
    sources: jsonb("sources").notNull(),
    model: text("model").notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => [index("match_research_cache_expires_idx").on(t.expiresAt)],
)

// --- Carry statistical model -------------------------------------------------
// These tables keep only information available before kick-off. They make the
// forecast reproducible, support historical backtests and prevent training on
// statistics that became known after a match had started.

export const historicalMatches = pgTable(
  "historical_matches",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    providerFixtureId: text("providerFixtureId").notNull(),
    sport: text("sport").notNull().default("football"),
    leagueId: text("leagueId"),
    season: integer("season"),
    kickoffAt: timestamp("kickoffAt").notNull(),
    homeTeamId: text("homeTeamId").notNull(),
    homeTeamName: text("homeTeamName").notNull(),
    awayTeamId: text("awayTeamId").notNull(),
    awayTeamName: text("awayTeamName").notNull(),
    homeScore: integer("homeScore").notNull(),
    awayScore: integer("awayScore").notNull(),
    status: text("status").notNull(),
    sourcePayload: jsonb("sourcePayload").notNull(),
    knownAt: timestamp("knownAt").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("historical_matches_provider_fixture_uidx").on(t.provider, t.providerFixtureId),
    index("historical_matches_home_kickoff_idx").on(t.homeTeamId, t.kickoffAt),
    index("historical_matches_away_kickoff_idx").on(t.awayTeamId, t.kickoffAt),
    index("historical_matches_league_kickoff_idx").on(t.leagueId, t.kickoffAt),
  ],
)

/**
 * Durable cursor for the configured league-season importer.  A completed
 * season remains completed even when it legitimately contains fewer matches
 * than a broad league, while an incomplete import resumes at its next page.
 */
export const modelHistoryImports = pgTable(
  "model_history_imports",
  {
    id: text("id").primaryKey(),
    sport: text("sport").notNull().default("football"),
    leagueId: text("leagueId").notNull(),
    season: integer("season").notNull(),
    nextPage: integer("nextPage").notNull().default(1),
    totalPages: integer("totalPages"),
    importedMatches: integer("importedMatches").notNull().default(0),
    completedAt: timestamp("completedAt"),
    lastAttemptAt: timestamp("lastAttemptAt").notNull().defaultNow(),
    lastError: text("lastError"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("model_history_imports_scope_uidx").on(t.sport, t.leagueId, t.season),
    index("model_history_imports_pending_idx").on(t.sport, t.completedAt, t.updatedAt),
  ],
)

export const teamRatings = pgTable(
  "team_ratings",
  {
    id: serial("id").primaryKey(),
    teamId: text("teamId").notNull(),
    sport: text("sport").notNull().default("football"),
    leagueId: text("leagueId"),
    season: integer("season"),
    modelVersion: text("modelVersion").notNull(),
    elo: doublePrecision("elo").notNull(),
    attackRating: doublePrecision("attackRating"),
    defenceRating: doublePrecision("defenceRating"),
    homeElo: doublePrecision("homeElo"),
    awayElo: doublePrecision("awayElo"),
    matchesPlayed: integer("matchesPlayed").notNull().default(0),
    sourceWindowStart: timestamp("sourceWindowStart"),
    sourceWindowEnd: timestamp("sourceWindowEnd"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("team_ratings_model_team_scope_uidx").on(t.modelVersion, t.teamId, t.sport, t.leagueId, t.season),
    index("team_ratings_team_updated_idx").on(t.teamId, t.updatedAt),
  ],
)

export const playerRatings = pgTable(
  "player_ratings",
  {
    id: serial("id").primaryKey(),
    playerId: text("playerId").notNull(),
    teamId: text("teamId").notNull(),
    sport: text("sport").notNull().default("football"),
    leagueId: text("leagueId"),
    season: integer("season"),
    modelVersion: text("modelVersion").notNull(),
    impactRating: doublePrecision("impactRating").notNull(),
    minutesShare: doublePrecision("minutesShare"),
    attackingContribution: doublePrecision("attackingContribution"),
    defensiveContribution: doublePrecision("defensiveContribution"),
    replacementRating: doublePrecision("replacementRating"),
    sourcePayload: jsonb("sourcePayload").notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("player_ratings_model_player_scope_uidx").on(t.modelVersion, t.playerId, t.teamId, t.leagueId, t.season),
    index("player_ratings_team_updated_idx").on(t.teamId, t.updatedAt),
  ],
)

export const preMatchFeatures = pgTable(
  "pre_match_features",
  {
    id: text("id").primaryKey(),
    eventId: text("eventId").notNull(),
    providerFixtureId: text("providerFixtureId"),
    fixtureProvider: text("fixtureProvider"),
    sport: text("sport").notNull(),
    leagueId: text("leagueId"),
    modelVersion: text("modelVersion").notNull(),
    kickoffAt: timestamp("kickoffAt").notNull(),
    features: jsonb("features").notNull(),
    sourceSnapshot: jsonb("sourceSnapshot").notNull(),
    calculatedAt: timestamp("calculatedAt").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("pre_match_features_event_model_uidx").on(t.eventId, t.modelVersion),
    index("pre_match_features_kickoff_idx").on(t.kickoffAt),
    index("pre_match_features_league_idx").on(t.leagueId, t.calculatedAt),
  ],
)

export const modelForecasts = pgTable(
  "model_forecasts",
  {
    id: text("id").primaryKey(),
    eventId: text("eventId").notNull(),
    preMatchFeatureId: text("preMatchFeatureId").references(() => preMatchFeatures.id, { onDelete: "set null" }),
    sport: text("sport").notNull(),
    leagueId: text("leagueId"),
    modelVersion: text("modelVersion").notNull(),
    homeTeam: text("homeTeam").notNull(),
    awayTeam: text("awayTeam").notNull(),
    kickoffAt: timestamp("kickoffAt").notNull(),
    probabilities: jsonb("probabilities").notNull(),
    rawProbabilities: jsonb("rawProbabilities"),
    calibratedProbabilities: jsonb("calibratedProbabilities"),
    calibrationVersion: text("calibrationVersion"),
    dataSnapshotAt: timestamp("dataSnapshotAt"),
    contextCoverage: doublePrecision("contextCoverage"),
    featureCoverage: doublePrecision("featureCoverage"),
    evidenceIds: jsonb("evidenceIds"),
    expectedGoals: jsonb("expectedGoals"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    settledAt: timestamp("settledAt"),
  },
  (t) => [
    uniqueIndex("model_forecasts_event_model_uidx").on(t.eventId, t.modelVersion),
    index("model_forecasts_pending_settlement_idx").on(t.kickoffAt, t.settledAt),
    index("model_forecasts_league_created_idx").on(t.leagueId, t.createdAt),
  ],
)

/**
 * Cross-instance immutable forecast cache. Vercel isolates do not share the
 * in-memory Map used for the fast path, so a snapshot key must resolve to one
 * persisted probability vector until its data window expires.
 */
export const forecastSnapshots = pgTable(
  "forecast_snapshots",
  {
    snapshotKey: text("snapshotKey").primaryKey(),
    eventId: text("eventId").notNull(),
    sportProfile: text("sportProfile").notNull(),
    modelVersion: text("modelVersion").notNull(),
    forecastPayload: jsonb("forecastPayload").notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => [
    index("forecast_snapshots_event_model_idx").on(t.eventId, t.modelVersion),
    index("forecast_snapshots_expiry_idx").on(t.expiresAt),
  ],
)

export const matchResults = pgTable(
  "match_results",
  {
    eventId: text("eventId").primaryKey(),
    providerFixtureId: text("providerFixtureId"),
    sport: text("sport").notNull(),
    homeScore: integer("homeScore").notNull(),
    awayScore: integer("awayScore").notNull(),
    outcome: text("outcome").notNull(),
    completedAt: timestamp("completedAt").notNull(),
    sourcePayload: jsonb("sourcePayload").notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => [index("match_results_provider_fixture_idx").on(t.providerFixtureId)],
)

export const modelMetrics = pgTable(
  "model_metrics",
  {
    id: serial("id").primaryKey(),
    modelVersion: text("modelVersion").notNull(),
    sport: text("sport").notNull(),
    leagueId: text("leagueId"),
    sampleSize: integer("sampleSize").notNull(),
    logLoss: doublePrecision("logLoss"),
    brierScore: doublePrecision("brierScore"),
    calibrationError: doublePrecision("calibrationError"),
    accuracy: doublePrecision("accuracy"),
    calibrationVersion: text("calibrationVersion"),
    temperature: doublePrecision("temperature"),
    calibration: jsonb("calibration").notNull(),
    calculatedAt: timestamp("calculatedAt").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("model_metrics_version_scope_uidx").on(t.modelVersion, t.sport, t.leagueId),
    index("model_metrics_calculated_idx").on(t.calculatedAt),
  ],
)

export const modelVersions = pgTable(
  "model_versions",
  {
    id: text("id").primaryKey(),
    sport: text("sport").notNull(),
    status: text("status").notNull().default("candidate"),
    parameters: jsonb("parameters").notNull(),
    trainedFrom: timestamp("trainedFrom"),
    trainedTo: timestamp("trainedTo"),
    trainingSampleSize: integer("trainingSampleSize").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    activatedAt: timestamp("activatedAt"),
  },
  (t) => [index("model_versions_sport_status_idx").on(t.sport, t.status)],
)

export const tokenLedger = pgTable(
  "token_ledger",
  {
    id: text("id").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    billingOrderId: text("billingOrderId").references(() => billingOrder.id, { onDelete: "restrict" }),
    delta: integer("delta").notNull(),
    balanceAfter: integer("balanceAfter").notNull(),
    reason: text("reason").notNull(),
    externalReference: text("externalReference").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => [
    index("token_ledger_billing_order_idx").on(t.billingOrderId),
    uniqueIndex("token_ledger_external_reference_uidx").on(t.externalReference),
    index("token_ledger_user_created_idx").on(t.userId, t.createdAt),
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
