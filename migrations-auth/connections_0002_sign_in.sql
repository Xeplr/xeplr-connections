-- connections_0002_sign_in.sql (@xeplr/connections) — the route that starts a
-- "Sign in with …" window for a connection (POST /sign-in/start,
-- lib/router.js API.signIn). In connections:manage: signing in is the start
-- of adding a connection. Insert-if-absent, like 0001.
--
-- Its other half, GET /sign-in/return, is public (the person comes back from
-- the provider without the app's token): no row, the host's publicPaths.

INSERT INTO "apis" (id, name, "apiGroup", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), 'Sign in for a connection', 'connections:manage', false, true, '*', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "apis" a WHERE a."apiGroup" = 'connections:manage' AND a.name = 'Sign in for a connection');

-- The roles that have connections:manage get it (0001's grants, for the new row).
INSERT INTO "apisRolesMapping" (id, "roleId", "apiId", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), r.id, a.id, true, '*', now(), now()
FROM "roles" r
JOIN "apis" a ON a."apiGroup" = 'connections:manage' AND a.name = 'Sign in for a connection'
WHERE r.name IN ('Super Admin', 'CompanyAdmin', 'Admin')
  AND NOT EXISTS (SELECT 1 FROM "apisRolesMapping" m WHERE m."roleId" = r.id AND m."apiId" = a.id);
