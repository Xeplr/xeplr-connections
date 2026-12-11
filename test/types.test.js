// The types that need no server to check: S3 and a folder on this machine,
// and what the field engine refuses. A real folder; no database.
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var fields = require('../lib/types/fields');
var s3 = require('../lib/types/s3');
var directory = require('../lib/types/directory');
var api = require('../lib/types/api');

function made(type, values) {
  var b = fields.build(type.fields, values);
  return { login: type.check(b.login, b.columns), columns: b.columns };
}

test('S3: bucket and region checked, the folder tidied, the key shown only as a hint', async function() {
  var c = made(s3, { bucket: 'Acme-Files', region: 'ap-south-1', prefix: '/backups/', accessKeyId: 'AKIAABCDEFGHWXYZ', secretAccessKey: 's' });
  assert.deepEqual(c.login, { bucket: 'acme-files', region: 'ap-south-1', prefix: 'backups', accessKeyId: 'AKIAABCDEFGHWXYZ', secretAccessKey: 's' });
  assert.equal(s3.summary(c.login), 's3://acme-files/backups · ap-south-1 · key AKIA…WXYZ');
  assert.equal(s3.toConnection(c.login), c.login);
  assert.match(await s3.test(), /first upload is the test/);
  assert.throws(function() { made(s3, { bucket: 'a', region: 'ap-south-1', accessKeyId: 'x', secretAccessKey: 'y' }); }, /3 to 63 lowercase/);
  assert.throws(function() { made(s3, { bucket: 'acme', region: 'mumbai', accessKeyId: 'x', secretAccessKey: 'y' }); }, /region/);
  assert.equal(s3.keyHint('short'), '…');
  assert.equal(s3.keyHint(''), '');
});

test('a folder: a whole path only; Test reads the real folder and says what is wrong', async function() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xeplr-conn-'));
  try {
    var c = made(directory, { path: dir + '/./' });
    assert.equal(c.login.path, path.normalize(dir + '/'));
    assert.equal(directory.summary(c.login), c.login.path);
    assert.equal(directory.toConnection(c.login), c.login);
    assert.match(await directory.test(c.login), /^The app can read /);
    fs.writeFileSync(path.join(dir, 'a.csv'), 'x');
    await assert.rejects(directory.test({ path: path.join(dir, 'a.csv') }), /is a file, not a folder/);
    await assert.rejects(directory.test({ path: path.join(dir, 'missing') }), /There is no folder at/);
    assert.throws(function() { made(directory, { path: 'data/exports' }); }, /whole path, from \//);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('fields: numbers, JSON and choices are checked by what they are', function() {
  assert.throws(function() { fields.build([{ name: 'port', label: 'Port', kind: 'number' }], { port: 'abc' }); }, /Port is a number/);
  assert.throws(function() { fields.build(api.fields, { baseUrl: 'https://x.example', headers: '{nope' }); }, /Extra headers \(JSON\) is not JSON/);
  assert.throws(function() { fields.build(api.fields, { baseUrl: 'https://x.example', 'auth.type': 'magic' }); }, /Sign in with must be one of: No sign-in, API key/);
  assert.throws(function() { made(api, { baseUrl: 'https://x.example', headers: '[1]' }); }, /Extra headers are an object/);
  assert.throws(function() { made(api, { baseUrl: 'https://x.example', 'auth.type': 'login', 'auth.url': '/l', 'auth.tokenPath': 't', 'auth.body': '"text"' }); }, /What to send is a JSON object/);
  var login = made(api, { baseUrl: 'https://x.example/', 'auth.type': 'login', 'auth.url': '/l', 'auth.tokenPath': 'data.token', 'auth.body': '{"u":"a"}', 'auth.lastsSeconds': '3600' }).login;
  assert.deepEqual(login.auth, { type: 'login', url: '/l', body: { u: 'a' }, bodyType: 'json', tokenPath: 'data.token', lastsSeconds: 3600 });
  var form = fields.formValues(api.fields, login, {});
  assert.equal(form.values['auth.body'], '{\n  "u": "a"\n}', 'JSON shown as text to edit');
});

test('problems: every field at once, for a form — a saved secret may stay empty', function() {
  var sheets = require('../lib/types/googleSheets');
  assert.deepEqual(fields.problems(sheets.fields, {}), { key: 'Key file is needed.' });
  assert.deepEqual(fields.problems(sheets.fields, {}, ['key']), {});
  var shopify = require('../lib/types/shopify');
  assert.deepEqual(fields.problems(shopify.fields, { signIn: 'token' }), { shop: 'Shop address is needed.', accessToken: 'Access token is needed.' });
  assert.deepEqual(fields.problems(api.fields, { baseUrl: 'https://x', headers: '{bad', 'auth.type': 'basic', 'auth.username': 'u' }),
    { 'auth.password': 'Password is needed.', headers: 'Extra headers (JSON) is not JSON: ' + (function() { try { JSON.parse('{bad'); } catch (e) { return e.message; } })() });
});

test('the field engine is exported on its own and requires nothing (it runs in the browser)', function() {
  var src = fs.readFileSync(path.join(__dirname, '../lib/types/fields.js'), 'utf8');
  assert.equal(/require\(/.test(src), false);
  assert.equal(require('../package.json').exports['./fields'], './lib/types/fields.js');
});

test('a help line never repeats "optional": the form already says it beside the name', function() {
  Object.values(require('../lib/types').BUILT_IN).forEach(function(t) {
    t.fields.forEach(function(f) { assert.ok(!/^optional/i.test(f.help || ''), t.name + '.' + f.name + ': ' + f.help); });
  });
});

test('a file field already read (a saved key, checked again by a host) is kept as it is', function() {
  var sheets = require('../lib/types/googleSheets');
  var key = { type: 'service_account', client_email: 'r@p.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----x' };
  assert.deepEqual(made(sheets, { key: key }).login.key, key);
  assert.deepEqual(made(sheets, { key: JSON.stringify(key) }).login.key, key, 'the file as text, as a form sends it');
});

test('Slack: a bot token (xoxb-) only, off unless an app lists it; the test asks Slack who it is', async function() {
  var http = require('node:http');
  var slack = require('../lib/types/slack');
  var types = require('../lib/types');
  assert.ok(!types.list().some(function(t) { return t.name === 'slack'; }), 'not offered unless an app lists it');
  assert.deepEqual(fields.problems(slack.fields, {}), { token: 'Bot token is needed.' });
  assert.throws(function() { made(slack, { token: 'xoxp-123' }); }, /starts with xoxb-/);
  var c = made(slack, { token: '  xoxb-1-2-abc ' });
  assert.deepEqual(c.login, { postsWith: 'bot', token: 'xoxb-1-2-abc' });
  assert.equal(slack.summary(c.login), 'Slack bot');

  // A real HTTP server answering auth.test as Slack does.
  var seen = [];
  var server = http.createServer(function(req, res) {
    seen.push({ url: req.url, auth: req.headers.authorization });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.headers.authorization === 'Bearer xoxb-1-2-abc'
      ? { ok: true, team: 'Acme', team_id: 'T1', user: 'notifier', bot_id: 'B1' }
      : { ok: false, error: 'invalid_auth' }));
  });
  await new Promise(function(r) { server.listen(0, '127.0.0.1', r); });
  slack.endpoint.api = 'http://127.0.0.1:' + server.address().port;
  try {
    assert.deepEqual(slack.toConnection(c.login), { postsWith: 'bot', token: 'xoxb-1-2-abc', endpoint: slack.endpoint.api });
    // A login saved before "Posts with" existed is a bot.
    assert.deepEqual(slack.toConnection({ token: 'xoxb-old' }), { postsWith: 'bot', token: 'xoxb-old', endpoint: slack.endpoint.api });
    assert.equal(await slack.test(c.login, {}, { timeoutMs: 5000 }), 'Connected to Acme as notifier');
    assert.equal(seen[0].url, '/auth.test');
    await assert.rejects(slack.test({ token: 'xoxb-wrong' }, {}, {}), /does not accept this bot token/);
  } finally {
    slack.endpoint.api = null;
    server.close();
  }
});

test('Slack: a webhook (one channel) — Slack\'s address only; the test sends an empty message Slack refuses, so nothing is posted', async function() {
  var http = require('node:http');
  var slack = require('../lib/types/slack');
  var url = 'https://hooks.slack.com/services/T1/B1/abc';
  assert.deepEqual(fields.problems(slack.fields, { postsWith: 'webhook' }), { webhookUrl: 'Webhook address is needed.' });
  assert.throws(function() { made(slack, { postsWith: 'webhook', webhookUrl: 'https://evil.example/services/x' }); }, /hooks\.slack\.com\/services/);
  var c = made(slack, { postsWith: 'webhook', webhookUrl: ' ' + url + ' ', token: 'xoxb-ignored' });
  assert.deepEqual(c.login, { postsWith: 'webhook', webhookUrl: url });
  assert.equal(slack.summary(c.login), 'Slack webhook (one channel)');
  assert.deepEqual(slack.toConnection(c.login), { postsWith: 'webhook', webhookUrl: url });

  // A real HTTP server answering as hooks.slack.com does: an empty message
  // is refused with no_text when the address is known.
  var seen = [];
  var server = http.createServer(function(req, res) {
    var body = '';
    req.on('data', function(d) { body += d; });
    req.on('end', function() {
      seen.push({ url: req.url, body: JSON.parse(body) });
      var known = req.url === '/services/T1/B1/abc';
      res.writeHead(known ? 400 : 404, { 'content-type': 'text/plain' });
      res.end(known ? 'no_text' : 'no_service');
    });
  });
  await new Promise(function(r) { server.listen(0, '127.0.0.1', r); });
  slack.endpoint.webhooks = 'http://127.0.0.1:' + server.address().port;
  try {
    assert.deepEqual(slack.toConnection(c.login), { postsWith: 'webhook', webhookUrl: slack.endpoint.webhooks + '/services/T1/B1/abc', origin: slack.endpoint.webhooks });
    assert.equal(await slack.test(c.login, {}, { timeoutMs: 5000 }), 'Slack knows this webhook address');
    assert.equal(seen[0].body.text, '', 'nothing a channel would show');
    await assert.rejects(slack.test({ postsWith: 'webhook', webhookUrl: 'https://hooks.slack.com/services/T1/B1/gone' }, {}, { timeoutMs: 5000 }), /no longer knows this webhook/);
  } finally {
    slack.endpoint.webhooks = null;
    server.close();
  }
});
