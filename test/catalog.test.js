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

/** Every migrations-auth file, in order (0001 the first rows, later ones added). */
function allSql() {
  var dir = require('path').join(__dirname, '../migrations-auth');
  return require('fs').readdirSync(dir).sort().map(function(f) { return require('fs').readFileSync(require('path').join(dir, f), 'utf8'); }).join('\n');
}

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
  var sql = allSql();
  catalog.groups.forEach(function(g) { assert.ok(sql.indexOf("'" + g + "'") >= 0, g + ' in migrations-auth'); });
});

test('every label is a row in migrations-auth, in the route\'s own group', function() {
  var sql = allSql();
  var rows = {};
  var re = /\('([^']+)',\s*'(connections:[a-z]+)'\)/g, m;
  while ((m = re.exec(sql))) rows[m[1]] = m[2];
  catalog.routes.forEach(function(r) {
    assert.ok(r.label, r.method + ' ' + r.path + ' has a label');
    assert.equal(rows[r.label], r.group, r.method + ' ' + r.path + ' → ' + r.label);
  });
});

test('the package exports it beside router()', function() {
  assert.equal(connections.catalog, catalog);
});
