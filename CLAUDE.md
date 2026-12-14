# @xeplr/connections — map

An app's saved connections (database servers, APIs, S3, Shopify, Google Sheets, Google Analytics, Meta Ads, SFTP, a Slack bot, a folder, a Google Drive signed in to; an app's own types),
in BI's `connection_info` table and row format. One store, a form drawn from each type's `fields`, and
`resolveConnection` for `@xeplr/jobs` / `@xeplr/workflow-engine`. The screen is `@xeplr/ui-connections`.

## Where things are
- `index.js` — host wiring: `configure({ types, add, guard, inUse, signIn })`, `resolveConnection`, `router`, `catalog`, `optionSources(base)`, `requiredEnv`, `migrationsDir`, `authMigrationsDir`, store functions
- `lib/types/fields.js` — the field engine: `build(fields, values, previousLogin)` → `{ login, columns }`, `formValues()` (secrets left out, named in `secretsSet`), `visibleIn()` (`when`), `problems()` (every field's problem, for a form), `describe()` (what `/types` sends). Exported as `@xeplr/connections/fields` and run in the browser by `@xeplr/ui-connections`: it must require nothing
- `lib/browserSignIn.js` — "Sign in with …" (field kind `signIn`): `configure(signIn)` (the host's OAuth clients + `returnUrl`), `ready`, `client`, `start` (sealed state + PKCE → the provider's URL), `finish` (state opened, code → refresh token + email, a sealed ticket), `open` (ticket → account, for its person/type/field only), `page` (the return page: postMessage + BroadcastChannel, CSP nonce); `PROVIDERS` (`google`; `endpoint` for tests)
- `lib/slackChannels.js` — `find(q)` (every Slack connection's channels + each webhook as one choice; a minute's cache, no timer), `pick(typed, chosen)`, `functions` (`slackChannels` suggest: fills `slackChannelId`, `slackConnectionId`); exported as `slackChannels`
- `lib/connectionChoices.js` — a connection box: `functions({ name, types, fill })` (one `suggest`: saved connections of those types by name, fills the hidden id field), `find(q, types)`, `pick(typed, types, chosenId)`; exported as `connectionChoices`
- `lib/types/index.js` — the registry: `BUILT_IN`, `DEFAULT` (directory, slack and google_drive_account off), `add`, `use`, `get`, `list`, `reset`
- `lib/types/<type>.js` — one per type: `fields`, `check`, `summary`, `hint?`, `formValues?`, `toConnection(login, row, ctx)`, `test(login, columns, { signal, timeoutMs })`. `database.js` is the commented example
- `lib/store.js` — `ConnectionInfo` (BaseModel, `connection_info`), `seal`/`unseal` (`encryptSplit`), `checked` (async: opens signIn tickets), `shown`, `list`, `edit`, `add`, `save`, `remove` (isActive false), `test`, `testUnsaved`, `resolve`, `typesShown` (a type whose sign-in is not set up is not offered), `signInStart`, `signInReturn`
- `lib/router.js` — the routes and `API` (permission names); `stopWhenGone()` aborts a test when the request closes
- `lib/catalog.js` — every route with its group and label, plus the `Connections` menu
- `migrations/connections_0001_connection_info.sql` — the table, IF NOT EXISTS; drops BI's connectionType CHECK
- `migrations-auth/connections_0001_access.sql` — menu, apis rows, role grants; `connections_0002_sign_in.sql` — the sign-in route's row

## Flow
- Save: `POST /` → `store.add` → `checked()` (`fields.build` → `type.check`) → `guard('save')` → `seal` → insert, with `otherOptions.summary/hint`
- Edit form: `GET /:id` → `store.edit` → `unseal` → `fields.formValues` + `type.formValues`
- Step runs: `@xeplr/actions resolveConnections` → `resolveConnection(id, { field, inputs })` → tenant-filtered row → `unseal` → `guard('open')` → `type.toConnection`
- Test: `POST /:id/test` or `POST /test` → `guard('test')` → `type.test` → `{ ok, message }` (never throws for a bad login)

## To change X, edit Y
- A type's form or checks → `lib/types/<type>.js`
- A new built-in type → new `lib/types/<x>.js` + `BUILT_IN` (and `DEFAULT` if it should be on) + README table + a test
- What a field may say → `lib/types/fields.js` (and `describe()` if the browser needs it) + `@xeplr/ui-connections`' form
- New route → `lib/router.js` + `lib/catalog.js` + a NEW `API` name + a NEW `migrations-auth/connections_000N_*.sql` (same change)
- Table change → a NEW `migrations/connections_000N_*.sql`, IF NOT EXISTS: BI's table is the same one

## Rules and traps
- The row format IS BI's (`label`, `encryptedConnectionInfo`, `encryptionSalt`, `encKeyId 'env'`). Change it and BI's saved connections stop opening.
- A type's `name` is stored in `connectionType`: never rename one.
- A `file` value that is already an object (a saved key a host checks again) is kept as it is; text is kept as text.
- Secrets never leave `store.js`: `shown()` and `edit()` carry none. `kind: 'secret'` and `'file'` are the fields kept when left empty.
- `POST /test` is in `connections:manage`: it calls any address typed.
- `remove` turns the row off rather than deleting it: BI's datasets, moves and models point at it.
- `directory`, `slack` and `google_drive_account` are off unless a host lists them in `types`.
- Browser sign-in: `GET /sign-in/return` is PUBLIC (no requireApi; the host's `publicPaths`) and must never read a table — the sealed state is its only key. A ticket opens only for the person, type and field it was made for, within the hour. A refresh token never goes back to a browser (`kind: 'signIn'` is kept like a secret; an edit gets `signedIn` = the address).
- `google_drive_account` asks only `drive.file` (not restricted by Google): the app makes its own folder; never widen it to `drive` (a yearly security assessment).
- `sftp`: `test` and every run go through `@xeplr/actions` `drivers.file.getSource('sftp')` (needs actions ≥ 2.10); `hostKey` is REQUIRED by that source — Test with it empty fails naming the server's key, which the person confirms and pastes. `signIn` is virtual (`formValues` from `privateKey`).
- `slack` keeps a bot token OR a webhook address (`postsWith`; no `postsWith` = bot); posting is `@xeplr/utils` `slack` (`toConnection` → `{ postsWith:'bot', token, endpoint? }` | `{ postsWith:'webhook', webhookUrl, origin? }`). A webhook's test posts an EMPTY message (Slack answers `no_text`) so the channel sees nothing.
- `google_analytics` keeps `{ key, propertyId }`; the key check is `googleSheets.keyOf` (one check for every Google service-account type); `toConnection` carries `propertyId` for the actions `google-analytics` reader; Test reads `/properties/<id>/metadata`.
- `meta_ads` keeps only `{ token }` (a system user's, never expires); `API_VERSION` in `metaAds.js` is the one place Meta's version lives (the actions `meta-ads` reader takes it from `baseUrl`). `adAccounts(login)` lists the token's ad accounts (all pages).
- Google, Shopify, Meta and Slack addresses (Slack: `endpoint.api`, `endpoint.webhooks`) are `endpoint` objects so tests can point them at local servers. Production never sets them.
- Every test passes `signal` and `timeoutMs` on to the driver or `http-request` (`system.signal`).

## Test
`npm test` — `catalog.test.js` (real router vs catalog), `register.test.js`, `types.test.js` (S3, folder on a real tmp
dir, field errors), `sftp.test.js` (form; Test on a real SFTP server with `SFTP_TEST_*`), `googleAnalytics.test.js` (form; Test against a local Google token + Data API, no DB), `browserSignIn.test.js` (the whole Google sign-in through the real router against a local token address, no DB), `metaAds.test.js` (form; Test + ad accounts on the local Graph API in `test/metaServer.js`, no DB; real Meta with `META_TEST_TOKEN`), `store.test.js` (real Postgres DB `xeplr_connections_test_<pid>`, dropped after; `PG_HOST`/`PG_PORT`/`PG_USER`/`PG_PASSWORD` when set — CI starts a Postgres — else this machine's own; local Google
token+Sheets, API, Shopify and Meta Graph servers; skipped when no Postgres).
