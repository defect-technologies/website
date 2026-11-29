-- Nov 29, 2026: the first inbox connected became the cold sender by itself, so hello@defect.tech could send cold email.
-- No inbox on defect.tech or its subdomains sends cold email now; a founder marks the cold inbox in Settings > Connections.
UPDATE "mailboxes" SET "is_sender" = false
WHERE lower(split_part("email", '@', 2)) = 'defect.tech' OR lower(split_part("email", '@', 2)) LIKE '%.defect.tech';
