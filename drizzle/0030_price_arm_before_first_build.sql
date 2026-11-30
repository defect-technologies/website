-- Nov 29, 2026: a lead with no price arm was built at $59 while its welcome page and checkout said $79. Every lead now
-- gets its arm before its first build. A preview already built without one shows $59, so that is its price.
UPDATE "businesses" SET "price_arm" = 59
WHERE "price_arm" IS NULL AND ("preview_url" <> '' OR "preview_built_at" IS NOT NULL);
