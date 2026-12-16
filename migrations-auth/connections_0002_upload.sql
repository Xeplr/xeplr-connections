-- connections_0002_upload.sql (@xeplr/connections) — sending a file straight
-- to a saved S3 connection's bucket (lib/s3Uploads.js, POST /:id/s3/*). Its own
-- group, connections:upload: the people who use upload screens, not only the
-- admins who keep the logins (connections:manage). The name matches
-- lib/router.js's API.upload. Insert-if-absent, so a re-run adds nothing;
-- roles an app does not have are skipped (the JOIN finds none).

INSERT INTO "apis" (id, name, "apiGroup", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), name, "group", false, true, '*', now(), now()
FROM (VALUES
  ('Upload to a connection', 'connections:upload')
) AS v(name, "group")
WHERE NOT EXISTS (SELECT 1 FROM "apis" a WHERE a."apiGroup" = v."group" AND a.name = v.name);

WITH grants(role) AS (VALUES ('Super Admin'), ('CompanyAdmin'), ('Admin'), ('Editor'), ('Creator'))
INSERT INTO "apisRolesMapping" (id, "roleId", "apiId", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), r.id, a.id, true, '*', now(), now()
FROM grants g
JOIN "roles" r ON r.name = g.role
JOIN "apis" a ON a."apiGroup" = 'connections:upload'
WHERE NOT EXISTS (SELECT 1 FROM "apisRolesMapping" m WHERE m."roleId" = r.id AND m."apiId" = a.id);
