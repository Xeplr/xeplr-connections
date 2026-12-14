// The catalog is exactly what the router serves: every route lib/router.js
// answers is in lib/catalog.js with a declared group, and nothing in the
// catalog is a route that does not exist. Listed from the REAL router with
// @xeplr/auth's catalogCheck, never a hand-kept list. Needs no database.
var test = require('node:test');
var assert = require('node:assert/strict');
var express = require('express');
var check = require('@xeplr/auth').catalogCheck;

check.recordRoutes(express);   // before the router is built
var routes = require('../lib/router');
var catalog = require('../lib/catalog');
var connections = require('../index');

function served() {
  var app = express();
  app.use(routes.router({ requireApi: function() { return function(req, res, next) { next(); }; } }));
  var listed = check.listRoutes(app);
  assert.deepEqual(listed.unknown || [], [], 'every router was built after recordRoutes');
  return listed.routes.map(function(r) { return r.method.toUpperCase() + ' ' + r.path; }).sort();
}

test('every route the router serves is in the catalog, and nothing else', function() {
  var inCatalog = catalog.routes.map(function(r) { return r.method + ' ' + r.path; }).sort();
  assert.deepEqual(inCatalog, served());
});

test('every route names a group the catalog declares; menus too', function() {
  var groups = new Set(catalog.groups);
  catalog.routes.concat(catalog.menus).forEach(function(r) {
    assert.ok(r.public || groups.has(r.group), (r.path || r.name) + ' → ' + r.group);
  });
  assert.equal(catalog.source, require('../package.json').name);
});

test('the catalog groups are the ones migrations-auth gives the label rows', function() {
  var sql = require('fs').readFileSync(require('path').join(__dirname, '../migrations-auth/connections_0001_access.sql'), 'utf8');
  catalog.groups.forEach(function(g) { assert.ok(sql.indexOf("'" + g + "'") >= 0, g + ' in connections_0001_access.sql'); });
});

test('every label is a row in migrations-auth, in the route\'s own group; a public route has none', function() {
  var dir = require('path').join(__dirname, '../migrations-auth');
  var sql = require('fs').readdirSync(dir).filter(function(f) { return /\.sql$/.test(f); }).sort()
    .map(function(f) { return require('fs').readFileSync(require('path').join(dir, f), 'utf8'); }).join('\n');
  var rows = {};
  var re = /\('([^']+)',\s*'(connections:[a-z]+)'\)/g, m;
  while ((m = re.exec(sql))) rows[m[1]] = m[2];
  // 0002 on: one row, written as name, group.
  re = /SELECT encode\(gen_random_bytes\(12\), 'hex'\), '([^']+)', '(connections:[a-z]+)'/g;
  while ((m = re.exec(sql))) rows[m[1]] = m[2];
  catalog.routes.forEach(function(r) {
    if (r.public) { assert.equal(r.group, undefined, r.path + ' is public: no group'); return; }
    assert.ok(r.label, r.method + ' ' + r.path + ' has a label');
    assert.equal(rows[r.label], r.group, r.method + ' ' + r.path + ' → ' + r.label);
  });
});

test('every API name the router checks is a label in the catalog', function() {
  var labels = new Set(catalog.routes.map(function(r) { return r.label; }).filter(Boolean));
  Object.keys(routes.API).forEach(function(k) { assert.ok(labels.has(routes.API[k]), routes.API[k]); });
});

test('the package exports it beside router()', function() {
  assert.equal(connections.catalog, catalog);
});
