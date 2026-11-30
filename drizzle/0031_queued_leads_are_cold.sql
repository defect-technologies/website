-- Nov 29, 2026: leads queued by their website (the engine's queue) came in as requests and would have been thanked
-- "for asking us". Those not emailed yet that no inbound request belongs to are queued leads, so they get cold email.
UPDATE "businesses" SET "source" = 'queued'
WHERE "source" = 'request' AND "first_sent_at" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "inbound_requests" WHERE "inbound_requests"."business_id" = "businesses"."id");
