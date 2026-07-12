ALTER TABLE "phone_verification" ADD COLUMN IF NOT EXISTS "loginToken" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "phone_verification_loginToken_unique"
  ON "phone_verification" USING btree ("loginToken")
  WHERE "loginToken" IS NOT NULL;
