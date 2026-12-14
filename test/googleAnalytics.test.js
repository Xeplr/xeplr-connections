// The Google Analytics type: what its form refuses (a key that is not a
// service account's, a G- id for a property) and Test against a local Google
// — a token only for a correctly signed JWT with the analytics scope, and the
// property's metadata only for a token it issued — saying what to do when the
// key has no access or the Data API is off. No database needed.
var test = require('node:test');
var assert = require('node:assert/strict');
var crypto = require('crypto');
var express = require('express');
var fields = require('../lib/types/fields');
var ga = require('../lib/types/googleAnalytics');
var types = require('../lib/types');

function b64urlJson(part) { return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')); }

var pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

function googleServer(keyFile) {
  var issued = new Set();
  var app = express();
  app.use(express.urlencoded({ extended: false }));
  app.post('/token', function(req, res) {
    var parts = String(req.body.assertion || '').split('.');
    var good = parts.length === 3 && crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), pair.publicKey, Buffer.from(parts[2], 'base64url'));
    var claims = good ? b64urlJson(parts[1]) : {};
    if (!good || claims.iss !== keyFile.client_email || claims.scope !== ga.SCOPE) return res.status(400).json({ error: 'invalid_grant' });
    var token = 'ya29.' + crypto.randomBytes(8).toString('hex');
    issued.add(token);
    res.json({ access_token: token, expires_in: 3600, token_type: 'Bearer' });
  });
  app.get('/v1beta/properties/:id/metadata', function(req, res) {
    if (!issued.has(String(req.headers.authorization || '').replace(/^Bearer /, ''))) return res.status(401).json({ error: { code: 401 } });
    if (req.params.id === '111') return res.json({ name: 'properties/111/metadata', metrics: [{ apiName: 'sessions' }, { apiName: 'totalUsers' }] });
    if (req.params.id === '222') return res.status(403).json({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'User does not have sufficient permissions for this property.' } });
    if (req.params.id === '333') return res.status(403).json({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'Google Analytics Data API has not been used in project 42 before or it is disabled.' } });
    res.status(404).json({ error: { code: 404 } });
  });
  return app;
}

test('Google Analytics: the key file and the property number; on by default', function() {
  var key = { type: 'service_account', client_email: 'reader@acme.iam.gserviceaccount.com', private_key: 'x' };
  var b = fields.build(ga.fields, { key: JSON.stringify(key), propertyId: ' properties/123456789 ' });
  var login = ga.check(b.login, b.columns);
  assert.equal(login.propertyId, '123456789');
  assert.equal(login.key.client_email, key.client_email);
  assert.deepEqual(ga.toConnection(login), { baseUrl: 'https://analyticsdata.googleapis.com/v1beta', propertyId: '123456789',
    auth: { type: 'serviceAccount', key: login.key, scope: 'https://www.googleapis.com/auth/analytics.readonly' } });
  assert.equal(ga.summary(login), 'Property 123456789 · reader@acme.iam.gserviceaccount.com');
  assert.match(ga.hint(login), /Viewer/);
  assert.throws(function() { ga.check({ key: key, propertyId: 'G-ABC123' }); }, /measurement id/);
  assert.throws(function() { ga.check({ key: key, propertyId: 'abc' }); }, /a number/);
  assert.throws(function() { ga.check({ key: '{"type":"authorized_user"}', propertyId: '1' }); }, /service account key/);
  assert.deepEqual(Object.keys(fields.problems(ga.fields, {})).sort(), ['key', 'propertyId']);
  assert.ok(types.DEFAULT.indexOf('google_analytics') !== -1);
});

test('Google Analytics Test against a local Google: reads the property, or says what to do', async function() {
  var server, keyFile;
  var app0 = express();
  server = await new Promise(function(r) { var s = app0.listen(0, '127.0.0.1', function() { r(s); }); });
  var g = 'http://127.0.0.1:' + server.address().port;
  keyFile = { type: 'service_account', client_email: 'reader@acme.iam.gserviceaccount.com',
    private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: g + '/token' };
  app0.use(googleServer(keyFile));
  var real = ga.endpoint.baseUrl;
  ga.endpoint.baseUrl = g + '/v1beta';
  try {
    var said = function(property) { return ga.test({ key: keyFile, propertyId: property }, {}, { timeoutMs: 5000 }).then(function(m) { return m; }, function(e) { return 'refused: ' + e.message; }); };
    assert.equal(await said('111'), 'Signed in as reader@acme.iam.gserviceaccount.com and can read property 111 (2 metrics).');
    assert.match(await said('222'), /^refused: .*cannot read property 222.*add reader@acme\.iam\.gserviceaccount\.com as a Viewer/);
    assert.match(await said('333'), /^refused: .*Data API is off.*Enable/);
    assert.match(await said('444'), /^refused: .*no property 444/);
  } finally {
    ga.endpoint.baseUrl = real;
    server.close();
  }
});
