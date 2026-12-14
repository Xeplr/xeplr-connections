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
| `sftp`: SFTP server | Server, port (22), user, a password or a private key (+ passphrase), **the server's key** (`SHA256:…`), a folder | The login as saved: `{ host, port, username, password \| privateKey, passphrase?, hostKey, folder? }`, which is what `@xeplr/actions`' SFTP file source takes (`file-upload` `connectionInfoId`, `move` `sourceConnectionInfoId`). **The server's key is required** — see below. **Test** signs in, checks the key and lists the folder. |
| `directory`: Folder | A whole path on this server | `{ path }`. **Off by default**: anyone who can add one could point a step at any folder the app can read. |
| `google_drive_account`: Google Drive (sign in) | **Sign in with Google** — a Gmail account works — and a folder name (default `Uploads`) | `{ account: { refreshToken, clientId, clientSecret, tokenUrl, email }, folderName }`, which is what `@xeplr/actions`' `drive-upload` takes. It asks Google only for `drive.file`: the app sees nothing of theirs but what it made, so it makes its own folder in their My Drive on the first upload. **Off by default, and not offered until the app sets up its Google sign-in** (below). **Test** signs in and finds (or makes) the folder. |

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

### Sign in with Google: a connection that is a person signing in

A field of kind `signIn` is a **Sign in with …** button instead of a box
(`lib/browserSignIn.js`). `google_drive_account` has one; an app's own type
can too: `{ name: 'account', label: 'Google account', kind: 'signIn', provider: 'google', scopes: ['…'], required: true }`.
The scopes are the type's — the browser never chooses what is asked.

The app sets up Google once:
1. Google Cloud → APIs & Services → **Credentials → Create credentials → OAuth client ID → Web application**.
   Under **Authorised redirect URIs** add the whole address of the return route, e.g.
   `https://app.example.com/api/connections/sign-in/return`.
2. **Library → Google Drive API → Enable** (for `google_drive_account`).
3. **OAuth consent screen**: the app's name, and the scopes it asks for. `drive.file`
   is not a restricted scope, so Google's review is the basic one — no security
   assessment. Until it is published, only the test users listed there can sign in.
4. Give the client to `configure`, and let the return route through the gate:

```js
connections.configure({
  types: ['s3', 'google_drive_account'],
  signIn: {
    returnUrl: 'https://app.example.com/api/connections/sign-in/return',
    origins: [],                           // optional: other origins the form may be on
    google: { clientId: process.env.GOOGLE_OAUTH_CLIENT_ID, clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET }
  }
});
// base-apis: publicPaths: ['/api/connections/sign-in/return', …]
```

What happens: the form opens a window; `POST /sign-in/start` gives Google's
page with a **state sealed** with `ENCRYPTION_KEY` (type, field, who, the
form's origin, a PKCE verifier, ten minutes). Google sends the window to
`GET /sign-in/return`, which opens the state, trades the code for a refresh
token, reads the address from the id token, and hands the form a **ticket** —
the account, sealed, for that person, for an hour — by `postMessage` to the
form's origin only (and a `BroadcastChannel` when a COOP header cut the
window off from the form), matched by the form's nonce. Saving opens the
ticket into the login; the refresh token is sealed with the rest and never
goes back to a browser. An edit shows whose it is (`signedIn: { account: 'asha@gmail.com' }`)
and keeps it when the button is left alone.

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
  inUse: async function(id) { return namesOfJobsUsing(id); },  // optional; a connection in use is not removed
  signIn: { returnUrl, google: { clientId, clientSecret } }    // optional; "Sign in with Google" types (above)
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
| `POST /sign-in/start` | Sign in for a connection (`connections:manage`) | `{ connectionType, field, nonce }` → `{ url }`: the provider's page for a sign-in window |
| `GET /sign-in/return` | **Public** | Where the provider sends the window back; a small page that hands the form its ticket and closes. Reads no table. The app lists it in `publicPaths`. |

`migrations-auth/connections_0001_access.sql` adds the access rows:
- the menu `Connections` (the app's drawer key must be exactly that);
- the five `apis` rows (and `connections_0002_sign_in.sql` a sixth, **Sign in for a connection**, in manage);
- their role mappings:
  - **view**: Super Admin, CompanyAdmin, Admin, Editor, Creator. Everyone who builds steps picks a connection.
  - **manage**: Super Admin, CompanyAdmin, Admin.
  - Roles an app doesn't have are skipped.

A test stops when the person leaves (the request closes). The signal
reaches the database query or the HTTP call, and every test has a time
limit.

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
- signing in with Google (`browserSignIn.test.js`: the whole flow through the real router against a local Google token address — the PKCE verifier checked, the ticket opened only for its person, type and field, every refusal; Test of `google_drive_account` when the installed `@xeplr/actions` can, else skipped);
- the Meta Ads type (`metaAds.test.js`: the form, and Test against **real Meta** when `META_TEST_TOKEN` — a system user's token — is set; skipped otherwise);
- the types (`sftp.test.js`: the form, and Test against a **real SFTP server** when `SFTP_TEST_HOST`, `SFTP_TEST_PORT`, `SFTP_TEST_USER`, `SFTP_TEST_PASSWORD`, `SFTP_TEST_HOST_KEY` are set — locally a Docker `atmoz/sftp`; skipped otherwise);
- the store and routes against a **real Postgres**. The test makes its own
  database and drops it afterwards; without Postgres those tests say so and
  skip.

Google's token and Sheets addresses, an API and a Shopify store are local
HTTP servers. The sign-in really runs: a real RSA key signs the JWT, and
the token server checks the signature.
