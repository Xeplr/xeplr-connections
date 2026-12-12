// The Meta Ads type: what its form refuses; Test and the ad-account list
// against a local Graph API (test/metaServer.js — no database needed); and
// Test against REAL Meta with a system user's token (META_TEST_TOKEN —
// skipped without it), which proves the shapes.
var test = require('node:test');
var assert = require('node:assert/strict');
var express = require('express');
var fields = require('../lib/types/fields');
var meta = require('../lib/types/metaAds');
var types = require('../lib/types');

test('Meta Ads: one token, tidied; the API version in the address; on by default', function() {
  var b = fields.build(meta.fields, { token: '  Bearer EAAxyz  ' });
  var login = meta.check(b.login, b.columns);
  assert.deepEqual(login, { token: 'EAAxyz' });
  assert.deepEqual(meta.toConnection(login), { baseUrl: 'https://graph.facebook.com/' + meta.API_VERSION, auth: { type: 'bearer', token: 'EAAxyz' } });
  assert.match(meta.API_VERSION, /^v\d+\.0$/);
  assert.deepEqual(fields.problems(meta.fields, {}), { token: 'System user token is needed.' });
  assert.throws(function() { meta.check({ token: 'EAA a' }); }, /no spaces/);
  assert.ok(types.DEFAULT.indexOf('meta_ads') !== -1);
});

test('Meta Ads Test and ad accounts against a local Graph API: every page; each refusal says what to do', async function(t) {
  var app = express();
  var origin;
  require('./metaServer').mount(app, function() { return origin; });
  var server = await new Promise(function(r) { var s = app.listen(0, '127.0.0.1', function() { r(s); }); });
  origin = 'http://127.0.0.1:' + server.address().port;
  var real = meta.endpoint.origin;
  meta.endpoint.origin = origin;
  t.after(function() { meta.endpoint.origin = real; server.close(); });

  assert.equal(await meta.test({ token: 'EAAgood' }, {}, {}), 'Connected as xeplr reader: 4 ad accounts (Acme India, Acme US, Acme UK, …)');
  var accounts = await meta.adAccounts({ token: 'EAAgood' });
  assert.deepEqual(accounts.map(function(a) { return a.id + ' ' + a.accountId + ' ' + a.currency + ' ' + a.timezone + ' ' + a.status; }), [
    'act_111 111 INR Asia/Kolkata active', 'act_222 222 USD America/New_York disabled',
    'act_333 333 GBP Europe/London active', 'act_444 444 EUR Europe/Berlin closed']);
  assert.equal((await meta.adAccounts({ token: 'EAAgood' }, { max: 3 })).length, 3);

  await assert.rejects(meta.test({ token: 'EAAold' }, {}, {}), /Meta refused the token: Invalid OAuth access token\. Generate a new one/);
  await assert.rejects(meta.test({ token: 'EAAnoads' }, {}, {}), /Signed in as xeplr reader, but the token cannot read ads\. .*ads_read/);
  await assert.rejects(meta.test({ token: 'EAAnoaccounts' }, {}, {}), /sees no ad accounts\. .*Assign assets/);
  await assert.rejects(meta.test({ token: 'EAAbroken' }, {}, {}), /^Error: Meta answered 500\.$/);
  await assert.rejects(meta.adAccounts({ token: 'EAAold' }), /Meta refused the token/);

  meta.endpoint.origin = 'http://127.0.0.1:1';
  await assert.rejects(meta.test({ token: 'EAAgood' }, {}, { timeoutMs: 2000 }), Error);
});

test('Meta Ads: a permission refusal names ads_read; any other error says Meta\'s words', async function(t) {
  var app = express();
  app.get('/v26.0/me', function(req, res) {
    if (req.headers.authorization === 'Bearer EAAperm') return res.status(403).json({ error: { message: '(#10) Not allowed.', code: 10 } });
    res.status(400).json({ error: { error_user_msg: 'Try later.', message: 'x', code: 1 } });
  });
  var server = await new Promise(function(r) { var s = app.listen(0, '127.0.0.1', function() { r(s); }); });
  var real = meta.endpoint.origin;
  meta.endpoint.origin = 'http://127.0.0.1:' + server.address().port;
  t.after(function() { meta.endpoint.origin = real; server.close(); });
  await assert.rejects(meta.test({ token: 'EAAperm' }, {}, {}), /Meta refused: \(#10\) Not allowed\. The token needs the ads_read permission\./);
  await assert.rejects(meta.test({ token: 'EAAother' }, {}, {}), /^Error: Meta answered: Try later\.$/);
});

test('Meta Ads Test: real Meta names the system user and its ad accounts', { skip: !process.env.META_TEST_TOKEN && 'needs META_TEST_TOKEN' }, async function() {
  var login = { token: process.env.META_TEST_TOKEN };
  var message = await meta.test(login, {}, { timeoutMs: 30000 });
  assert.match(message, /^Connected as .+: \d+ ad accounts?/);
  var accounts = await meta.adAccounts(login, { timeoutMs: 30000 });
  assert.ok(accounts.length > 0);
  accounts.forEach(function(a) {
    assert.match(a.id, /^act_\d+$/);
    assert.match(a.accountId, /^\d+$/);
    assert.ok(a.currency && a.timezone && a.status, JSON.stringify(a));
  });
});
