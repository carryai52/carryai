ALTER TABLE "user" ADD COLUMN "termsAcceptedAt" timestamp;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "termsAcceptedVersion" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "profileCustomizedAt" timestamp;
