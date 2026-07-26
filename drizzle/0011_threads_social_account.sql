CREATE TABLE "social_account" (
	"id" text PRIMARY KEY NOT NULL,
	"platform" text NOT NULL,
	"providerUserId" text NOT NULL,
	"username" text,
	"accessTokenCiphertext" text NOT NULL,
	"scope" text,
	"status" text DEFAULT 'active' NOT NULL,
	"connectedByUserId" text,
	"accessTokenExpiresAt" timestamp NOT NULL,
	"refreshedAt" timestamp,
	"lastPublishedPostId" text,
	"lastError" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_account" ADD CONSTRAINT "social_account_connectedByUserId_user_id_fk" FOREIGN KEY ("connectedByUserId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_account_platform_uidx" ON "social_account" USING btree ("platform");--> statement-breakpoint
CREATE INDEX "social_account_status_idx" ON "social_account" USING btree ("status","updatedAt");