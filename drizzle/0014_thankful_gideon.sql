CREATE TABLE "model_history_imports" (
	"id" text PRIMARY KEY NOT NULL,
	"sport" text DEFAULT 'football' NOT NULL,
	"leagueId" text NOT NULL,
	"season" integer NOT NULL,
	"nextPage" integer DEFAULT 1 NOT NULL,
	"totalPages" integer,
	"importedMatches" integer DEFAULT 0 NOT NULL,
	"completedAt" timestamp,
	"lastAttemptAt" timestamp DEFAULT now() NOT NULL,
	"lastError" text,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "model_history_imports_scope_uidx" ON "model_history_imports" USING btree ("sport","leagueId","season");--> statement-breakpoint
CREATE INDEX "model_history_imports_pending_idx" ON "model_history_imports" USING btree ("sport","completedAt","updatedAt");