-- connections_0001_access.sql (@xeplr/connections) — the Connections page and
-- its routes (lib/router.js). Named for this package so it never collides with
-- an app's own auth migrations in the one ledger. Every insert is
-- insert-if-absent, so a re-run (or an app that has the rows) adds nothing.
--
-- The menu name is the KEY: an app's drawer entry must be EXACTLY
-- 'Connections'. The apis names match lib/router.js's API map.
--
--   connections:view    the list and Test a saved one — everyone who builds
--                       steps picks a connection, so Editor (and BI's Creator)
--                       get it too
--   connections:manage  add, edit, remove, try before saving — admins: these
--                       are the logins to the company's systems
-- Roles an app does not have are skipped (the JOIN finds none).

INSERT INTO "menus" (id, name, "menuGroup", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), 'Connections', 'connections:view', false, true, '*', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "menus" WHERE name = 'Connections');

INSERT INTO "apis" (id, name, "apiGroup", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), name, "group", false, true, '*', now(), now()
FROM (VALUES
  ('List connections', 'connections:view'),
  ('Test a connection', 'connections:view'),
  ('Try a new connection', 'connections:manage'),
  ('Save a connection', 'connections:manage'),
  ('Remove a connection', 'connections:manage')
) AS v(name, "group")
WHERE NOT EXISTS (SELECT 1 FROM "apis" a WHERE a."apiGroup" = v."group" AND a.name = v.name);

WITH grants(role, "group") AS (VALUES
  ('Super Admin', 'connections:view'),
  ('CompanyAdmin', 'connections:view'),
  ('Admin', 'connections:view'),
  ('Editor', 'connections:view'),
  ('Creator', 'connections:view'),
  ('Super Admin', 'connections:manage'),
  ('CompanyAdmin', 'connections:manage'),
  ('Admin', 'connections:manage')
)
INSERT INTO "apisRolesMapping" (id, "roleId", "apiId", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), r.id, a.id, true, '*', now(), now()
FROM grants g
JOIN "roles" r ON r.name = g.role
JOIN "apis" a ON a."apiGroup" = g."group"
WHERE NOT EXISTS (SELECT 1 FROM "apisRolesMapping" m WHERE m."roleId" = r.id AND m."apiId" = a.id);

INSERT INTO "menuRolesMapping" (id, "menuId", "roleId", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), m.id, r.id, true, '*', now(), now()
FROM "roles" r JOIN "menus" m ON m.name = 'Connections'
WHERE r.name IN ('Super Admin', 'CompanyAdmin', 'Admin')
  AND NOT EXISTS (SELECT 1 FROM "menuRolesMapping" x WHERE x."roleId" = r.id AND x."menuId" = m.id);
