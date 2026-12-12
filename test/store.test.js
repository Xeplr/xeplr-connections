// The store and its routes against a real Postgres, over HTTP: each type saved
// sealed, its edit form without secrets, Test, tenancy, removing, and the
// login a step gets. Google's token and Sheets addresses, an API and a Shopify
// store are local HTTP servers — the sign-in really runs: a real RSA key signs
// the JWT and the token server checks the signature with its public half.
// Skipped, out loud, when there is no Postgres.

var { test, before, after } = require('node:test');
var assert = require('node:assert/strict');
var os = require('node:os');
var fs = require('node:fs');
var path = require('node:path');
var crypto = require('node:crypto');
var express = require('express');
var knexLib = require('knex');

var DB = 'xeplr_connections_test_' + process.pid;
var admin, knex, server, base, google, skip = null;
var connections, db, actions, keyFile, publicKey;
var issued = new Set();

var SHARED = 'https://docs.google.com/spreadsheets/d/SharedSheet1234567890abc/edit#gid=0';
var NOT_SHARED = 'https://docs.google.com/spreadsheets/d/PrivateSheet1234567890abc/edit';

function b64urlJson(part) { return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')); }

// Google, as far as a key and a sheet go: a token for a correctly signed JWT,
// and a sheet only for a token it issued.
function googleServer() {
  var app = express();
  app.use(express.urlencoded({ extended: false }));
  app.post('/token', function(req, res) {
    var parts = String(req.body.assertion || '').split('.');
    var good = parts.length === 3 && crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), publicKey, Buffer.from(parts[2], 'base64url'));
    var claims = good ? b64urlJson(parts[1]) : {};
    if (!good || claims.iss !== keyFile.client_email || claims.scope !== 'https://www.googleapis.com/auth/spreadsheets.readonly') {
      return res.status(400).json({ error: 'invalid_grant' });
    }
    var token = 'ya29.' + crypto.randomBytes(8).toString('hex');
    issued.add(token);
    res.json({ access_token: token, expires_in: 3600, token_type: 'Bearer' });
  });
  app.get('/v4/spreadsheets/:id', function(req, res) {
    var token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (!issued.has(token)) return res.status(401).json({ error: { code: 401 } });
    if (req.params.id === 'SharedSheet1234567890abc') return res.json({ properties: { title: 'Sales 2026' } });
    if (req.params.id === 'PrivateSheet1234567890abc') return res.status(403).json({ error: { code: 403 } });
    res.status(404).json({ error: { code: 404 } });
  });
  // Another system's API, wanting one token.
  app.get('/api/me', function(req, res) {
    if (req.headers.authorization !== 'Bearer right-token') return res.status(401).json({ error: 'no' });
    res.json({ me: 'ok' });
  });
  // A Shopify store with an app installed (client credentials).
  app.post('/admin/oauth/access_token', express.json(), function(req, res) {
    if (req.body.client_id !== 'shop-app' || req.body.client_secret !== 'shop-secret') return res.status(401).json({ error: 'invalid_client' });
    res.json({ access_token: 'shpat_x', expires_in: 86399 });
  });
  app.post('/admin/api/:version/graphql.json', function(req, res) {
    if (req.headers['x-shopify-access-token'] !== 'shpat_x') return res.status(401).json({ errors: 'no' });
    res.json({ data: { shop: { name: 'Acme Store' }, currentAppInstallation: { accessScopes: [{ handle: 'read_reports' }] } } });
  });
  // Meta's Graph API, as far as a system user's token goes: who it is, its
  // permissions, and its ad accounts over two pages (paging.next is a whole
  // address on the same host, as Meta sends it).
  var META = { 'EAAgood': ['ads_read'], 'EAAnoads': ['public_profile'], 'EAAnoaccounts': ['ads_read'] };
  function metaToken(req, res) {
    var token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (!META[token]) { res.status(400).json({ error: { message: 'Invalid OAuth access token.', type: 'OAuthException', code: 190 } }); return null; }
    return token;
  }
  app.get('/v26.0/me', function(req, res) {
    if (metaToken(req, res)) res.json({ id: '6100', name: 'xeplr reader' });
  });
  app.get('/v26.0/me/permissions', function(req, res) {
    var token = metaToken(req, res);
    if (token) res.json({ data: META[token].map(function(p) { return { permission: p, status: 'granted' }; }).concat([{ permission: 'ads_management', status: 'declined' }]) });
  });
  app.get('/v26.0/me/adaccounts', function(req, res) {
    var token = metaToken(req, res);
    if (!token) return;
    if (token === 'EAAnoaccounts') return res.json({ data: [] });
    if (req.query.after !== 'p2') {
      return res.json({ data: [{ id: 'act_111', account_id: '111', name: 'Acme India', currency: 'INR', timezone_name: 'Asia/Kolkata', account_status: 1 },
        { id: 'act_222', account_id: '222', name: 'Acme US', currency: 'USD', timezone_name: 'America/New_York', account_status: 2 }],
        paging: { cursors: { after: 'p2' }, next: global.googleBase + '/v26.0/me/adaccounts?after=p2&limit=200' } });
    }
    res.json({ data: [{ id: 'act_333', account_id: '333', name: 'Acme UK', currency: 'GBP', timezone_name: 'Europe/London', account_status: 1 },
      { id: 'act_444', account_id: '444', name: 'Acme EU', currency: 'EUR', timezone_name: 'Europe/Berlin', account_status: 101 }], paging: { cursors: {} } });
  });
  return new Promise(function(resolve) { var s = app.listen(0, '127.0.0.1', function() { resolve(s); }); });
}

async function call(method, url, body, company) {
  var res = await fetch(base + url, {
    method: method,
    headers: { 'content-type': 'application/json', 'x-company-id': company || 'acme' },
    body: body ? JSON.stringify(body) : undefined
  });
  var json = await res.json().catch(function() { return null; });
  return { status: res.status, body: json };
}

before(async function() {
  admin = knexLib({ client: 'pg', connection: { database: 'postgres' } });
  try { await admin.raw('SELECT 1'); } catch (err) { skip = 'no Postgres available (' + err.message + ')'; return; }
  await admin.raw('DROP DATABASE IF EXISTS ??', [DB]);
  await admin.raw('CREATE DATABASE ??', [DB]);
  knex = knexLib({ client: 'pg', connection: { database: DB, user: os.userInfo().username } });
  await knex.raw(fs.readFileSync(path.join(__dirname, '../migrations/connections_0001_connection_info.sql'), 'utf8'));
  // Twice: a re-run (or BI's own table) changes nothing.
  await knex.raw(fs.readFileSync(path.join(__dirname, '../migrations/connections_0001_connection_info.sql'), 'utf8'));

  process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
  db = require('@xeplr/db');
  db.bindModels(knex);
  db.registerMTs({ l1: { name: 'companyId', header: 'x-company-id' } });
  actions = require('@xeplr/actions');
  connections = require('..');
  connections.configure({ inUse: async function(id) { return id === global.__inUse ? ['the job "Nightly"'] : []; } });

  google = await googleServer();
  var g = 'http://127.0.0.1:' + google.address().port;
  require('../lib/types/googleSheets').endpoint.baseUrl = g + '/v4';
  require('../lib/types/shopify').endpoint.origin = function() { return g; };
  require('../lib/types/metaAds').endpoint.origin = g;
  var pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  publicKey = pair.publicKey;
  keyFile = { type: 'service_account', project_id: 'acme-data', client_email: 'reader@acme-data.iam.gserviceaccount.com',
    private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: g + '/token' };

  var app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(function(req, res, next) { db.runWithMt({ mtId1: req.headers['x-company-id'] }, next); });
  app.use('/connections', connections.router({ requireApi: function() { return function(req, res, next) { next(); }; } }));
  app.use(function(err, req, res, next) { res.status(err.status || 500).json({ message: err.message, code: err.code }); });
  await new Promise(function(r) { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
  global.googleBase = g;
});

after(async function() {
  if (server) server.close();
  if (google) google.close();
  if (knex) await knex.destroy();
  if (admin && !skip) await admin.raw('DROP DATABASE IF EXISTS ??', [DB]);
  if (admin) await admin.destroy();
});

test('the types a form draws: seven by default, fields only — no functions', async function(t) {
  if (skip) return t.skip(skip);
  var r = await call('GET', '/connections/types');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.dataArray.map(function(x) { return x.name; }), ['database', 'api', 's3', 'shopify', 'google_sheets', 'meta_ads', 'sftp']);
  var sheets = r.body.dataArray[4];
  assert.equal(sheets.label, 'Google Sheets');
  assert.deepEqual(sheets.fields.map(function(f) { return f.name + ':' + f.kind; }), ['key:file', 'testSheet:text']);
  assert.match(sheets.fields[0].help, /Service accounts → Keys → Add key → JSON/);
  assert.ok(!/function/.test(JSON.stringify(r.body)));
});

test('Google Sheets: the key file in, the address to share with out — and the key sealed', async function(t) {
  if (skip) return t.skip(skip);
  var r = await call('POST', '/connections', { label: 'Sales sheets', connectionType: 'google_sheets', values: { key: JSON.stringify(keyFile), testSheet: SHARED } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.typeLabel, 'Google Sheets');
  assert.equal(r.body.summary, keyFile.client_email);
  assert.equal(r.body.hint, 'Share each sheet with ' + keyFile.client_email + ' (Viewer is enough).');
  var row = await knex('connection_info').where({ id: r.body.id }).first();
  assert.equal(row.connectionType, 'google_sheets');
  assert.equal(row.mtId1, 'acme');
  assert.ok(!/PRIVATE KEY|client_email/.test(JSON.stringify(row)), 'nothing of the key in the clear');
  global.sheetsId = r.body.id;
});

test('a file that is not a key is refused, saying where the right one is', async function(t) {
  if (skip) return t.skip(skip);
  var r = await call('POST', '/connections', { label: 'Wrong', connectionType: 'google_sheets', values: { key: '{"hello":1}' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'KEY_INVALID');
  assert.match(r.body.message, /Keys → Add key → JSON/);
});

test('Test signs in with the key and reads the sheet; a sheet not shared says who to share it with', async function(t) {
  if (skip) return t.skip(skip);
  var r = await call('POST', '/connections/' + global.sheetsId + '/test');
  assert.deepEqual(r.body, { ok: true, message: 'Signed in as ' + keyFile.client_email + ' and can read "Sales 2026".' });
  var row = await knex('connection_info').where({ id: global.sheetsId }).first();
  assert.equal(row.status, 'ok');
  assert.ok(row.lastChecked);

  var unsaved = await call('POST', '/connections/test', { connectionType: 'google_sheets', values: { key: JSON.stringify(keyFile), testSheet: NOT_SHARED } });
  assert.equal(unsaved.body.ok, false);
  assert.match(unsaved.body.message, /not shared with it\. Open the sheet → Share → add reader@acme-data\.iam\.gserviceaccount\.com as Viewer/);

  var noSheet = await call('POST', '/connections/test', { connectionType: 'google_sheets', values: { key: JSON.stringify(keyFile) } });
  assert.deepEqual(noSheet.body, { ok: true, message: 'Signed in as ' + keyFile.client_email + '. Share each sheet with ' + keyFile.client_email + ' (Viewer is enough).' });

  // A key Google does not know (another private key, same address): refused at sign-in.
  var other = Object.assign({}, keyFile, { private_key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  var bad = await call('POST', '/connections/test', { connectionType: 'google_sheets', values: { key: JSON.stringify(other) } });
  assert.equal(bad.body.ok, false);
  assert.match(bad.body.message, /^Google refused the key/);
});

test('a step gets the login only when it runs: the saved id becomes a signed-in Sheets connection', async function(t) {
  if (skip) return t.skip(skip);
  var input = await db.runWithMt({ mtId1: 'acme' }, function() {
    return actions.resolveConnections({ connectionInfoId: global.sheetsId, spreadsheet: SHARED }, connections.resolveConnection, 'Step read');
  });
  assert.equal(input.connectionInfoId, undefined);
  assert.equal(input.connection.baseUrl, global.googleBase + '/v4');
  assert.equal(input.connection.auth.type, 'serviceAccount');
  assert.equal(input.connection.auth.key.client_email, keyFile.client_email);
  // …and it works: the same call the Sheets reader makes.
  var res = await actions.runAction(actions.builtins.httpRequest, { connection: input.connection, method: 'GET', path: '/spreadsheets/SharedSheet1234567890abc', failOnError: false, retries: 0 });
  assert.equal(res.output.body.properties.title, 'Sales 2026');
});

test('another company never sees it, tests it or uses it', async function(t) {
  if (skip) return t.skip(skip);
  var list = await call('GET', '/connections', null, 'globex');
  assert.deepEqual(list.body.dataArray, []);
  assert.equal((await call('GET', '/connections/' + global.sheetsId, null, 'globex')).status, 404);
  assert.equal((await call('POST', '/connections/' + global.sheetsId + '/test', null, 'globex')).status, 404);
  var got = await db.runWithMt({ mtId1: 'globex' }, function() { return connections.resolveConnection(global.sheetsId); });
  assert.equal(got, null);
  await assert.rejects(db.runWithMt({ mtId1: 'globex' }, function() {
    return actions.resolveConnections({ connectionInfoId: global.sheetsId }, connections.resolveConnection);
  }), /could not be resolved/);
});

test('the edit form: no secret comes back; an empty secret keeps the saved one', async function(t) {
  if (skip) return t.skip(skip);
  var form = await call('GET', '/connections/' + global.sheetsId);
  assert.deepEqual(form.body.values, { testSheet: SHARED });
  assert.deepEqual(form.body.secretsSet, ['key']);
  assert.ok(!/PRIVATE KEY/.test(JSON.stringify(form.body)));
  var saved = await call('PATCH', '/connections/' + global.sheetsId, { label: 'Sales sheets 2026', values: { key: '', testSheet: SHARED } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.label, 'Sales sheets 2026');
  assert.equal(saved.body.status, null, 'a changed connection has not been tried');
  var again = await call('POST', '/connections/' + global.sheetsId + '/test');
  assert.equal(again.body.ok, true, again.body.message);
  var typeChange = await call('PATCH', '/connections/' + global.sheetsId, { label: 'x', connectionType: 'api', values: {} });
  assert.equal(typeChange.body.code, 'CONNECTION_TYPE_FIXED');
});

test('a database server: saved, its edit form, Test connects for real, and a step gets { dbType, connection }', async function(t) {
  if (skip) return t.skip(skip);
  var r = await call('POST', '/connections', { label: 'Local Postgres', connectionType: 'database', values: { dbType: 'postgres', host: 'localhost', user: os.userInfo().username, database: DB } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.summary, 'PostgreSQL · ' + os.userInfo().username + '@localhost:5432/' + DB);
  assert.equal(r.body.dbType, 'postgres');
  var tried = await call('POST', '/connections/' + r.body.id + '/test');
  assert.deepEqual(tried.body, { ok: true, message: 'Connected to PostgreSQL at localhost' });
  var form = await call('GET', '/connections/' + r.body.id);
  assert.deepEqual(form.body.values, { dbType: 'postgres', host: 'localhost', port: 5432, user: os.userInfo().username, database: DB });

  var input = await db.runWithMt({ mtId1: 'acme' }, function() {
    return actions.resolveConnections({ sourceConnectionInfoId: r.body.id, sourceDatabase: 'postgres' }, connections.resolveConnection);
  });
  assert.equal(input.sourceDbType, 'postgres');
  assert.equal(input.sourceConnection.database, 'postgres', 'the step\'s own database wins');
  assert.equal(input.sourceConnection.host, 'localhost');

  var wrong = await call('POST', '/connections/test', { connectionType: 'database', values: { dbType: 'postgres', host: 'localhost', port: 1, user: 'x' } });
  assert.equal(wrong.body.ok, false);
  var duck = await call('POST', '/connections', { label: 'Duck', connectionType: 'database', values: { dbType: 'duckdb', host: 'x', user: 'x' } });
  assert.equal(duck.status, 400);
  global.dbId = r.body.id;
});

test('an API: the chosen sign-in only, checked; Test says when the sign-in is refused', async function(t) {
  if (skip) return t.skip(skip);
  var values = { baseUrl: global.googleBase + '/api/', 'auth.type': 'bearer', 'auth.token': 'wrong-token', 'auth.username': 'ignored', testPath: '/me' };
  var wrong = await call('POST', '/connections/test', { connectionType: 'api', values: values });
  assert.deepEqual(wrong.body, { ok: false, message: 'The API refused the sign-in (401).' });
  var r = await call('POST', '/connections', { label: 'Bank API', connectionType: 'api', values: Object.assign({}, values, { 'auth.token': 'right-token' }) });
  assert.equal(r.body.summary, global.googleBase + '/api · Token');
  var tried = await call('POST', '/connections/' + r.body.id + '/test');
  assert.equal(tried.body.ok, true, tried.body.message);
  var login = await db.runWithMt({ mtId1: 'acme' }, function() { return connections.resolveConnection(r.body.id); });
  assert.deepEqual(login, { baseUrl: global.googleBase + '/api', auth: { type: 'bearer', token: 'right-token' }, testPath: '/me' });
  var missing = await call('POST', '/connections', { label: 'No key', connectionType: 'api', values: { baseUrl: 'https://x.example', 'auth.type': 'apiKey', 'auth.name': 'X-Key' } });
  assert.deepEqual(missing.body, { message: 'Key is needed.', code: 'FIELD_REQUIRED' });
  var notUrl = await call('POST', '/connections', { label: 'Bad', connectionType: 'api', values: { baseUrl: 'ftp://x' } });
  assert.match(notUrl.body.message, /starts with https:\/\//);
});

test('Shopify: the shop typed short, the app signs in, Test names the store', async function(t) {
  if (skip) return t.skip(skip);
  var r = await call('POST', '/connections', { label: 'Acme shop', connectionType: 'shopify', values: { shop: 'Acme', signIn: 'app', clientId: 'shop-app', clientSecret: 'shop-secret' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.summary, 'acme.myshopify.com');
  var tried = await call('POST', '/connections/' + r.body.id + '/test');
  assert.deepEqual(tried.body, { ok: true, message: 'Connected to Acme Store' });
  var form = await call('GET', '/connections/' + r.body.id);
  assert.deepEqual(form.body.values, { shop: 'acme.myshopify.com', clientId: 'shop-app', signIn: 'app' });
  assert.deepEqual(form.body.secretsSet, ['clientSecret']);
  var bad = await call('POST', '/connections', { label: 'Bad shop', connectionType: 'shopify', values: { shop: 'acme.com', signIn: 'token', accessToken: 'x' } });
  assert.equal(bad.body.code, 'SHOP_INVALID');
});

test('Meta Ads: the token saved sealed, Test names who and the ad accounts, refusals in plain words', async function(t) {
  if (skip) return t.skip(skip);
  var r = await call('POST', '/connections', { label: 'Acme ads', connectionType: 'meta_ads', values: { token: ' Bearer EAAgood ' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.summary, 'Graph API v26.0');
  var tried = await call('POST', '/connections/' + r.body.id + '/test');
  assert.deepEqual(tried.body, { ok: true, message: 'Connected as xeplr reader: 4 ad accounts (Acme India, Acme US, Acme UK, …)' });
  var form = await call('GET', '/connections/' + r.body.id);
  assert.deepEqual(form.body.values, {});
  assert.deepEqual(form.body.secretsSet, ['token']);
  var row = await knex('connection_info').where({ id: r.body.id }).first();
  assert.equal(row.encryptedConnectionInfo.indexOf('EAAgood'), -1, 'sealed');
  var login = await db.runWithMt({ mtId1: 'acme' }, function() { return connections.resolveConnection(r.body.id); });
  assert.deepEqual(login, { baseUrl: global.googleBase + '/v26.0', auth: { type: 'bearer', token: 'EAAgood' } });

  var meta = require('../lib/types/metaAds');
  var accounts = await meta.adAccounts({ token: 'EAAgood' });
  assert.deepEqual(accounts.map(function(a) { return a.id + ' ' + a.currency + ' ' + a.status; }),
    ['act_111 INR active', 'act_222 USD disabled', 'act_333 GBP active', 'act_444 EUR closed']);
  assert.equal(accounts[0].accountId, '111');
  assert.equal(accounts[0].timezone, 'Asia/Kolkata');

  var expired = await call('POST', '/connections/test', { connectionType: 'meta_ads', values: { token: 'EAAold' } });
  assert.equal(expired.body.ok, false);
  assert.match(expired.body.message, /Meta refused the token: Invalid OAuth access token\. Generate a new one/);
  var noAds = await call('POST', '/connections/test', { connectionType: 'meta_ads', values: { token: 'EAAnoads' } });
  assert.match(noAds.body.message, /Signed in as xeplr reader, but the token cannot read ads\. .*ads_read/);
  var none = await call('POST', '/connections/test', { connectionType: 'meta_ads', values: { token: 'EAAnoaccounts' } });
  assert.match(none.body.message, /sees no ad accounts\. .*Assign assets/);
  var spaced = await call('POST', '/connections', { label: 'Broken ads', connectionType: 'meta_ads', values: { token: 'EAA part two' } });
  assert.equal(spaced.body.code, 'TOKEN_INVALID');
  var empty = await call('POST', '/connections', { label: 'Empty ads', connectionType: 'meta_ads', values: {} });
  assert.equal(empty.body.code, 'FIELD_REQUIRED');
});

test('lists by type, names unique, unknown and switched-off types refused', async function(t) {
  if (skip) return t.skip(skip);
  var apis = await call('GET', '/connections?type=api,shopify');
  assert.deepEqual(apis.body.dataArray.map(function(c) { return c.label; }), ['Acme shop', 'Bank API']);
  assert.equal(apis.body.dataArray[0].name, 'Acme shop', 'name too, for dropdowns');
  var dup = await call('POST', '/connections', { label: 'bank api', connectionType: 'api', values: { baseUrl: 'https://x.example' } });
  assert.equal(dup.status, 409);
  var folder = await call('POST', '/connections', { label: 'Folder', connectionType: 'directory', values: { path: '/tmp' } });
  assert.equal(folder.body.code, 'CONNECTION_TYPE_UNKNOWN');
  var noName = await call('POST', '/connections', { connectionType: 'api', values: {} });
  assert.equal(noName.body.code, 'LABEL_REQUIRED');
});

test('removing: refused while something uses it; then gone from lists and from steps', async function(t) {
  if (skip) return t.skip(skip);
  global.__inUse = global.dbId;
  var refused = await call('DELETE', '/connections/' + global.dbId);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /Local Postgres is used by the job "Nightly"/);
  global.__inUse = null;
  var gone = await call('DELETE', '/connections/' + global.dbId);
  assert.equal(gone.status, 200);
  var list = await call('GET', '/connections?type=database');
  assert.deepEqual(list.body.dataArray, []);
  var row = await knex('connection_info').where({ id: global.dbId }).first();
  assert.equal(row.isActive, false, 'kept, so rows naming it keep a valid id');
  assert.equal(await db.runWithMt({ mtId1: 'acme' }, function() { return connections.resolveConnection(global.dbId); }), null);
});

test('the host\'s guard sees every login before it is saved, tried or used', async function(t) {
  if (skip) return t.skip(skip);
  var seen = [];
  connections.configure({ guard: async function(info) {
    seen.push(info.purpose + ':' + info.type);
    if (info.login.host === '10.0.0.5') { var e = new Error('That server is ours: ask the Super Admin.'); e.status = 403; throw e; }
  } });
  var values = { dbType: 'postgres', host: '10.0.0.5', user: 'x' };
  var tried = await call('POST', '/connections/test', { connectionType: 'database', values: values });
  assert.deepEqual(tried.body, { ok: false, message: 'That server is ours: ask the Super Admin.' });
  var saved = await call('POST', '/connections', { label: 'Ours', connectionType: 'database', values: values });
  assert.equal(saved.status, 403);
  await db.runWithMt({ mtId1: 'acme' }, function() { return connections.resolveConnection(global.sheetsId); });
  assert.deepEqual(seen, ['test:database', 'save:database', 'open:google_sheets']);
  connections.configure();
});

test('a row BI saved before this package (no summary kept) lists and is used as it is', async function(t) {
  if (skip) return t.skip(skip);
  var { encryptSplit } = require('@xeplr/utils/isomorphic/crypto');
  var sealed = await encryptSplit(JSON.stringify({ shop: 'old.myshopify.com', accessToken: 'shpat_old' }), process.env.ENCRYPTION_KEY);
  await knex('connection_info').insert({ id: 'bi-old-row', label: 'Old shop', connectionType: 'shopify', encryptedConnectionInfo: sealed.ciphertext,
    encryptionSalt: sealed.salt, encKeyId: 'env', isActive: true, mtId1: 'acme' });
  var list = await call('GET', '/connections?type=shopify');
  var old = list.body.dataArray.filter(function(c) { return c.id === 'bi-old-row'; })[0];
  assert.equal(old.summary, '');
  assert.equal(old.typeLabel, 'Shopify');
  var login = await db.runWithMt({ mtId1: 'acme' }, function() { return connections.resolveConnection('bi-old-row'); });
  assert.deepEqual(login.auth, { type: 'apiKey', in: 'header', name: 'X-Shopify-Access-Token', value: 'shpat_old' });
});

test('Slack: where a message can go — every bot\'s channels and every webhook, this company\'s only', async function(t) {
  if (skip) return t.skip(skip);
  var http = require('node:http');
  var asked = 0;
  var slackApi = http.createServer(function(req, res) {
    var body = '';
    req.on('data', function(c) { body += c; });
    req.on('end', function() {
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url === '/auth.test') return res.end(JSON.stringify({ ok: true, team: 'Acme', user: 'notifier' }));
      if (req.url === '/conversations.list') {
        asked++;
        return res.end(JSON.stringify(req.headers.authorization === 'Bearer xoxb-good'
          ? { ok: true, channels: [{ id: 'C1', name: 'shipments' }, { id: 'C2', name: 'ops-alerts', is_private: true }] }
          : { ok: false, error: 'invalid_auth' }));
      }
      res.end(JSON.stringify({ ok: false, error: 'unknown_method' }));
    });
  });
  await new Promise(function(r) { slackApi.listen(0, '127.0.0.1', r); });
  var slackType = require('../lib/types/slack');
  slackType.endpoint.api = 'http://127.0.0.1:' + slackApi.address().port;
  connections.configure({ types: ['database', 'slack'] });
  var sc = connections.slackChannels;
  sc._cache.clear();
  try {
    var r = await call('POST', '/connections', { label: 'Shipping bot', connectionType: 'slack', values: { postsWith: 'bot', token: 'xoxb-good' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    var bot = r.body.id;
    r = await call('POST', '/connections', { label: 'Ops webhook', connectionType: 'slack', values: { postsWith: 'webhook', webhookUrl: 'https://hooks.slack.com/services/T1/B1/x' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    var hook = r.body.id;
    r = await call('POST', '/connections', { label: 'Old bot', connectionType: 'slack', values: { token: 'xoxb-bad' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // Another company's bot is never offered here.
    r = await call('POST', '/connections', { label: 'Their bot', connectionType: 'slack', values: { token: 'xoxb-good' } }, 'globex');
    assert.equal(r.status, 200, JSON.stringify(r.body));

    var found = await db.runWithMt({ mtId1: 'acme' }, function() { return sc.find(''); });
    assert.equal(found.connections, 3);
    assert.ok(found.channels.some(function(c) { return c.name === 'shipments' && c.connectionId === bot && !c.isPrivate; }));
    assert.ok(found.channels.some(function(c) { return c.name === 'ops-alerts' && c.isPrivate; }));
    assert.ok(found.channels.some(function(c) { return c.viaWebhook && c.connectionId === hook; }));
    assert.equal(found.channels.length, 3);
    assert.equal(found.problems.length, 1);
    assert.match(found.problems[0], /^Old bot: Slack does not accept this bot token/);
    assert.ok(!/xoxb-(good|bad)/.test(JSON.stringify(found)), 'no token goes back');

    var before = asked;
    var some = await db.runWithMt({ mtId1: 'acme' }, function() { return sc.find('#ship'); });
    assert.deepEqual(some.channels.map(function(c) { return c.name; }), ['shipments']);
    assert.equal(asked, before + 1, 'the good bot\'s list came from the minute\'s cache; only the refused one was asked again');

    var picked = await db.runWithMt({ mtId1: 'acme' }, function() { return sc.pick('#Shipments'); });
    assert.equal(picked.channelId, 'C1');
    assert.equal(picked.connectionId, bot);
    assert.equal((await db.runWithMt({ mtId1: 'acme' }, function() { return sc.pick('Ops webhook'); })).connectionId, hook);
    assert.equal((await db.runWithMt({ mtId1: 'acme' }, function() { return sc.pick('nowhere'); })).none, true);
    assert.equal(await sc.pick(''), null);

    var offered = await db.runWithMt({ mtId1: 'acme' }, function() { return sc.functions[0].execute({ query: { q: 's' } }); });
    assert.deepEqual(offered.map(function(o) { return o.label; }).sort(), ['#ops-alerts', '#shipments', 'Ops webhook']);
    var shipments = offered.find(function(o) { return o.label === '#shipments'; });
    assert.deepEqual(shipments.fill, { slackChannelId: 'C1', slackConnectionId: bot });
    assert.equal(shipments.sub, 'Shipping bot');
    assert.match(offered.find(function(o) { return o.label === 'Ops webhook'; }).sub, /^Webhook/);
    assert.equal(sc.functions[0].event, 'suggest');
  } finally {
    slackType.endpoint.api = null;
    slackApi.closeAllConnections();
    slackApi.close();
  }
});
