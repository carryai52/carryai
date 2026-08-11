-- Older football fallback rows could contain an Odds API event ID even though
-- their statistical data came from TheSportsDB. Remove that ambiguous ID so
-- settlement can use strict team/time/league identity instead of crossing
-- provider namespaces.
UPDATE "pre_match_features"
SET "providerFixtureId" = NULL
WHERE "sport" = 'football' AND "fixtureProvider" = 'TheSportsDB';
