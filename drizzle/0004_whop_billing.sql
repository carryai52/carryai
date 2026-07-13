CREATE TABLE "billing_order" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"requestId" text NOT NULL,
	"productId" text NOT NULL,
	"currency" text NOT NULL,
	"amount" integer NOT NULL,
	"status" text DEFAULT 'creating' NOT NULL,
	"whopCheckoutConfigurationId" text,
	"whopPlanId" text,
	"whopPaymentId" text,
	"purchaseUrl" text,
	"lastError" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	"paidAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "billing_webhook_event" (
	"id" text PRIMARY KEY NOT NULL,
	"eventType" text NOT NULL,
	"whopPaymentId" text,
	"billingOrderId" text,
	"status" text DEFAULT 'processing' NOT NULL,
	"payload" jsonb NOT NULL,
	"error" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"processedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "token_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"billingOrderId" text NOT NULL,
	"delta" integer NOT NULL,
	"balanceAfter" integer NOT NULL,
	"reason" text NOT NULL,
	"externalReference" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "planExpiresAt" timestamp;--> statement-breakpoint
ALTER TABLE "billing_order" ADD CONSTRAINT "billing_order_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_webhook_event" ADD CONSTRAINT "billing_webhook_event_billingOrderId_billing_order_id_fk" FOREIGN KEY ("billingOrderId") REFERENCES "public"."billing_order"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "token_ledger" ADD CONSTRAINT "token_ledger_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "token_ledger" ADD CONSTRAINT "token_ledger_billingOrderId_billing_order_id_fk" FOREIGN KEY ("billingOrderId") REFERENCES "public"."billing_order"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_order_user_request_uidx" ON "billing_order" USING btree ("userId","requestId");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_order_whop_checkout_uidx" ON "billing_order" USING btree ("whopCheckoutConfigurationId");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_order_whop_payment_uidx" ON "billing_order" USING btree ("whopPaymentId");--> statement-breakpoint
CREATE INDEX "billing_order_user_created_idx" ON "billing_order" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "billing_order_status_updated_idx" ON "billing_order" USING btree ("status","updatedAt");--> statement-breakpoint
CREATE INDEX "billing_order_whop_plan_idx" ON "billing_order" USING btree ("whopPlanId");--> statement-breakpoint
CREATE INDEX "billing_webhook_event_type_created_idx" ON "billing_webhook_event" USING btree ("eventType","createdAt");--> statement-breakpoint
CREATE INDEX "billing_webhook_event_status_created_idx" ON "billing_webhook_event" USING btree ("status","createdAt");--> statement-breakpoint
CREATE INDEX "billing_webhook_event_order_idx" ON "billing_webhook_event" USING btree ("billingOrderId");--> statement-breakpoint
CREATE INDEX "billing_webhook_event_payment_idx" ON "billing_webhook_event" USING btree ("whopPaymentId");--> statement-breakpoint
CREATE UNIQUE INDEX "token_ledger_billing_order_uidx" ON "token_ledger" USING btree ("billingOrderId");--> statement-breakpoint
CREATE UNIQUE INDEX "token_ledger_external_reference_uidx" ON "token_ledger" USING btree ("externalReference");--> statement-breakpoint
CREATE INDEX "token_ledger_user_created_idx" ON "token_ledger" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "user_plan_expires_idx" ON "user" USING btree ("planExpiresAt");