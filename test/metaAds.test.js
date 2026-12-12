// The Meta Ads type: what its form refuses, and Test against REAL Meta with a
// system user's token (META_TEST_TOKEN — skipped without it). The local
// Graph API in store.test.js covers the refusals; this proves the shapes.
var test = require('node:test');
var assert = require('node:assert/strict');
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
