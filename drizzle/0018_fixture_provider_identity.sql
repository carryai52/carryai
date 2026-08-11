ALTER TABLE "pre_match_features" ADD COLUMN "fixtureProvider" text;--> statement-breakpoint
UPDATE "pre_match_features"
SET "fixtureProvider" = CASE
	WHEN "providerFixtureId" IS NULL THEN NULL
	WHEN "sport" = 'football' AND ("sourceSnapshot"::text ILIKE '%TheSportsDB%' OR "features"::text ILIKE '%TheSportsDB%') THEN 'TheSportsDB'
	WHEN "sport" = 'football' THEN 'API-Football'
	ELSE 'TheSportsDB'
END
WHERE "fixtureProvider" IS NULL;
