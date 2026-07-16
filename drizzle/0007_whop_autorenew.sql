ALTER TABLE "billing_order" ADD COLUMN "autoRenew" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_order" ADD COLUMN "lastPaymentAt" timestamp;--> statement-breakpoint
DROP INDEX "token_ledger_billing_order_uidx";--> statement-breakpoint
CREATE INDEX "token_ledger_billing_order_idx" ON "token_ledger" USING btree ("billingOrderId");
