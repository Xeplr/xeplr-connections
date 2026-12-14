// "Sign in with Google" for a connection (lib/browserSignIn.js), against a
// local Google stand-in for the token address — the whole flow through the
// REAL router: start → the provider's page → the return page → its ticket →
// the store opening it into the account. No database: nothing here reads one.
var test = require('node:test');
var assert = require('node:assert/strict');
var http = require('node:http');
var crypto = require('node:crypto');
var express = require('express');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'test-key-for-browser-sign-in-0123456789';

var connections = require('../index');
var store = require('../lib/store');
var fields = require('../lib/types/fields');
var browserSignIn = require('../lib/browserSignIn');
var drive = require('../lib/types/googleDriveAccount');

var google = browserSignIn.PROVIDERS.google;
var REAL = Object.assign({}, google.endpoint);

function b64url(s) { return Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

/** The token address: checks the code, the client and the PKCE verifier. opts: { status, body, scope } */
function googleStandIn(opts) {
  var o = opts || {};
  var codes = {};   // code → challenge it was given for
  var seen = [];
  var server = http.createServer(function(req, res) {
    var chunks = [];
    req.on('data', function(c) { chunks.push(c); });
    req.on('end', function() {
      var form = new URLSearchParams(Buffer.concat(chunks).toString());
      seen.push(form);
      res.setHeader('content-type', 'application/json');
      if (o.status) { res.statusCode = o.status; return res.end(JSON.stringify(o.body || { error: 'invalid_grant', error_description: 'Bad Request' })); }
      var want = codes[form.get('code')];
      var challenge = crypto.createHash('sha256').update(form.get('code_verifier') || '').digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      var ok = want && want === challenge && form.get('grant_type') === 'authorization_code' &&
        form.get('client_id') === 'client-1' && form.get('client_secret') === 'secret-1' &&
        form.get('redirect_uri') === 'http://app.test/api/connections/sign-in/return';
      if (!ok) { res.statusCode = 400; return res.end('{"error":"invalid_grant"}'); }
      var body = o.body || {
        access_token: 'at', expires_in: 3599, refresh_token: 'refresh-asha', token_type: 'Bearer',
        scope: o.scope || 'openid https://www.googleapis.com/auth/userinfo.email ' + drive.FILE_SCOPE,
        id_token: 'x.' + b64url(JSON.stringify({ email: 'asha@gmail.com', email_verified: true })) + '.sig'
      };
      res.end(JSON.stringify(body));
    });
  });
  return new Promise(function(resolve) {
    server.listen(0, '127.0.0.1', function() {
      google.endpoint.token = 'http://127.0.0.1:' + server.address().port + '/token';
      resolve({
        server: server, seen: seen,
        // What Google does on its page: a code for the challenge it was sent.
        codeFor: function(url) { var c = 'code-' + Object.keys(codes).length; codes[c] = new URL(url).searchParams.get('code_challenge'); return c; },
        close: function() { server.close(); google.endpoint.token = REAL.token; }
      });
    });
  });
}

function setUp(signIn) {
  connections.configure({
    types: ['s3', 'google_drive_account'],
    signIn: signIn === undefined ? { returnUrl: 'http://app.test/api/connections/sign-in/return', google: { clientId: 'client-1', clientSecret: 'secret-1' } } : signIn
  });
}

/** The real router on a port, signed in as `user` (requireApi lets everything through). */
function app(user) {
  var a = express();
  a.use(express.json());
  a.use(function(req, res, next) { req.user = { id: user || 'user-1' }; next(); });
  a.use('/api/connections', connections.router({ requireApi: function() { return function(req, res, next) { next(); }; } }));
  a.use(function(err, req, res, next) { res.status(err.status || 500).json({ message: err.message, code: err.code }); });
  return new Promise(function(resolve) {
    var s = a.listen(0, '127.0.0.1', function() { resolve({ url: 'http://127.0.0.1:' + s.address().port + '/api/connections', close: function() { s.close(); } }); });
  });
}

function startBody(extra) {
  return Object.assign({ connectionType: 'google_drive_account', field: 'account', nonce: 'nonce-1234567890abcdef' }, extra);
}

async function post(url, body, headers) {
  var res = await fetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json', origin: 'http://app.test' }, headers), body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

/** The data the return page hands its script. */
function pageData(html) {
  var m = /var d=(\{.*?\}),m=document/.exec(html);
  assert.ok(m, 'the page carries its answer');
  return JSON.parse(m[1]);
}

test('not offered until the app sets up Google; then offered with its sign-in field', function() {
  setUp(null);
  assert.deepEqual(store.typesShown().map(function(t) { return t.name; }), ['s3']);
  setUp();
  var t = store.typesShown().filter(function(x) { return x.name === 'google_drive_account'; })[0];
  assert.ok(t);
  assert.deepEqual(t.fields[0], { name: 'account', label: 'Google account', kind: 'signIn', required: true, help: t.fields[0].help, provider: 'google' });
  assert.equal(t.fields[0].scopes, undefined, 'the scopes stay on the server');
  assert.throws(function() { connections.configure({ signIn: { google: { clientId: 'a', clientSecret: 'b' } } }); }, /returnUrl/);
  assert.throws(function() { connections.configure({ signIn: { returnUrl: 'http://a/b', google: { clientId: 'a' } } }); }, /clientId and clientSecret/);
});

test('the whole sign-in: start → Google → the return page → a ticket → saved as the account', async function() {
  setUp();
  var g = await googleStandIn();
  var s = await app('user-1');
  try {
    var started = await post(s.url + '/sign-in/start', startBody());
    assert.equal(started.status, 200, JSON.stringify(started.body));
    var url = new URL(started.body.url);
    assert.equal(url.origin + url.pathname, REAL.authorize);
    var q = url.searchParams;
    assert.equal(q.get('client_id'), 'client-1');
    assert.equal(q.get('redirect_uri'), 'http://app.test/api/connections/sign-in/return');
    assert.equal(q.get('response_type'), 'code');
    assert.equal(q.get('scope'), 'openid email ' + drive.FILE_SCOPE);
    assert.equal(q.get('access_type'), 'offline');
    assert.match(q.get('prompt'), /consent/);
    assert.equal(q.get('code_challenge_method'), 'S256');
    assert.ok(q.get('state').length > 40);
    assert.equal(q.get('state').indexOf('user-1'), -1, 'the state is sealed');

    var code = g.codeFor(started.body.url);
    var back = await fetch(s.url + '/sign-in/return?code=' + code + '&state=' + encodeURIComponent(q.get('state')));
    assert.equal(back.status, 200);
    assert.match(back.headers.get('content-type'), /text\/html/);
    assert.equal(back.headers.get('cache-control'), 'no-store');
    var csp = back.headers.get('content-security-policy');
    assert.match(csp, /script-src 'nonce-[A-Za-z0-9_-]+'/);
    var html = await back.text();
    assert.ok(html.indexOf('<script nonce="' + /nonce-([A-Za-z0-9_-]+)/.exec(csp)[1] + '">') > 0, 'the script carries the header\'s nonce');
    var d = pageData(html);
    assert.equal(d.origin, 'http://app.test');
    assert.equal(d.message.type, 'xeplr-sign-in');
    assert.equal(d.message.nonce, 'nonce-1234567890abcdef');
    assert.equal(d.message.email, 'asha@gmail.com');
    assert.equal(html.indexOf('refresh-asha'), -1, 'the refresh token never reaches the browser');

    // The form's ticket, saved: the store opens it into the account.
    var c = await store.checked({ label: 'My Drive', connectionType: 'google_drive_account', values: { account: d.message.ticket, folderName: ' Interview recordings ' } }, null, 'user-1');
    assert.equal(c.login.account.email, 'asha@gmail.com');
    assert.equal(c.login.account.refreshToken, 'refresh-asha');
    assert.equal(c.login.account.provider, 'google');
    assert.equal(c.login.folderName, 'Interview recordings');
    assert.equal(drive.summary(c.login), 'asha@gmail.com · My Drive/Interview recordings');

    // Someone else's form cannot use it; nor can another type or field.
    await assert.rejects(store.checked({ label: 'x', connectionType: 'google_drive_account', values: { account: d.message.ticket } }, null, 'user-2'), /not made for this/);
    await assert.rejects(browserSignIn.open(d.message.ticket, 'google_drive_account', 'other', 'user-1'), /not made for this/);
    await assert.rejects(store.checked({ label: 'x', connectionType: 'google_drive_account', values: { account: d.message.ticket.slice(0, -4) + 'AAAA' } }, null, 'user-1'), /run out/);
    await assert.rejects(store.checked({ label: 'x', connectionType: 'google_drive_account', values: {} }, null, 'user-1'), /Google account is needed/);

    // What a step gets: the app's client added, nothing else of the login.
    var conn = drive.toConnection(c.login);
    assert.deepEqual(conn, { account: { refreshToken: 'refresh-asha', clientId: 'client-1', clientSecret: 'secret-1', tokenUrl: google.endpoint.token, email: 'asha@gmail.com' }, folderName: 'Interview recordings' });
  } finally { s.close(); g.close(); }
});

test('an edit shows whose sign-in it is, never the token; left alone, it is kept', function() {
  var account = { provider: 'google', email: 'asha@gmail.com', refreshToken: 'refresh-asha', scope: drive.FILE_SCOPE };
  var form = fields.formValues(drive.fields, { account: account, folderName: 'Uploads' });
  assert.deepEqual(form, { values: { folderName: 'Uploads' }, secretsSet: ['account'], signedIn: { account: 'asha@gmail.com' } });
  var built = fields.build(drive.fields, { account: '', folderName: 'New' }, { account: account });
  assert.deepEqual(built.login, { account: account, folderName: 'New' });
  assert.deepEqual(fields.problems(drive.fields, {}, []), { account: 'Google account is needed.' });
  assert.deepEqual(fields.problems(drive.fields, {}, ['account']), {});
});

test('start refuses: another type, a field that is not a sign-in, no nonce, a form elsewhere, Google not set up', async function() {
  setUp();
  var s = await app();
  try {
    assert.equal((await post(s.url + '/sign-in/start', startBody({ connectionType: 's3' }))).body.code, 'SIGN_IN_UNKNOWN');
    assert.equal((await post(s.url + '/sign-in/start', startBody({ connectionType: 'database' }))).body.code, 'CONNECTION_TYPE_UNKNOWN');
    assert.equal((await post(s.url + '/sign-in/start', startBody({ field: 'folderName' }))).body.code, 'SIGN_IN_UNKNOWN');
    assert.equal((await post(s.url + '/sign-in/start', startBody({ nonce: 'short' }))).body.code, 'SIGN_IN_NONCE');
    var away = await post(s.url + '/sign-in/start', startBody(), { origin: 'http://evil.test' });
    assert.equal(away.status, 403);
    assert.equal(away.body.code, 'SIGN_IN_ORIGIN');
    // An origin the app names too.
    connections.configure({ types: ['google_drive_account'], signIn: { returnUrl: 'http://api.test/r/sign-in/return', origins: ['http://app.test/'], google: { clientId: 'c', clientSecret: 's' } } });
    assert.equal((await post(s.url + '/sign-in/start', startBody())).status, 200);
    // No Origin header (a server-side call): the return address's own.
    var noOrigin = await browserSignIn.start(drive, startBody(), { by: 'u' });
    assert.match(noOrigin.url, /^https:\/\/accounts\.google\.com\//);
    setUp(null);
    connections.configure({ types: ['google_drive_account'] });
    assert.equal((await post(s.url + '/sign-in/start', startBody())).body.code, 'CONNECTION_TYPE_UNKNOWN');
    assert.throws(function() { drive.toConnection({ account: {} }); }, /not set up/);
  } finally { s.close(); }
});

async function returned(s, g, extra) {
  var started = await post(s.url + '/sign-in/start', startBody());
  var state = new URL(started.body.url).searchParams.get('state');
  var qs = extra && extra.query !== undefined ? extra.query : 'code=' + g.codeFor(started.body.url) + '&state=' + encodeURIComponent(state);
  if (extra && extra.addState) qs += '&state=' + encodeURIComponent(state);
  var res = await fetch(s.url + '/sign-in/return?' + qs);
  return pageData(await res.text());
}

test('the return page says what went wrong, to the form that asked', async function() {
  setUp();
  var s = await app();
  var g = await googleStandIn();
  try {
    var d = await returned(s, g, { query: 'error=access_denied', addState: true });
    assert.match(d.message.error, /did not allow it/);
    assert.equal(d.message.nonce, 'nonce-1234567890abcdef');
    d = await returned(s, g, { query: 'state=forged' });
    assert.equal(d.message, null, 'a forged state posts nothing');
    assert.match(d.error, /too old, or did not start here/);
    d = await returned(s, g, { query: 'code=wrong', addState: true });
    assert.match(d.message.error, /Google refused the sign-in/);
  } finally { g.close(); }

  g = await googleStandIn({ scope: 'openid email' });
  try { assert.match((await returned(s, g)).message.error, /tick the box that lets this app see, edit, create and delete only the Google Drive files it uses/); } finally { g.close(); }
  g = await googleStandIn({ body: { access_token: 'a', id_token: 'x.' + b64url('{"email":"a@b"}') + '.y' } });
  try { assert.match((await returned(s, g)).message.error, /no lasting sign-in/); } finally { g.close(); }
  g = await googleStandIn({ body: { access_token: 'a', refresh_token: 'r' } });
  try { assert.match((await returned(s, g)).message.error, /did not say which account/); } finally { g.close(); }
  google.endpoint.token = 'http://127.0.0.1:1/token';
  try { assert.match((await returned(s, { codeFor: function() { return 'c'; } })).message.error, /did not answer/); } finally { google.endpoint.token = REAL.token; s.close(); }
});

test('Test: signs in and finds the folder (with an @xeplr/actions that can)', async function(t) {
  var driveUpload = require('@xeplr/actions').builtins.driveUpload || {};
  setUp();
  if (!driveUpload.FILE_SCOPE) {
    await assert.rejects(Promise.resolve().then(function() { return drive.test({ account: { refreshToken: 'r', email: 'a@b' } }); }), /too old/);
    return t.skip('this @xeplr/actions has no signed-in Drive yet');
  }
  var seen = [];
  var server = http.createServer(function(req, res) {
    var u = new URL(req.url, 'http://x');
    seen.push(req.method + ' ' + u.pathname);
    res.setHeader('content-type', 'application/json');
    if (u.pathname === '/token') return res.end('{"access_token":"tok","expires_in":3600}');
    if (req.method === 'GET') return res.end('{"files":[]}');
    res.end('{"id":"f1","name":"Interview recordings"}');
  });
  await new Promise(function(r) { server.listen(0, '127.0.0.1', r); });
  var base = 'http://127.0.0.1:' + server.address().port;
  google.endpoint.token = base + '/token';
  drive.endpoint.baseUrl = base;
  try {
    var said = await drive.test({ account: { refreshToken: 'refresh-asha', email: 'asha@gmail.com' }, folderName: 'Interview recordings' }, {}, {});
    assert.equal(said, 'Signed in as asha@gmail.com. Files are saved in "Interview recordings" in their My Drive (made just now).');
    assert.deepEqual(seen, ['POST /token', 'GET /drive/v3/files', 'POST /drive/v3/files']);
  } finally { server.close(); google.endpoint.token = REAL.token; drive.endpoint.baseUrl = null; }
});

test.after(function() { connections.configure(); });
