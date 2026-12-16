// A file straight to a saved S3 connection's bucket over the real routes:
// a real Postgres store (the login sealed), the four calls a browser makes,
// against an S3 stand-in that checks the signed links (test/s3StandIn.js).
// The browser never sees the key; the host decides the folder and the size.
// Skipped, out loud, when there is no Postgres.
var { test, before, after } = require('node:test');
var assert = require('node:assert/strict');
var os = require('node:os');
var fs = require('node:fs');
var path = require('node:path');
var crypto = require('node:crypto');
var express = require('express');
var knexLib = require('knex');
var standIn = require('./s3StandIn');

var DB = 'xeplr_connections_s3_' + process.pid;
var PG = process.env.PG_HOST
  ? { host: process.env.PG_HOST, port: Number(process.env.PG_PORT || 5432), user: process.env.PG_USER, password: process.env.PG_PASSWORD || '' }
  : { user: os.userInfo().username };
var MB = 1024 * 1024;
var admin, knex, server, base, s3, skip = null;
var connections, db, bucketId, apiId;
var heard = [];
var signedInAs = 'u-anu';

async function call(url, body, company) {
  var res = await fetch(base + url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-company-id': company || 'acme' },
    body: JSON.stringify(body || {})
  });
  return { status: res.status, body: await res.json().catch(function() { return null; }) };
}

before(async function() {
  admin = knexLib({ client: 'pg', connection: Object.assign({}, PG, { database: 'postgres' }) });
  try { await admin.raw('SELECT 1'); } catch (err) { skip = 'no Postgres available (' + err.message + ')'; return; }
  if (!require('@xeplr/actions').s3) { skip = 'needs @xeplr/actions 2.19 or later (its s3 signing)'; return; }
  await admin.raw('DROP DATABASE IF EXISTS ??', [DB]);
  await admin.raw('CREATE DATABASE ??', [DB]);
  knex = knexLib({ client: 'pg', connection: Object.assign({}, PG, { database: DB }) });
  await knex.raw(fs.readFileSync(path.join(__dirname, '../migrations/connections_0001_connection_info.sql'), 'utf8'));
  process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex');
  db = require('@xeplr/db');
  db.bindModels(knex);
  db.registerMTs({ l1: { name: 'companyId', header: 'x-company-id' } });
  connections = require('..');
  connections.configure({});
  s3 = await standIn.start({ keys: { AKIATESTKEY1: 'the-secret' }, bucket: 'acme-files' });
  require('../lib/types/s3').endpoint.url = s3.url;

  var app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(function(req, res, next) { req.user = signedInAs ? { id: signedInAs } : null; db.runWithMt({ mtId1: req.headers['x-company-id'] }, next); });
  app.use('/connections', connections.router({
    requireApi: function() { return function(req, res, next) { next(); }; },
    s3: { maxBytes: 20 * MB, onUploaded: function(req, result, row) { heard.push({ who: req.user.id, key: result.key, label: row.label }); } }
  }));
  // A second mount, as a host that decides the folder itself.
  app.use('/byHost', connections.router({
    requireApi: function() { return function(req, res, next) { next(); }; },
    s3: { folder: function(req, row) { return 'imports/' + row.id; } }
  }));
  app.use(function(err, req, res, next) { res.status(err.status || 500).json({ message: err.message, code: err.code }); });
  await new Promise(function(r) { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;

  var saved = await fetch(base + '/connections', { method: 'POST', headers: { 'content-type': 'application/json', 'x-company-id': 'acme' },
    body: JSON.stringify({ label: 'Files', connectionType: 's3', values: { bucket: 'acme-files', region: 'ap-south-1', prefix: 'uploads', accessKeyId: 'AKIATESTKEY1', secretAccessKey: 'the-secret' } }) });
  bucketId = (await saved.json()).id;
  var api = await fetch(base + '/connections', { method: 'POST', headers: { 'content-type': 'application/json', 'x-company-id': 'acme' },
    body: JSON.stringify({ label: 'Some API', connectionType: 'api', values: { baseUrl: 'https://api.example.com', authType: 'none' } }) });
  apiId = (await api.json()).id;
});

after(async function() {
  require('../lib/types/s3').endpoint.url = null;
  if (server) server.close();
  if (s3) await s3.close();
  if (knex) await knex.destroy();
  if (admin && !skip) await admin.raw('DROP DATABASE IF EXISTS ??', [DB]);
  if (admin) await admin.destroy();
});

test('a small file: start gives one PUT link into the person\'s own folder, and no key', async function(t) {
  if (skip) return t.skip(skip);
  assert.ok(bucketId);
  var r = await call('/connections/' + bucketId + '/s3/start', { name: 'prices.csv', bytes: 5, contentType: 'text/csv' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.key, 'uploads/u-anu/prices.csv');
  assert.equal(r.body.multipart, false);
  assert.ok(!/the-secret|AKIATESTKEY1"/.test(JSON.stringify(r.body).replace(/X-Amz-Credential=[^&"]*/g, '')), 'no secret in the answer');
  var link = r.body.links[0];
  assert.equal((await fetch(link.url, { method: 'PUT', headers: link.headers, body: 'a,b,c' })).status, 200);
  var done = await call('/connections/' + bucketId + '/s3/finish', { ticket: r.body.ticket, parts: [] });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.key, 'uploads/u-anu/prices.csv');
  assert.deepEqual(heard.pop(), { who: 'u-anu', key: 'uploads/u-anu/prices.csv', label: 'Files' });
  assert.equal(String(s3.objects['uploads/u-anu/prices.csv'].body), 'a,b,c');
});

test('a big file: parts, fresh links, finish; a name cannot climb out of the folder', async function(t) {
  if (skip) return t.skip(skip);
  var bytes = 70 * MB;
  var tooBig = await call('/connections/' + bucketId + '/s3/start', { name: 'huge.bin', bytes: bytes });
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.body.code, 'TOO_BIG');
  var start = await call('/byHost/' + bucketId + '/s3/start', { name: '../../other/huge.bin', bytes: bytes });
  assert.equal(start.status, 200, JSON.stringify(start.body));
  assert.equal(start.body.key, 'uploads/imports/' + bucketId + '/.._.._other_huge.bin');
  assert.deepEqual([start.body.multipart, start.body.parts], [true, 5]);
  var again = await call('/byHost/' + bucketId + '/s3/links', { ticket: start.body.ticket, parts: [5] });
  assert.equal(again.status, 200);
  assert.equal(again.body.links[0].bytes, bytes - 4 * 16 * MB);
  var parts = [];
  var links = start.body.links.slice(0, 4).concat(again.body.links);
  for (var i = 0; i < links.length; i++) {
    var res = await fetch(links[i].url, { method: 'PUT', body: Buffer.alloc(links[i].bytes, i) });
    assert.equal(res.status, 200);
    parts.push({ partNumber: links[i].partNumber, etag: res.headers.get('etag') });
  }
  var done = await call('/byHost/' + bucketId + '/s3/finish', { ticket: start.body.ticket, parts: parts });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(s3.objects[start.body.key].body.length, bytes);
});

test('cancel drops a big upload; a changed ticket is refused', async function(t) {
  if (skip) return t.skip(skip);
  var start = await call('/byHost/' + bucketId + '/s3/start', { name: 'x.bin', bytes: 70 * MB });
  var forged = start.body.ticket.replace(/^./, function(c) { return c === 'e' ? 'f' : 'e'; });
  var bad = await call('/byHost/' + bucketId + '/s3/links', { ticket: forged, parts: [1] });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'BAD_TICKET');
  var gone = await call('/byHost/' + bucketId + '/s3/cancel', { ticket: start.body.ticket });
  assert.deepEqual([gone.status, gone.body.cancelled], [200, true]);
  assert.equal(Object.keys(s3.uploads).length, 0);
});

test('only an S3 connection, only this company\'s, only someone signed in', async function(t) {
  if (skip) return t.skip(skip);
  var notS3 = await call('/connections/' + apiId + '/s3/start', { name: 'a', bytes: 1 });
  assert.deepEqual([notS3.status, notS3.body.code], [400, 'NOT_S3']);
  var other = await call('/connections/' + bucketId + '/s3/start', { name: 'a', bytes: 1 }, 'globex');
  assert.deepEqual([other.status, other.body.code], [404, 'NOT_FOUND']);
  var none = await call('/connections/nope/s3/start', { name: 'a', bytes: 1 });
  assert.equal(none.status, 404);
  signedInAs = null;
  try {
    var anon = await call('/connections/' + bucketId + '/s3/start', { name: 'a', bytes: 1 });
    assert.deepEqual([anon.status, anon.body.code], [401, 'NOT_SIGNED_IN']);
  } finally { signedInAs = 'u-anu'; }
  var noSize = await call('/connections/' + bucketId + '/s3/start', { name: 'a' });
  assert.deepEqual([noSize.status, noSize.body.code], [400, 'BAD_SIZE']);
});

test('the bucket refusing (a wrong key) is a 502 naming the key and CORS, not a crash', async function(t) {
  if (skip) return t.skip(skip);
  var saved = await fetch(base + '/connections', { method: 'POST', headers: { 'content-type': 'application/json', 'x-company-id': 'acme' },
    body: JSON.stringify({ label: 'Wrong key', connectionType: 's3', values: { bucket: 'acme-files', region: 'ap-south-1', accessKeyId: 'AKIAWRONG', secretAccessKey: 'x' } }) });
  var id = (await saved.json()).id;
  var r = await call('/byHost/' + id + '/s3/start', { name: 'big.bin', bytes: 70 * MB });
  assert.equal(r.status, 502);
  assert.equal(r.body.code, 'S3_REFUSED');
  assert.match(r.body.message, /key and the bucket's CORS/);
});

test('statusOf: signing codes map to statuses; a status already set is kept', function() {
  var statusOf = require('../lib/s3Uploads').statusOf;
  function c(code) { var e = new Error(code); e.code = code; return statusOf(e).status; }
  assert.deepEqual([c('TICKET_EXPIRED'), c('TOO_BIG'), c('NO_TICKET_SECRET'), c('BAD_KEY')], [410, 413, 500, 400]);
  var kept = new Error('x'); kept.status = 418;
  assert.equal(statusOf(kept).status, 418);
});
