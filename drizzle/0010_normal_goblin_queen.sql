CREATE TABLE "referral" (
	"id" text PRIMARY KEY NOT NULL,
	"inviterUserId" text NOT NULL,
	"inviteeUserId" text NOT NULL,
	"sourceVerificationId" integer,
	"firstPlanBillingOrderId" text,
	"planRewardTokens" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"planRewardedAt" timestamp,
	CONSTRAINT "referral_not_self_chk" CHECK ("referral"."inviterUserId" <> "referral"."inviteeUserId")
);
--> statement-breakpoint
ALTER TABLE "token_ledger" ALTER COLUMN "billingOrderId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "phone_verification" ADD COLUMN "referrerUserId" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "referralCode" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "referralSignupProcessedAt" timestamp;--> statement-breakpoint
UPDATE "user" SET "referralSignupProcessedAt" = "createdAt";--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_inviterUserId_user_id_fk" FOREIGN KEY ("inviterUserId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_inviteeUserId_user_id_fk" FOREIGN KEY ("inviteeUserId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_sourceVerificationId_phone_verification_id_fk" FOREIGN KEY ("sourceVerificationId") REFERENCES "public"."phone_verification"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_firstPlanBillingOrderId_billing_order_id_fk" FOREIGN KEY ("firstPlanBillingOrderId") REFERENCES "public"."billing_order"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "referral_invitee_uidx" ON "referral" USING btree ("inviteeUserId");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_source_verification_uidx" ON "referral" USING btree ("sourceVerificationId");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_first_plan_order_uidx" ON "referral" USING btree ("firstPlanBillingOrderId");--> statement-breakpoint
CREATE INDEX "referral_inviter_created_idx" ON "referral" USING btree ("inviterUserId","createdAt");--> statement-breakpoint
ALTER TABLE "phone_verification" ADD CONSTRAINT "phone_verification_referrerUserId_user_id_fk" FOREIGN KEY ("referrerUserId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_referral_code_uidx" ON "user" USING btree ("referralCode");