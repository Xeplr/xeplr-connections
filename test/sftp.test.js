// The SFTP type: what its form refuses, and Test against a REAL SFTP server
// (SFTP_TEST_HOST, SFTP_TEST_PORT, SFTP_TEST_USER, SFTP_TEST_PASSWORD,
// SFTP_TEST_HOST_KEY — locally a Docker atmoz/sftp; skipped without them).
var test = require('node:test');
var assert = require('node:assert/strict');
var fields = require('../lib/types/fields');
var sftp = require('../lib/types/sftp');
var types = require('../lib/types');

function made(values) {
  var b = fields.build(sftp.fields, values);
  return { login: sftp.check(b.login, b.columns), columns: b.columns };
}

var KEY = 'SHA256:' + 'a'.repeat(43);

test('SFTP: a password or a key; the server key checked as a fingerprint; on by default', function() {
  var c = made({ host: ' files.example.com ', port: '2222', username: 'u', signIn: 'password', password: 'p', hostKey: KEY.slice(7), folder: '/exports/' });
  assert.deepEqual(c.login, { host: 'files.example.com', port: 2222, username: 'u', password: 'p', hostKey: KEY, folder: '/exports' });
  assert.equal(sftp.summary(c.login), 'sftp://u@files.example.com:2222/exports');
  assert.equal(sftp.hint(c.login), null);
  assert.deepEqual(sftp.formValues(c.login), { signIn: 'password' });
  assert.equal(sftp.toConnection(c.login), c.login);

  var k = made({ host: 'h', username: 'u', signIn: 'key', privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----', hostKey: KEY + ', ' + KEY });
  assert.deepEqual(sftp.formValues(k.login), { signIn: 'key' });
  assert.equal(k.login.hostKey, KEY + ' ' + KEY);
  assert.equal(sftp.summary(k.login), 'sftp://u@h');
  assert.match(sftp.hint(made({ host: 'h', username: 'u', password: 'p' }).login), /Test shows it/);

  assert.throws(function() { made({ host: 'h/x', username: 'u', password: 'p' }); }, /no path/);
  assert.throws(function() { made({ host: 'h', port: '70000', username: 'u', password: 'p' }); }, /1 to 65535/);
  assert.throws(function() { made({ host: 'h', username: 'u', password: 'p', hostKey: 'MD5:aa:bb' }); }, /SHA256 fingerprint/);
  assert.ok(types.list().some(function(t) { return t.name === 'sftp'; }), 'offered unless an app picks its own list');
});

var e = process.env;
var unset = ['SFTP_TEST_HOST', 'SFTP_TEST_USER', 'SFTP_TEST_PASSWORD', 'SFTP_TEST_HOST_KEY'].filter(function(n) { return !e[n]; });
var SKIP = unset.length ? 'needs ' + unset.join(', ') : false;

test('SFTP Test: no server key says which key the server showed; the right one lists the folder', { skip: SKIP }, async function() {
  var login = { host: e.SFTP_TEST_HOST, port: Number(e.SFTP_TEST_PORT || 22), username: e.SFTP_TEST_USER, password: e.SFTP_TEST_PASSWORD };
  await assert.rejects(sftp.test(login, {}, {}), function(err) {
    return err.code === 'SFTP_HOST_KEY' && err.message.indexOf(e.SFTP_TEST_HOST_KEY) !== -1;
  });
  var msg = await sftp.test(Object.assign({ hostKey: e.SFTP_TEST_HOST_KEY, folder: e.SFTP_TEST_DIR || 'upload' }, login), {}, { timeoutMs: 30000 });
  assert.match(msg, /^Connected to .+: \d+ files? in /);
});
