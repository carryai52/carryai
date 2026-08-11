CREATE TABLE "forecast_snapshots" (
	"snapshotKey" text PRIMARY KEY NOT NULL,
	"eventId" text NOT NULL,
	"sportProfile" text NOT NULL,
	"modelVersion" text NOT NULL,
	"forecastPayload" jsonb NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "forecast_snapshots_event_model_idx" ON "forecast_snapshots" USING btree ("eventId","modelVersion");--> statement-breakpoint
CREATE INDEX "forecast_snapshots_expiry_idx" ON "forecast_snapshots" USING btree ("expiresAt");