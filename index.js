// @xeplr/connections — an app's saved connections: databases, APIs, S3,
// Shopify, Google Sheets (and the app's own types). One store, one form, one
// way for a step or a job to use one, in every xeplr app.
//
// The host:
//   1. runs migrationsDir in its own database and authMigrationsDir in its auth
//      database (XEPLR_AUTH_MIGRATIONS), and binds its models (@xeplr/db);
//   2. configure({ types?, add?, guard?, inUse?, signIn? }) once at start
//      (signIn: the app's OAuth clients, for "Sign in with Google" types —
//      lib/browserSignIn.js; its return route goes in the gate's publicPaths);
//   3. mounts router({ requireApi }) under e.g. /api/connections, with
//      catalog beside it (base-apis 3.3 routes { router, catalog });
//   4. gives resolveConnection to @xeplr/jobs and @xeplr/workflow-engine, so a
//      step's connectionInfoId becomes the login for that call only;
//   5. gives optionSources('/connections') to the jobs / workflow UI, so a
//      step's "connection" dropdown lists the right ones.

var path = require('path');
var types = require('./lib/types');
var store = require('./lib/store');
var routes = require('./lib/router');
var browserSignIn = require('./lib/browserSignIn');

/**
 * @param {object} [opts]
 * @param {string[]} [opts.types]   which types are offered, in order (default: database, api, s3, shopify, google_sheets, google_analytics, meta_ads, sftp)
 * @param {object[]} [opts.add]     the app's own types (lib/types/database.js shows the shape)
 * @param {Function} [opts.guard]   async ({ type, row?, login, columns, purpose: 'save'|'test'|'open' }) — throw to refuse a login
 * @param {Function} [opts.inUse]   async (id) → names of what uses it; a connection in use is not removed
 * @param {object}   [opts.signIn]  { returnUrl, origins?, google?: { clientId, clientSecret } } — browser sign-in
 */
function configure(opts) {
  opts = opts || {};
  types.reset();
  (opts.add || []).forEach(types.add);
  if (opts.types) types.use(opts.types.concat((opts.add || []).map(function(t) { return t.name; }).filter(function(n) { return opts.types.indexOf(n) === -1; })));
  store.configure({ guard: opts.guard || null, inUse: opts.inUse || null });
  browserSignIn.configure(opts.signIn || null);
}

/**
 * Dropdown sources for the steps' connection fields (registerJobsUI /
 * the workflow designer). `base`: where router() is, relative to their apiBase.
 *   connections         database servers (db-fetch, db-push …)
 *   apis                APIs and services (http-request, the service readers)
 *   connections:<type>  one type only, e.g. connections:google_sheets
 */
// Types that are not an API a step can call: a database, storage, a file server.
var NOT_API = ['database', 's3', 'directory', 'sftp', 'google_drive_account'];

function optionSources(base) {
  var b = String(base || '').replace(/\/+$/, '');
  var out = {
    connections: { url: b + '/?type=database', label: 'label' },
    apis: { url: b + '/?type=' + types.list().map(function(t) { return t.name; }).filter(function(n) { return NOT_API.indexOf(n) === -1; }).join(','), label: 'label' }
  };
  types.list().forEach(function(t) { out['connections:' + t.name] = { url: b + '/?type=' + t.name, label: 'label' }; });
  return out;
}

module.exports = {
  configure: configure,
  resolveConnection: store.resolve,
  router: routes.router,
  API: routes.API,
  catalog: require('./lib/catalog'),
  optionSources: optionSources,

  // The store, for a host's own screens or code.
  list: store.list,
  edit: store.edit,
  add: store.add,
  save: store.save,
  remove: store.remove,
  test: store.test,
  testUnsaved: store.testUnsaved,
  // DEFAULT: the types offered when `types` is not given — for a host that
  // offers those plus one that is off by default (types: DEFAULT.concat('google_drive_account')).
  types: { list: store.typesShown, get: types.get, add: types.add, DEFAULT: types.DEFAULT.slice() },
  ConnectionInfo: store.ConnectionInfo,

  // Where a Slack message can go, across every saved Slack connection: each
  // bot's channels and each webhook (lib/slackChannels.js). `functions` are
  // screen functions an app registers with @xeplr/actions (a channel box).
  slackChannels: require('./lib/slackChannels'),
  // A saved connection picked by its name, for a screen's connection box
  // (lib/connectionChoices.js): `functions({ name, types, fill })`, `pick`.
  connectionChoices: require('./lib/connectionChoices'),

  // "Sign in with …": the providers' addresses (`endpoint`), for a test to
  // point at a local stand-in — as a type's own `endpoint`. Never set in production.
  signInProviders: browserSignIn.PROVIDERS,

  // Saved logins are sealed with it: a host spreads this into env.required.js.
  requiredEnv: ['ENCRYPTION_KEY'],
  migrationsDir: path.join(__dirname, 'migrations'),
  authMigrationsDir: path.join(__dirname, 'migrations-auth')
};
