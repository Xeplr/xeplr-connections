// The WhatsApp type: what its form refuses; Test and the template list
// against a local server that answers as Meta's Graph API does (no database
// needed); what a step gets.
var test = require('node:test');
var assert = require('node:assert/strict');
var express = require('express');
var fields = require('../lib/types/fields');
var meta = require('../lib/types/metaAds');
var wa = require('../lib/types/whatsapp');
var types = require('../lib/types');

var V = '/' + meta.API_VERSION;

function graph() {
  var app = express();
  var origin;
  function who(req, res) {
    var t = req.headers.authorization;
    if (t === 'Bearer EAAold') { res.status(401).json({ error: { message: 'Invalid OAuth access token.', code: 190 } }); return false; }
    if (t === 'Bearer EAAperm') { res.status(403).json({ error: { message: '(#200) Permissions error', code: 200 } }); return false; }
    if (t === 'Bearer EAAbroken') { res.status(500).json({}); return false; }
    if (t === 'Bearer EAAother') { res.status(400).json({ error: { error_user_msg: 'Try later.', message: 'x', code: 1 } }); return false; }
    return true;
  }
  app.get(V + '/:id', function(req, res) {
    if (!who(req, res)) return;
    if (req.params.id === '999') return res.status(400).json({ error: { message: 'Unsupported get request. Object with ID \'999\' does not exist', code: 100 } });
    if (req.params.id === '222') return res.json({ id: '222' });
    res.json({ id: req.params.id, display_phone_number: '+91 98765 43210', verified_name: 'Acme Store', quality_rating: 'GREEN' });
  });
  app.get(V + '/:waba/phone_numbers', function(req, res) {
    if (!who(req, res)) return;
    if (req.query.after === 'p2') return res.json({ data: [{ id: '111' }, { id: '222' }] });
    res.json({ data: [{ id: '100' }], paging: { next: origin + V + '/' + req.params.waba + '/phone_numbers?after=p2' } });
  });
  app.get(V + '/:waba/message_templates', function(req, res) {
    if (!who(req, res)) return;
    if (req.params.waba === '700') return res.json({ data: [] });
    if (req.query.after === 'p2') {
      return res.json({ data: [{ name: 'hello_world', language: 'en_US', status: 'APPROVED', category: 'UTILITY', components: [{ type: 'HEADER', text: 'Hi' }] }] });
    }
    res.json({ data: [
      { name: 'order_update', language: 'en', status: 'APPROVED', category: 'UTILITY',
        components: [{ type: 'BODY', text: 'Hi {{1}}, order {{2}} is {{3}}. Again {{1}}.' }] },
      { name: 'promo', language: 'en', status: 'REJECTED', category: 'MARKETING', components: [] }
    ], paging: { next: origin + V + '/' + req.params.waba + '/message_templates?after=p2' } });
  });
  return { app: app, setOrigin: function(o) { origin = o; } };
}

async function local(t) {
  var g = graph();
  var server = await new Promise(function(r) { var s = g.app.listen(0, '127.0.0.1', function() { r(s); }); });
  var origin = 'http://127.0.0.1:' + server.address().port;
  g.setOrigin(origin);
  var real = meta.endpoint.origin;
  meta.endpoint.origin = origin;
  t.after(function() { meta.endpoint.origin = real; server.close(); });
}

test('WhatsApp: the form tidies and refuses; a step gets the address, the token and the number id; off by default', function() {
  var b = fields.build(wa.fields, { token: ' Bearer EAAxyz ', phoneNumberId: ' 111 ', businessAccountId: '500' });
  var login = wa.check(b.login, b.columns);
  assert.deepEqual(login, { token: 'EAAxyz', phoneNumberId: '111', businessAccountId: '500' });
  assert.deepEqual(wa.toConnection(login), { baseUrl: 'https://graph.facebook.com/' + meta.API_VERSION, auth: { type: 'bearer', token: 'EAAxyz' }, phoneNumberId: '111' });
  assert.equal(wa.summary(login), 'WhatsApp Cloud API ' + meta.API_VERSION);
  assert.deepEqual(fields.problems(wa.fields, {}), {
    token: 'System user token is needed.', phoneNumberId: 'Phone number ID is needed.', businessAccountId: 'WhatsApp Business Account ID is needed.' });
  assert.throws(function() { wa.check({ token: 'EAA a', phoneNumberId: '1', businessAccountId: '2' }); }, /no spaces/);
  assert.throws(function() { wa.check({ token: 'EAA', phoneNumberId: '+91 98765', businessAccountId: '2' }); }, /The phone number ID is a number Meta gives/);
  assert.throws(function() { wa.check({ token: 'EAA', phoneNumberId: '1' }); }, /The WhatsApp Business Account ID is a number/);
  assert.equal(types.DEFAULT.indexOf('whatsapp'), -1);
  assert.equal(types.BUILT_IN.whatsapp, wa);
});

test('WhatsApp Test: names the business and number, checks the number is in the account, counts approved templates', async function(t) {
  await local(t);
  var good = { token: 'EAAgood', phoneNumberId: '111', businessAccountId: '500' };
  assert.equal(await wa.test(good, {}, {}), 'Connected: Acme Store (+91 98765 43210), quality green; 2 approved templates');
  assert.equal(await wa.test({ token: 'EAAgood', phoneNumberId: '222', businessAccountId: '700' }, {}, {}), 'Connected: the business (222); 0 approved templates');
  await assert.rejects(wa.test({ token: 'EAAgood', phoneNumberId: '333', businessAccountId: '500' }, {}, {}),
    /^Error: The number \+91 98765 43210 is not in this WhatsApp Business Account\./);
  await assert.rejects(wa.test({ token: 'EAAold', phoneNumberId: '111', businessAccountId: '500' }, {}, {}), /Meta refused the token: Invalid OAuth access token\. Generate a new one/);
  await assert.rejects(wa.test({ token: 'EAAperm', phoneNumberId: '111', businessAccountId: '500' }, {}, {}), /whatsapp_business_messaging and whatsapp_business_management/);
  await assert.rejects(wa.test({ token: 'EAAgood', phoneNumberId: '999', businessAccountId: '500' }, {}, {}), /Meta does not know that id: .* Copy the phone number id/);
  await assert.rejects(wa.test({ token: 'EAAother', phoneNumberId: '111', businessAccountId: '500' }, {}, {}), /^Error: Meta answered: Try later\.$/);
  await assert.rejects(wa.test({ token: 'EAAbroken', phoneNumberId: '111', businessAccountId: '500' }, {}, {}), /^Error: Meta answered 500\.$/);
});

test('WhatsApp templates: approved only, every page, how many values each body takes', async function(t) {
  await local(t);
  var good = { token: 'EAAgood', phoneNumberId: '111', businessAccountId: '500' };
  assert.deepEqual(await wa.templates(good), [
    { name: 'order_update', language: 'en', category: 'UTILITY', values: 3 },
    { name: 'hello_world', language: 'en_US', category: 'UTILITY', values: 0 }
  ]);
  assert.equal((await wa.templates(good, { max: 1 })).length, 1);
});
