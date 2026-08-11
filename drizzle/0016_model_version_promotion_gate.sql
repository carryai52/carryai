UPDATE "model_versions"
SET "status" = 'legacy', "activatedAt" = NULL
WHERE "id" = 'AiCarry Statistical Rating Model v2' AND "status" = 'active';
