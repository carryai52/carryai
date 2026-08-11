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

  it("adds durable token reservations for streaming analyses", () => {
    const migration = readFileSync(join(process.cwd(), "drizzle", "0003_brave_doctor_octopus.sql"), "utf8")
    expect(migration).toContain('CREATE TABLE "token_reservation"')
    expect(migration).toContain('"status" text DEFAULT \'pending\' NOT NULL')
    expect(migration).toContain('token_reservation_status_created_idx')
  })

  it("adds idempotent billing storage and auditable checkout modes", () => {
    const root = process.cwd()
    const billing = readFileSync(join(root, "drizzle", "0004_whop_billing.sql"), "utf8")
    const modes = readFileSync(join(root, "drizzle", "0005_whop_checkout_modes.sql"), "utf8")
    expect(billing).toContain('CREATE TABLE "billing_order"')
    expect(billing).toContain('CREATE TABLE "billing_webhook_event"')
    expect(billing).toContain('CREATE TABLE "token_ledger"')
    expect(billing).toContain('ADD COLUMN "planExpiresAt" timestamp')
    expect(billing).toContain('billing_order_user_request_uidx')
    expect(billing).toContain('token_ledger_billing_order_uidx')
    expect(billing).toContain('token_ledger_external_reference_uidx')
    expect(modes).toContain('ADD COLUMN "checkoutMode" text DEFAULT \'local\' NOT NULL')
  })

  it("stores legal consent on the authenticated user", () => {
    const migration = readFileSync(join(process.cwd(), "drizzle", "0006_user_profile_consent.sql"), "utf8")
    expect(migration).toContain('ADD COLUMN "termsAcceptedAt" timestamp')
    expect(migration).toContain('ADD COLUMN "termsAcceptedVersion" text')
    expect(migration).toContain('ADD COLUMN "profileCustomizedAt" timestamp')
  })

  it("supports recurring plan payments with one ledger grant per payment", () => {
    const migration = readFileSync(join(process.cwd(), "drizzle", "0007_whop_autorenew.sql"), "utf8")
    expect(migration).toContain('ADD COLUMN "autoRenew" boolean DEFAULT false NOT NULL')
    expect(migration).toContain('ADD COLUMN "lastPaymentAt" timestamp')
    expect(migration).toContain('DROP INDEX "token_ledger_billing_order_uidx"')
    expect(migration).toContain('CREATE INDEX "token_ledger_billing_order_idx"')
  })

  it("persists the checkout language so an unpaid URL keeps localized product copy", () => {
    const migration = readFileSync(join(process.cwd(), "drizzle", "0008_huge_gargoyle.sql"), "utf8")
    expect(migration).toContain('ADD COLUMN "locale" text DEFAULT \'en\' NOT NULL')
  })

  it("marks existing checkout URLs as legacy before making policy v2 the default", () => {
    const migration = readFileSync(join(process.cwd(), "drizzle", "0009_whop_checkout_policy.sql"), "utf8")
    expect(migration).toContain('ADD COLUMN "checkoutPolicyVersion" integer DEFAULT 1 NOT NULL')
    expect(migration).toContain('ALTER COLUMN "checkoutPolicyVersion" SET DEFAULT 2')
  })

  it("stores reproducible raw and calibrated sport forecast snapshots", () => {
    const migration = readFileSync(join(process.cwd(), "drizzle", "0015_spotty_titanium_man.sql"), "utf8")
    expect(migration).toContain('ADD COLUMN "rawProbabilities" jsonb')
    expect(migration).toContain('ADD COLUMN "calibratedProbabilities" jsonb')
    expect(migration).toContain('ADD COLUMN "calibrationVersion" text')
    expect(migration).toContain('ADD COLUMN "dataSnapshotAt" timestamp')
    expect(migration).toContain('ADD COLUMN "accuracy" double precision')
  })

  it("retires the obsolete generic production model in a separately deployable migration", () => {
    const migration = readFileSync(join(process.cwd(), "drizzle", "0016_model_version_promotion_gate.sql"), "utf8")
    expect(migration).toContain("SET \"status\" = 'legacy'")
    expect(migration).toContain("AiCarry Statistical Rating Model v2")
  })

  it("stores immutable frozen forecast snapshots across serverless instances", () => {
    const migration = readFileSync(join(process.cwd(), "drizzle", "0017_durable_forecast_snapshots.sql"), "utf8")
    expect(migration).toContain('CREATE TABLE "forecast_snapshots"')
    expect(migration).toContain('"snapshotKey" text PRIMARY KEY NOT NULL')
    expect(migration).toContain('"forecastPayload" jsonb NOT NULL')
    expect(migration).toContain('forecast_snapshots_expiry_idx')
  })

  it("persists and backfills the fixture provider used for result settlement", () => {
    const migration = readFileSync(join(process.cwd(), "drizzle", "0018_fixture_provider_identity.sql"), "utf8")
    expect(migration).toContain('ADD COLUMN "fixtureProvider" text')
    expect(migration).toContain("THEN 'TheSportsDB'")
    expect(migration).toContain("THEN 'API-Football'")
    const cleanup = readFileSync(join(process.cwd(), "drizzle", "0019_football_provider_backfill.sql"), "utf8")
    expect(cleanup).toContain('SET "providerFixtureId" = NULL')
  })
})
