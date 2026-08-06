CREATE TABLE "historical_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"providerFixtureId" text NOT NULL,
	"sport" text DEFAULT 'football' NOT NULL,
	"leagueId" text,
	"season" integer,
	"kickoffAt" timestamp NOT NULL,
	"homeTeamId" text NOT NULL,
	"homeTeamName" text NOT NULL,
	"awayTeamId" text NOT NULL,
	"awayTeamName" text NOT NULL,
	"homeScore" integer NOT NULL,
	"awayScore" integer NOT NULL,
	"status" text NOT NULL,
	"sourcePayload" jsonb NOT NULL,
	"knownAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_results" (
	"eventId" text PRIMARY KEY NOT NULL,
	"providerFixtureId" text,
	"sport" text NOT NULL,
	"homeScore" integer NOT NULL,
	"awayScore" integer NOT NULL,
	"outcome" text NOT NULL,
	"completedAt" timestamp NOT NULL,
	"sourcePayload" jsonb NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_forecasts" (
	"id" text PRIMARY KEY NOT NULL,
	"eventId" text NOT NULL,
	"preMatchFeatureId" text,
	"sport" text NOT NULL,
	"leagueId" text,
	"modelVersion" text NOT NULL,
	"homeTeam" text NOT NULL,
	"awayTeam" text NOT NULL,
	"kickoffAt" timestamp NOT NULL,
	"probabilities" jsonb NOT NULL,
	"expectedGoals" jsonb,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"settledAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "model_metrics" (
	"id" serial PRIMARY KEY NOT NULL,
	"modelVersion" text NOT NULL,
	"sport" text NOT NULL,
	"leagueId" text,
	"sampleSize" integer NOT NULL,
	"logLoss" double precision,
	"brierScore" double precision,
	"calibrationError" double precision,
	"temperature" double precision,
	"calibration" jsonb NOT NULL,
	"calculatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"sport" text NOT NULL,
	"status" text DEFAULT 'candidate' NOT NULL,
	"parameters" jsonb NOT NULL,
	"trainedFrom" timestamp,
	"trainedTo" timestamp,
	"trainingSampleSize" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"activatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "player_ratings" (
	"id" serial PRIMARY KEY NOT NULL,
	"playerId" text NOT NULL,
	"teamId" text NOT NULL,
	"sport" text DEFAULT 'football' NOT NULL,
	"leagueId" text,
	"season" integer,
	"modelVersion" text NOT NULL,
	"impactRating" double precision NOT NULL,
	"minutesShare" double precision,
	"attackingContribution" double precision,
	"defensiveContribution" double precision,
	"replacementRating" double precision,
	"sourcePayload" jsonb NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pre_match_features" (
	"id" text PRIMARY KEY NOT NULL,
	"eventId" text NOT NULL,
	"providerFixtureId" text,
	"sport" text NOT NULL,
	"leagueId" text,
	"modelVersion" text NOT NULL,
	"kickoffAt" timestamp NOT NULL,
	"features" jsonb NOT NULL,
	"sourceSnapshot" jsonb NOT NULL,
	"calculatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "team_ratings" (
	"id" serial PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"sport" text DEFAULT 'football' NOT NULL,
	"leagueId" text,
	"season" integer,
	"modelVersion" text NOT NULL,
	"elo" double precision NOT NULL,
	"attackRating" double precision,
	"defenceRating" double precision,
	"homeElo" double precision,
	"awayElo" double precision,
	"matchesPlayed" integer DEFAULT 0 NOT NULL,
	"sourceWindowStart" timestamp,
	"sourceWindowEnd" timestamp,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "model_forecasts" ADD CONSTRAINT "model_forecasts_preMatchFeatureId_pre_match_features_id_fk" FOREIGN KEY ("preMatchFeatureId") REFERENCES "public"."pre_match_features"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "historical_matches_provider_fixture_uidx" ON "historical_matches" USING btree ("provider","providerFixtureId");--> statement-breakpoint
CREATE INDEX "historical_matches_home_kickoff_idx" ON "historical_matches" USING btree ("homeTeamId","kickoffAt");--> statement-breakpoint
CREATE INDEX "historical_matches_away_kickoff_idx" ON "historical_matches" USING btree ("awayTeamId","kickoffAt");--> statement-breakpoint
CREATE INDEX "historical_matches_league_kickoff_idx" ON "historical_matches" USING btree ("leagueId","kickoffAt");--> statement-breakpoint
CREATE INDEX "match_results_provider_fixture_idx" ON "match_results" USING btree ("providerFixtureId");--> statement-breakpoint
CREATE UNIQUE INDEX "model_forecasts_event_model_uidx" ON "model_forecasts" USING btree ("eventId","modelVersion");--> statement-breakpoint
CREATE INDEX "model_forecasts_pending_settlement_idx" ON "model_forecasts" USING btree ("kickoffAt","settledAt");--> statement-breakpoint
CREATE INDEX "model_forecasts_league_created_idx" ON "model_forecasts" USING btree ("leagueId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "model_metrics_version_scope_uidx" ON "model_metrics" USING btree ("modelVersion","sport","leagueId");--> statement-breakpoint
CREATE INDEX "model_metrics_calculated_idx" ON "model_metrics" USING btree ("calculatedAt");--> statement-breakpoint
CREATE INDEX "model_versions_sport_status_idx" ON "model_versions" USING btree ("sport","status");--> statement-breakpoint
CREATE UNIQUE INDEX "player_ratings_model_player_scope_uidx" ON "player_ratings" USING btree ("modelVersion","playerId","teamId","leagueId","season");--> statement-breakpoint
CREATE INDEX "player_ratings_team_updated_idx" ON "player_ratings" USING btree ("teamId","updatedAt");--> statement-breakpoint
CREATE UNIQUE INDEX "pre_match_features_event_model_uidx" ON "pre_match_features" USING btree ("eventId","modelVersion");--> statement-breakpoint
CREATE INDEX "pre_match_features_kickoff_idx" ON "pre_match_features" USING btree ("kickoffAt");--> statement-breakpoint
CREATE INDEX "pre_match_features_league_idx" ON "pre_match_features" USING btree ("leagueId","calculatedAt");--> statement-breakpoint
CREATE UNIQUE INDEX "team_ratings_model_team_scope_uidx" ON "team_ratings" USING btree ("modelVersion","teamId","sport","leagueId","season");--> statement-breakpoint
CREATE INDEX "team_ratings_team_updated_idx" ON "team_ratings" USING btree ("teamId","updatedAt");