ALTER TABLE "model_forecasts" ADD COLUMN "rawProbabilities" jsonb;--> statement-breakpoint
ALTER TABLE "model_forecasts" ADD COLUMN "calibratedProbabilities" jsonb;--> statement-breakpoint
ALTER TABLE "model_forecasts" ADD COLUMN "calibrationVersion" text;--> statement-breakpoint
ALTER TABLE "model_forecasts" ADD COLUMN "dataSnapshotAt" timestamp;--> statement-breakpoint
ALTER TABLE "model_forecasts" ADD COLUMN "contextCoverage" double precision;--> statement-breakpoint
ALTER TABLE "model_forecasts" ADD COLUMN "featureCoverage" double precision;--> statement-breakpoint
ALTER TABLE "model_forecasts" ADD COLUMN "evidenceIds" jsonb;--> statement-breakpoint
ALTER TABLE "model_metrics" ADD COLUMN "accuracy" double precision;--> statement-breakpoint
ALTER TABLE "model_metrics" ADD COLUMN "calibrationVersion" text;
