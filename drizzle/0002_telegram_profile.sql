ALTER TABLE "phone_verification" ADD COLUMN "telegramUsername" text;--> statement-breakpoint
ALTER TABLE "phone_verification" ADD COLUMN "telegramFirstName" text;--> statement-breakpoint
ALTER TABLE "phone_verification" ADD COLUMN "telegramLastName" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "telegramUsername" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "telegramFirstName" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "telegramLastName" text;