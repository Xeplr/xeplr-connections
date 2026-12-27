# @xeplr/connections

Saved connections for xeplr apps: database servers, APIs, S3 buckets,
Shopify stores, Google Sheets and Meta ad accounts. It gives you:

- one encrypted store in the app's own database;
- a form drawn from each type's fields;
- a login handed to a workflow step or a job only while it runs.

Every xeplr app uses the same package, so a person sees the same
**Add connection** form everywhere. They pick **Google Sheets**, not "API",
and the form asks only for what that type needs.

```
npm install @xeplr/connections
```

Peers come from the app: `@xeplr/actions` (^2.7), `@xeplr/db` (^1.1),
`express`.

## Required setting

| Variable | Why |
|---|---|
| `ENCRYPTION_KEY` | **Required.** Every saved login is sealed with it. Without it nothing can be saved or used. Spread `requiredEnv` into your `env.required.js`, so a missing key stops the app at start rather than at the first save. |

## The types

| Type (`connectionType`) | What a person fills in | What a step gets |
|---|---|---|
| `database`: Database | Kind (PostgreSQL, MySQL, SQL Server), host, port, user, password, database (optional) | `{ dbType, connection }`. The step's own `database` input wins over the saved one. |
| `api`: API | Address, how to sign in (none, API key, token, username and password, a login call first, OAuth2), test path, extra headers | The login as saved: `{ baseUrl, auth, testPath?, headers? }`, which is what `http-request` takes |
| `s3`: S3 bucket | Bucket, region, folder, access key | `{ bucket, region, prefix, accessKeyId, secretAccessKey }` |
| `shopify`: Shopify | Shop address, then an app (client ID and secret) or an access token | An API connection to the Admin API. The API version is set in one place. |
| `google_sheets`: Google Sheets | **The key file Google gives a service account**, plus a sheet to try (optional) | An API connection to the Sheets API v4 that signs in with the key, read-only |
| `google_analytics`: Google Analytics | **The key file Google gives a service account**, and the **property id** (Admin → Property details: a number, never the `G-` id) | An API connection to the GA4 Data API (`{ baseUrl: 'https://analyticsdata.googleapis.com/v1beta', auth: { type: 'serviceAccount', key, scope: 'analytics.readonly' }, propertyId }`), for the `google-analytics` reader. **Test** signs in and reads the property's metadata; no access (add the Viewer) and the Data API off (turn it on) are each said with what to do |
| `meta_ads`: Meta Ads | **A system user's token** (with `ads_read`) | An API connection to Meta's Graph / Marketing API (`{ baseUrl: 'https://graph.facebook.com/v26.0', auth: { type: 'bearer', token } }`), for `http-request` and the `meta-ads` reader. The API version is set in one place (`lib/types/metaAds.js` `API_VERSION`). **Test** says who the token is, whether it may read ads, and which ad accounts it sees. |
| `slack`: Slack | **Posts with** a bot — its token (`xoxb-…`) — or a webhook — its address (`https://hooks.slack.com/services/…`) | Bot: `{ postsWith: 'bot', token }` for `@xeplr/utils`' `slack.create()` (post in any channel it is in, list channels, check). Webhook: `{ postsWith: 'webhook', webhookUrl }` for `slack.webhook()` — one channel, fixed by the address; no channel list. A login saved before the choice is a bot. **Off by default**: an app that posts to Slack lists it in `types`. The test asks Slack which workspace and bot the token is; for a webhook it sends an empty message, which Slack refuses when it knows the address, so nothing is posted. |
| `whatsapp`: WhatsApp | **A system user's token** (with `whatsapp_business_messaging` and `whatsapp_business_management`), the **phone number ID** and the **WhatsApp Business Account ID** (both from WhatsApp → API Setup; ids, not the number) | `{ baseUrl: 'https://graph.facebook.com/v26.0', auth: { type: 'bearer', token }, phoneNumberId }`, for `@xeplr/actions`' `whatsapp` sender (the `notify` step). The API version is Meta Ads' (`metaAds.API_VERSION`). **Off by default**: an app that sends WhatsApp messages lists it in `types`. **Test** names the business and number, checks the number is in that account, and counts the approved templates. |
| `sftp`: SFTP server | Server, port (22), user, a password or a private key (+ passphrase), **the server's key** (`SHA256:…`), a folder | The login as saved: `{ host, port, username, password \| privateKey, passphrase?, hostKey, folder? }`, which is what `@xeplr/actions`' SFTP file source takes (`file-upload` `connectionInfoId`, `move` `sourceConnectionInfoId`). **The server's key is required** — see below. **Test** signs in, checks the key and lists the folder. |
| `shiprocket`: Shiprocket | **An API user's** email and password (Settings → API → Create an API user), the **pickup address's name** as in Settings → Pickup addresses, and the **warehouse pin code** | An account for `@xeplr/couriers`: `{ courier: 'shiprocket', label, login: { email, password, pickupLocation, pickupPin } }`, handed straight to `couriers.rates()` / `book()`. **Off by default**: an app that ships parcels lists it in `types`. **Test** signs in, finds the pickup address by name and checks its pin. |
| `delhivery`: Delhivery | **The API token** (Delhivery One → Settings → API setup), **Live or Test system**, the **warehouse name** as registered with Delhivery, and the **warehouse pin code** | `{ courier: 'delhivery', label, login: { token, warehouseName, pickupPin, staging } }` for `@xeplr/couriers`. **Off by default**. **Test** checks the token and that the pin is served. Delhivery cannot list warehouses, so the first booking checks the name. |
| `directory`: Folder | A whole path on this server | `{ path }`. **Off by default**: anyone who can add one could point a step at any folder the app can read. |

### Google Sheets, in the words the form uses

1. In Google Cloud, go to **IAM → Service accounts**, make one, then
   **Keys → Add key → JSON**. A file downloads.
2. Upload that file. The connection then shows the address to share
   with, such as `reader@project.iam.gserviceaccount.com`.
3. Share each sheet you want to read with that address. Viewer is enough.

You don't need to register an OAuth app: the key signs in by itself.
**Test** signs in with the key. If you gave a sheet to try, it opens it
too. A sheet that isn't shared gets an answer that names the address to
share it with.

### Google Analytics, in the words the form uses

1. In **Google Cloud**: APIs & Services → Library → **Google Analytics
   Data API** → Enable, in the project the key comes from.
2. IAM & Admin → **Service accounts** → create one (no roles) → Keys →
   Add key → **JSON**. Upload the file it downloads.
3. In **Google Analytics**: Admin → **Property access management** → Add
   users → the key's address (`…@….iam.gserviceaccount.com`), **Viewer**.
4. **Property id**: Admin → Property details — a number, not the `G-` id.

The Google Sheets key works too, once its project has the Data API on.
**Test** says whether the key can read the property, and if not, which of
steps 1 and 3 is missing.

### Meta Ads, in the words the form uses

1. In **Meta Business Settings → Users → System users**, pick a system
   user or add one (Admin or Employee).
2. **Assign assets**: each ad account to read, with **View performance**.
3. **Generate new token**: pick your app (a Meta app with the Marketing
   API added), set it to never expire, and tick **ads_read**.
4. Paste the token into the connection.

A system user's token doesn't expire, so there is nothing to renew.
**Test** names the system user and the ad accounts it can see. If the
token is wrong or expired, lacks `ads_read`, or sees no ad accounts, the
message says which and what to do. `adAccounts(login)` on the type lists
the accounts (id, name, currency, time zone, status) for a dropdown.

### WhatsApp, in the words the form uses

1. In **Meta Business Settings → Users → System users**, pick a system
   user or add one.
2. **Assign assets**: the app and the WhatsApp account, with full control.
3. **Generate new token**: pick your app (a Meta app with the WhatsApp
   product added), set it to never expire, and tick
   **whatsapp_business_messaging** and **whatsapp_business_management**.
4. On **developers.facebook.com → your app → WhatsApp → API Setup**, copy
   the **Phone number ID** under the sending number and the **WhatsApp
   Business Account ID**.

**Test** says the business name, the number and its quality, and how many
templates are approved. A wrong token, a missing permission, an id Meta does
not know, or a number from another account is each said with what to do.
`templates(login)` on the type lists the approved templates (name,
language, category, how many `{{n}}` values the body takes) for a dropdown.
Messages a business starts must be approved templates; free text is
delivered only within 24 hours of the person writing to you.

## Wiring it into an app

```js
var connections = require('@xeplr/connections');

// 1. Migrations: the table in the app's own database, and the access rows
//    in its auth database.
//    connections.migrationsDir      → with the app's own migrations
//    connections.authMigrationsDir  → in XEPLR_AUTH_MIGRATIONS

// 2. Once, at start.
connections.configure({
  types: ['database', 'api', 'shopify', 'google_sheets'],   // optional; this order is the form's
  add: [myOwnType],                       // optional; an app's own types
  guard: async function(info) { … },      // optional; see below
  inUse: async function(id) { return namesOfJobsUsing(id); }   // optional; a connection in use is not removed
});

// 3. The routes, with their catalog (@xeplr/base-apis 3.3).
routes: { '/api/connections': { router: connections.router({ requireApi: requireApi }), catalog: connections.catalog } }

// 4. Steps and jobs: a saved id becomes the login for that call only.
jobs.init({ resolveConnection: connections.resolveConnection, … });
workflow.init({ resolveConnection: connections.resolveConnection, … });

// 5. The dropdowns in the job and workflow forms.
registerJobsUI({ optionSources: connections.optionSources('/connections') });
```

`optionSources` gives `connections` (database servers), `apis` (every type a
step can call as an API — not databases, S3, folders or SFTP servers) and
`connections:<type>` for each type alone (`connections:sftp` for a file step).

### Routes

All routes sit behind the app's sign-in and company scope. A secret goes
in and never comes back out.

| Route | Permission (`apis` row) | What it does |
|---|---|---|
| `GET /types` | List connections (`connections:view`) | The types offered and their fields, which the form draws |
| `GET /` | List connections | Every connection, with no login. `?type=google_sheets` or `?type=api,shopify` narrows it. |
| `GET /:id` | List connections | One connection for its edit form: the values, minus secrets (`secretsSet` names those) |
| `POST /:id/test` | Test a connection (`connections:view`) | Tries a saved connection → `{ ok, message }`, and keeps its status |
| `POST /test` | Try a new connection (`connections:manage`) | Tries what was typed before saving. It calls whatever address was typed, so only people who may save get it. |
| `POST /` | Save a connection (`connections:manage`) | `{ label, connectionType, values }` |
| `PATCH /:id` | Save a connection | `{ label, values }`. A secret left empty keeps the saved one. |
| `DELETE /:id` | Remove a connection (`connections:manage`) | Refused (409) while `inUse` names something. Otherwise the row is turned off (`isActive` false), so rows that name it keep a valid id. |
| `POST /:id/s3/start` | Upload to a connection (`connections:upload`) | An S3 connection only. `{ name, bytes, contentType? }` → `{ ticket, key, multipart, partSize, parts, links, linksExpireAt, expiresAt }`: signed links to send the file straight to the bucket. See [Uploading straight to S3](#uploading-straight-to-s3). |
| `POST /:id/s3/links` | Upload to a connection | `{ ticket, parts: [n…] }` → fresh part links (100 a call) |
| `POST /:id/s3/finish` | Upload to a connection | `{ ticket, parts: [{ partNumber, etag }] }` → `{ bucket, key, bytes, etag, versionId }`; `s3.onUploaded` hears it |
| `POST /:id/s3/cancel` | Upload to a connection | `{ ticket }` → `{ cancelled }`; a big upload's parts are dropped |

`migrations-auth/connections_0001_access.sql` adds the access rows:
- the menu `Connections` (the app's drawer key must be exactly that);
- the five `apis` rows;
- their role mappings:
  - **view**: Super Admin, CompanyAdmin, Admin, Editor, Creator. Everyone who builds steps picks a connection.
  - **manage**: Super Admin, CompanyAdmin, Admin.
  - Roles an app doesn't have are skipped.

`migrations-auth/connections_0002_upload.sql` adds `Upload to a connection` (`connections:upload`) for Super Admin, CompanyAdmin, Admin, Editor and Creator: the people who use upload screens, not only those who keep the logins.

A test stops when the person leaves (the request closes). The signal
reaches the database query or the HTTP call, and every test has a time
limit.

## Uploading straight to S3

A browser sends a file to a saved S3 connection's bucket itself; the server only signs (`@xeplr/actions` ≥ 2.19 `s3`, `lib/s3Uploads.js`). The login is opened on the server and never leaves it: the browser gets links and a ticket. `@xeplr/ui-utils` `uploadToS3(file, { url: '/api/connections/<id>/s3' })` makes the four calls.

```js
connections.router({
  requireApi: requireApi,
  s3: {
    folder: function(req, row) { return 'imports/' + req.user.id; },   // where, under the connection's prefix (default: the person's id)
    maxBytes: 2 * 1024 ** 3,                                            // default 5 GB
    onUploaded: function(req, result, row) { /* record result.key */ }
  }
});
```

- **Where a file goes is the host's.** The browser names the file; `folder` (default: the signed-in person's id, so nobody writes over another's files) and the connection's prefix decide the key. A name is made safe, so `../` stays a name. Nobody signed in: 401.
- **Small files go in one PUT (up to 64 MB), big ones in 16 MB parts.** Every link is signed for its exact size, so `maxBytes` holds (`TOO_BIG`, 413).
- **Refusals:** `NOT_S3` (400) for another type, `NOT_FOUND` (404) for another company's or no connection, `BAD_TICKET` (400), `TICKET_EXPIRED` (410), `S3_REFUSED` (502: the bucket said no — usually the key's permissions or the bucket's CORS).
- **The bucket's CORS** must allow the app's origin to `PUT` with `content-type` and expose `ETag`. The key needs `s3:PutObject` and `s3:AbortMultipartUpload` on the prefix. See `@xeplr/actions` README "Signed S3 links".

## Slack: where a message can go

`slackChannels` lists every place a Slack message can go, across every saved
Slack connection of the company: each **bot**'s channels (asked of Slack,
kept a minute) and each **webhook** as one choice, since its address is its
channel. Tokens never come back: only the connection's id and label.

```js
const { slackChannels } = require('@xeplr/connections')
await slackChannels.find('ship', { signal })
// → { channels: [{ name, channelId, connectionId, connectionLabel, isPrivate, viaWebhook }],
//     problems: ['Old bot: Slack does not accept this bot token…'], connections: 3 }
await slackChannels.pick('#shipments', { connectionId, channelId })   // the one typed, preferring the one chosen; { none } when nowhere
actions.register(slackChannels.functions[0])   // `slackChannels`, a suggest function for a channel box
```

The suggest function fills `slackChannelId` and `slackConnectionId` on the
form when a choice is picked. A connection Slack refuses is left out and named
in `problems`, so one bad token does not empty the box.

## A connection box on a screen: `connectionChoices`

A screen field that picks one of the company's saved connections by name:
an `autocomplete` whose suggestions are the saved connections of the types
you name, and picking one fills a hidden field with its id. Only the id and
the label come back, never a login.

```js
const { connectionChoices } = require('@xeplr/connections')
connectionChoices.functions({ name: 'apiConnections', types: ['api'], fill: 'apiConnectionId' }).forEach(actions.register)
// the screen: { "type": "autocomplete", "name": "connection", "suggestFrom": "apiConnections" } + a hidden "apiConnectionId"

await connectionChoices.pick('Orders API', ['api'], chosenId)   // in a beforeSave: the name typed → { id, label, … }, or null
```

Each suggestion reads the connection's name, with its type and summary
under it. `pick` matches the name exactly, ignoring case, and prefers the
connection already chosen when two share a name.

## Rules

- **It is BI's table and row format.** `connection_info` stores:
  - `label`, `connectionType` and `dbType`;
  - the login as one JSON object, sealed (`encryptedConnectionInfo` +
    `encryptionSalt`, from `@xeplr/utils` `encryptSplit`);
  - in `otherOptions`, what a list shows without unsealing (`summary`,
    `hint`).

  The migration is `IF NOT EXISTS` throughout, so an app that already
  has the table keeps every row. It drops BI's old CHECK on
  `connectionType`: types are checked in code, and a new type needs no
  migration.
- **A login is unsealed in only two places:** `resolveConnection` (just
  before a step uses it) and Test.
- **Tenancy comes from `@xeplr/db`'s BaseModel.** Every query is the
  caller's company. Another company's connection is never found, so a
  step that names it is refused, not run against something else.
- **The host's `guard`** sees every login before it is saved
  (`purpose: 'save'`), tried (`'test'`) or used (`'open'`), and throws to
  refuse. On SaaS, BI uses it to refuse a login that reaches its own
  server.
- **A type's `name` is stored in rows.** Never rename one once
  connections are saved with it.

## Adding a type

A type is a list of fields plus a few functions. The form needs no code
for it. `lib/types/database.js` is a commented example, and
`lib/types/fields.js` lists what a field can say: `kind`, `required`,
`when` (shown only for a choice), `column`, `virtual`, `help`.

```js
connections.configure({ add: [{
  name: 'acme_crm', label: 'Acme CRM', description: 'Your Acme CRM account.',
  fields: [{ name: 'token', label: 'API token', kind: 'secret', required: true }],
  check: function(login) { return login; },
  summary: function(login) { return 'Acme CRM'; },
  toConnection: function(login) { return { baseUrl: 'https://api.acme-crm.example/v1', auth: { type: 'bearer', token: login.token } }; },
  test: async function(login, columns, { signal, timeoutMs }) { /* sign in; return 'Connected to …' or throw */ }
}] });
```

## The field engine in the browser

`@xeplr/connections/fields` is the same file the server uses to decide
which fields show and what is wrong with them. It requires nothing, so a
screen (`@xeplr/ui-connections`) imports it, and the form can never
disagree with the server. `problems(fields, values, secretsSet)` gives
every problem at once, by field. The peers (`@xeplr/actions`, `@xeplr/db`,
`express`) are optional, so a browser app that installs the package for
this file alone doesn't pull them in.

### SFTP: the server's key

The SFTP file source refuses a server whose key it was not given, and one
whose key is different — otherwise anybody between the app and the server
could answer in its place and be handed the password and the files. To
fill the **Server key**:

1. Save the connection with the field empty and press **Test**.
2. Test fails and shows the key the server gave (`SHA256:…`).
3. Check that key with the server's owner (`ssh-keygen -lf` on the server's
   own key file shows it), then paste it in and Test again.

Nothing trusts a key on its own. A server that changes its key fails every
run until the new one is pasted in.

## Tests

`npm test` runs:
- the catalog against the real router;
- the migrations;
- the Meta Ads type (`metaAds.test.js`: the form, and Test against **real Meta** when `META_TEST_TOKEN` — a system user's token — is set; skipped otherwise);
- the WhatsApp type (`whatsapp.test.js`: the form, Test and the template list against a local Graph API);
- the Shiprocket and Delhivery types (`couriers.test.js`: the forms, what a step gets, Test through `@xeplr/couriers` against a local server);
- the types (`sftp.test.js`: the form, and Test against a **real SFTP server** when `SFTP_TEST_HOST`, `SFTP_TEST_PORT`, `SFTP_TEST_USER`, `SFTP_TEST_PASSWORD`, `SFTP_TEST_HOST_KEY` are set — locally a Docker `atmoz/sftp`; skipped otherwise);
- the store and routes against a **real Postgres**. The test makes its own
  database and drops it afterwards; without Postgres those tests say so and
  skip.

Google's token and Sheets addresses, an API and a Shopify store are local
HTTP servers. The sign-in really runs: a real RSA key signs the JWT, and
the token server checks the signature.
