// The Shiprocket and Delhivery types: what their forms refuse, what a step
// gets (an account for @xeplr/couriers), and Test against a local server that
// answers as the two couriers do (no database needed).
var test = require('node:test');
var assert = require('node:assert/strict');
var express = require('express');
var fields = require('../lib/types/fields');
var types = require('../lib/types');
var calls = require('@xeplr/couriers/lib/calls/shiprocket');
var dlCalls = require('@xeplr/couriers/lib/calls/delhivery');

var server, origin;
test.before(async function() {
  var app = express();
  app.use(express.json());
  app.post('/v1/external/auth/login', function(req, res) {
    if (req.body.password === 'pw') return res.json({ token: 't1' });
    res.status(400).json({ message: 'Invalid email and password combination' });
  });
  app.get('/v1/external/settings/company/pickup', function(req, res) {
    if (req.headers.authorization !== 'Bearer t1') return res.status(401).json({});
    res.json({ data: { shipping_address: [{ pickup_location: 'Main warehouse', pin_code: 110028 }] } });
  });
  app.get('/c/api/pin-codes/json/', function(req, res) {
    if (req.headers.authorization !== 'Token dl1') return res.status(401).json({ detail: 'Invalid token.' });
    res.json({ delivery_codes: req.query.filter_codes === '110028' ? [{ postal_code: { cod: 'Y', pre_paid: 'Y' } }] : [] });
  });
  await new Promise(function(r) { server = app.listen(0, '127.0.0.1', r); });
  origin = 'http://127.0.0.1:' + server.address().port;
  calls.endpoint.origin = origin;
  dlCalls.endpoint.origin = origin;
  dlCalls.endpoint.staging = origin;
});
test.after(function() { server.close(); });

function built(type, values) {
  var t = types.get(type) || types.BUILT_IN[type];
  var b = fields.build(t.fields, values);
  return t.check(b.login);
}

test('both are built in and off by default', function() {
  assert.ok(types.BUILT_IN.shiprocket && types.BUILT_IN.delhivery);
  assert.equal(types.DEFAULT.indexOf('shiprocket'), -1);
  assert.equal(types.DEFAULT.indexOf('delhivery'), -1);
});

test('Shiprocket: the form, what is refused, what a step gets', function() {
  var sr = types.BUILT_IN.shiprocket;
  var login = built('shiprocket', { email: ' api@shop.in ', password: 'pw', pickupLocation: ' Main warehouse ', pickupPin: '110 028' });
  assert.deepEqual(login, { email: 'api@shop.in', password: 'pw', pickupLocation: 'Main warehouse', pickupPin: '110028' });
  assert.equal(sr.summary(login), 'Main warehouse · 110028');
  assert.deepEqual(sr.toConnection(login, { label: 'SR main' }), { courier: 'shiprocket', label: 'SR main', login: login });
  assert.equal(sr.toConnection(login).label, 'Shiprocket');
  assert.throws(function() { built('shiprocket', { email: 'nope', password: 'pw', pickupLocation: 'x', pickupPin: '110028' }); }, { code: 'EMAIL_INVALID' });
  assert.throws(function() { built('shiprocket', { email: 'a@b.in', password: 'pw', pickupLocation: 'x', pickupPin: '0110' }); }, { code: 'PIN_INVALID' });
  assert.throws(function() { fields.build(sr.fields, { email: 'a@b.in' }); }, /API user password is needed\./);
});

test('Delhivery: the form, live or test system, what a step gets', function() {
  var dl = types.BUILT_IN.delhivery;
  var login = built('delhivery', { token: 'Token dl1', warehouseName: 'Main warehouse', pickupPin: '110028' });
  assert.deepEqual(login, { token: 'dl1', system: 'live', warehouseName: 'Main warehouse', pickupPin: '110028' });
  assert.equal(dl.summary(login), 'Main warehouse · 110028');
  assert.deepEqual(dl.toConnection(login).login, { token: 'dl1', warehouseName: 'Main warehouse', pickupPin: '110028', staging: false });
  var t = built('delhivery', { token: 'dl1', system: 'test', warehouseName: 'W', pickupPin: '110028' });
  assert.equal(dl.summary(t), 'W · 110028 · test system');
  assert.equal(dl.toConnection(t, { label: 'DL' }).login.staging, true);
  assert.throws(function() { built('delhivery', { token: 'a b', warehouseName: 'W', pickupPin: '110028' }); }, { code: 'TOKEN_INVALID' });
});

test('Test goes through @xeplr/couriers: found, or a sentence saying what is wrong', async function() {
  var sr = types.BUILT_IN.shiprocket, dl = types.BUILT_IN.delhivery;
  assert.match(await sr.test({ email: 'a@b.in', password: 'pw', pickupLocation: 'Main warehouse', pickupPin: '110028' }, {}, {}), /pickup address "Main warehouse" \(pin 110028\) found/);
  await assert.rejects(sr.test({ email: 'a@b.in', password: 'pw', pickupLocation: 'Godown', pickupPin: '110028' }, {}, {}), /no pickup address named "Godown"\. It has: Main warehouse\./);
  await assert.rejects(sr.test({ email: 'a@b.in', password: 'bad', pickupLocation: 'Main warehouse', pickupPin: '110028' }, {}, {}), /refused the login/);
  assert.match(await dl.test({ token: 'dl1', system: 'test', warehouseName: 'W', pickupPin: '110028' }, {}, {}), /accepted the token \(test system\)/);
  await assert.rejects(dl.test({ token: 'zz', system: 'live', warehouseName: 'W', pickupPin: '110028' }, {}, {}), /refused the token/);
});
