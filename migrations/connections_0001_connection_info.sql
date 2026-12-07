-- connections_0001_connection_info.sql (@xeplr/connections) — the app's saved
-- connections. Named for this package so it never collides with an app's own
-- migrations in the one ledger.
--
-- THE SAME TABLE BI HAS ALWAYS HAD (its 0003/0007/0008/0106 migrations), so in
-- BI this changes nothing but the last two statements, and every saved row
-- keeps working. IF NOT EXISTS everywhere: safe on a table that is already
-- there, whoever made it.
--
-- The login is one JSON object, sealed with ENCRYPTION_KEY into
-- "encryptedConnectionInfo" + "encryptionSalt"; never sent to a browser.
-- "otherOptions" holds what a list shows without unsealing (summary, hint).
CREATE TABLE IF NOT EXISTS "connection_info" (
  "id"                      varchar(25) PRIMARY KEY,
  "label"                   varchar(255),
  "connectionType"          varchar(30) NOT NULL DEFAULT 'database',
  "dbType"                  varchar(20),
  "encryptedConnectionInfo" text,
  "encryptionSalt"          varchar(50),
  "encKeyId"                varchar(100),
  "otherOptions"            jsonb,
  "status"                  varchar(20),
  "lastChecked"             timestamp,
  "onOurServer"             boolean NOT NULL DEFAULT false,
  "isActive"                boolean DEFAULT true,
  "mtId1"                   varchar(25),
  "mtId2"                   varchar(25),
  "mtId3"                   varchar(25),
  "mtId4"                   varchar(25),
  "recordCreatedDate"       timestamp DEFAULT now(),
  "recordModifiedDate"      timestamp DEFAULT now(),
  "recordCreatedBy"         varchar(25),
  "recordModifiedBy"        varchar(25)
);

-- Types are checked in code (lib/types), so a new type needs no migration.
-- BI's table listed them in a CHECK; it goes, or 'google_sheets' is refused.
ALTER TABLE "connection_info" DROP CONSTRAINT IF EXISTS "connection_info_connectionType_check";
ALTER TABLE "connection_info" ALTER COLUMN "connectionType" TYPE varchar(30);

CREATE INDEX IF NOT EXISTS "connection_info_mt" ON "connection_info" ("mtId1", "mtId2");
