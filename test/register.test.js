// What a host wires: the router refusing to start without the host's
// permission check, every permission it asks for in the auth migration, and
// the migrations named so they never collide with an app's own.
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('fs');
var connections = require('..');

test('router: every route checks a permission the host enforces', function() {
  assert.throws(function() { connections.router({}); }, /pass \{ requireApi \}/);
  var asked = [];
  connections.router({ requireApi: function(name) { asked.push(name); return function(req, res, next) { next(); }; } });
  assert.deepEqual(Array.from(new Set(asked)).sort(), Object.values(connections.API).sort());
});

test('migrations: prefixed with connections_, the table IF NOT EXISTS; auth rows insert-if-absent, naming every API', function() {
  var files = fs.readdirSync(connections.migrationsDir).concat(fs.readdirSync(connections.authMigrationsDir));
  assert.ok(files.length && files.every(function(f) { return /^connections_\d{4}_/.test(f); }), files.join());
  var table = fs.readFileSync(connections.migrationsDir + '/connections_0001_connection_info.sql', 'utf8');
  assert.match(table, /CREATE TABLE IF NOT EXISTS "connection_info"/);
  var auth = fs.readdirSync(connections.authMigrationsDir).map(function(f) { return fs.readFileSync(connections.authMigrationsDir + '/' + f, 'utf8'); });
  Object.values(connections.API).forEach(function(name) { assert.ok(auth.join('\n').indexOf("'" + name + "'") >= 0, name); });
  auth.forEach(function(sql) { assert.equal((sql.match(/INSERT INTO/g) || []).length, (sql.match(/NOT EXISTS/g) || []).length, 'every insert is insert-if-absent'); });
});

test('requiredEnv names the key logins are sealed with', function() {
  assert.deepEqual(connections.requiredEnv, ['ENCRYPTION_KEY']);
});

test('optionSources: database servers, APIs and services, and each type alone', function() {
  connections.configure();
  var s = connections.optionSources('/connections/');
  assert.equal(s.connections.url, '/connections/?type=database');
  assert.equal(s.apis.url, '/connections/?type=api,shopify,google_sheets,google_analytics,meta_ads');
  assert.equal(s['connections:google_sheets'].url, '/connections/?type=google_sheets');
  assert.equal(s['connections:sftp'].url, '/connections/?type=sftp', 'a file server is not an API: its own list only');
});

test('configure: the folder type only when asked for; an app\'s own type is offered', function() {
  connections.configure();
  assert.equal(connections.types.get('directory'), null);
  var mine = { name: 'acme', label: 'Acme', fields: [{ name: 'token', label: 'Token', kind: 'secret', required: true }],
    toConnection: function(l) { return l; }, test: async function() { return 'ok'; } };
  connections.configure({ types: ['database', 'directory'], add: [mine] });
  assert.deepEqual(connections.types.list().map(function(t) { return t.name; }), ['database', 'directory', 'acme']);
  assert.throws(function() { connections.configure({ types: ['nope'] }); }, /no connection type "nope"/);
  assert.throws(function() { connections.types.add({ name: 'x', label: 'X', fields: [] }); }, /needs toConnection/);
  connections.configure();
});
