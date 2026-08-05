CREATE TABLE "match_research_cache" (
	"cacheKey" text PRIMARY KEY NOT NULL,
	"summary" text NOT NULL,
	"sources" jsonb NOT NULL,
	"model" text NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "match_research_cache_expires_idx" ON "match_research_cache" USING btree ("expiresAt");