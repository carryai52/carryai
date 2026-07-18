ALTER TABLE "billing_order" ADD COLUMN "checkoutPolicyVersion" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_order" ALTER COLUMN "checkoutPolicyVersion" SET DEFAULT 2;
