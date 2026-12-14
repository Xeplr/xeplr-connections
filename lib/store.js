// SAVED CONNECTIONS — rows of connection_info, in the app's own database.
//
// THE SAME TABLE AND ROW FORMAT BI HAS ALWAYS USED, so an app that already
// has connections (BI) keeps every row: the login is one JSON object sealed
// with ENCRYPTION_KEY into encryptedConnectionInfo + encryptionSalt
// (@xeplr/utils encryptSplit); connectionType says what it is; dbType is a
// database's kind; label is its name. What a list may show without
// unsealing (summary, hint) is kept in otherOptions.
//
// A LOGIN IS UNSEALED IN TWO PLACES ONLY: resolve() — moments before a step
// or a job uses it — and test(). Nothing here sends one back to a browser:
// shown() and edit() never carry a secret.
//
// TENANCY is BaseModel's: every query is the caller's company (and workspace,
// with two levels), so another company's connection is never found.
//
// THE HOST'S GUARD, when given (configure({ guard })), sees every login before
// it is opened, tested or used — e.g. BI on SaaS refuses one that reaches its
// own server. It throws to refuse.

var { generateId } = require('@xeplr/utils');
var { encryptSplit, decryptSplit } = require('@xeplr/utils/isomorphic/crypto');
var { BaseModel } = require('@xeplr/db');
var types = require('./types');
var fields = require('./types/fields');
var browserSignIn = require('./browserSignIn');

class ConnectionInfo extends BaseModel {
  static get tableName() { return 'connection_info'; }
  static get jsonSchema() { return BaseModel.schema({ required: ['connectionType'] }); }
}

var _opts = { guard: null, inUse: null };

/** guard(info) — info { type, row?, login, purpose: 'test' | 'open' }; inUse(id) → names using it. */
function configure(opts) {
  _opts = Object.assign({ guard: null, inUse: null }, opts || {});
}

function key() {
  var k = process.env.ENCRYPTION_KEY;
  if (!k) throw new Error('@xeplr/connections: ENCRYPTION_KEY is required — saved logins are sealed with it');
  return k;
}

function notFound() {
  var err = new Error('No such connection');
  err.status = 404;
  err.code = 'CONNECTION_NOT_FOUND';
  return err;
}

function typeOf(name) {
  var t = types.get(name);
  if (!t) throw fields.refuse('"' + name + '" connections are not offered here.', 'CONNECTION_TYPE_UNKNOWN');
  return t;
}

function text(v, max) { return String(v === undefined || v === null ? '' : v).trim().slice(0, max || 255); }

async function seal(login) {
  var sealed = await encryptSplit(JSON.stringify(login), key());
  return { encryptedConnectionInfo: sealed.ciphertext, encryptionSalt: sealed.salt, encKeyId: 'env' };
}

async function unseal(row) {
  if (!row.encryptedConnectionInfo || !row.encryptionSalt) return {};
  return JSON.parse(await decryptSplit(row.encryptedConnectionInfo, key(), row.encryptionSalt));
}

function columnsOf(row) { return { dbType: row.dbType || null }; }

/**
 * What was typed → { type, login, columns, label }, checked. `previous` (a
 * saved row and its login) keeps the saved secrets that were left empty.
 * A sign-in's ticket (kind signIn) is opened into the account here, for
 * `by` only (the person who signed in).
 */
async function checked(body, previous, by) {
  body = body || {};
  var label = text(body.label);
  if (!label) throw fields.refuse('Give it a name.', 'LABEL_REQUIRED');
  var typeName = previous ? previous.row.connectionType : text(body.connectionType, 30);
  if (previous && body.connectionType && body.connectionType !== typeName) {
    throw fields.refuse('A connection keeps its type — add a new one instead.', 'CONNECTION_TYPE_FIXED');
  }
  var type = typeOf(typeName);
  var built = fields.build(type.fields, body.values || {}, previous && previous.login);
  var shownNow = fields.visibleIn(type.fields, body.values || {});
  for (var i = 0; i < shownNow.length; i++) {
    var f = shownNow[i];
    var ticket = f.kind === 'signIn' ? fields.getPath(built.login, f.name) : null;
    if (typeof ticket === 'string') fields.setPath(built.login, f.name, await browserSignIn.open(ticket, type.name, f.name, by));
  }
  var login = type.check ? type.check(built.login, built.columns) : built.login;
  return { type: type, label: label, login: login, columns: built.columns };
}

function otherOptionsOf(type, login, columns, was) {
  var out = Object.assign({}, was || {});
  out.summary = type.summary ? type.summary(login, columns) : '';
  if (type.hint) out.hint = type.hint(login, columns); else delete out.hint;
  return out;
}

/** A row as a list shows it: never the login. */
function shown(row) {
  var type = types.get(row.connectionType);
  var other = row.otherOptions || {};
  return {
    id: row.id,
    label: row.label,
    name: row.label,
    connectionType: row.connectionType,
    typeLabel: type ? type.label : row.connectionType,
    dbType: row.dbType || null,
    summary: other.summary || '',
    hint: other.hint || '',
    status: row.status || null,
    lastChecked: row.lastChecked || null,
    recordModifiedDate: row.recordModifiedDate || null
  };
}

/** Every connection, or those of the given types ('google_sheets' or ['api', 'shopify']). */
async function list(typeNames) {
  var q = ConnectionInfo.query().orderBy('label');
  var want = typeNames ? [].concat(typeNames).filter(Boolean) : null;
  if (want && want.length) q = q.whereIn('connectionType', want);
  var rows = await q;
  // Only types this app offers: a row of a type it does not know is not its to show.
  return rows.filter(function(r) { return types.get(r.connectionType); }).map(shown);
}

async function row(id) {
  var r = await ConnectionInfo.query().findById(text(id, 25));
  if (!r) throw notFound();
  return r;
}

/** One connection, for its edit form: the values typed, minus secrets (listed in secretsSet). */
async function edit(id) {
  var r = await row(id);
  var type = typeOf(r.connectionType);
  var login = await unseal(r);
  var form = fields.formValues(type.fields, login, columnsOf(r));
  var values = Object.assign(form.values, type.formValues ? type.formValues(login) : {});
  return Object.assign(shown(r), { values: values, secretsSet: form.secretsSet, signedIn: form.signedIn });
}

async function labelTaken(label, id) {
  var q = ConnectionInfo.query().whereRaw('lower("label") = ?', [label.toLowerCase()]);
  if (id) q = q.whereNot('id', id);
  return Boolean(await q.first());
}

function taken(label) {
  var err = new Error('There is already a connection called ' + label + '.');
  err.status = 409;
  err.code = 'LABEL_TAKEN';
  return err;
}

async function add(body, by) {
  var c = await checked(body, null, by);
  if (await labelTaken(c.label)) throw taken(c.label);
  if (_opts.guard) await _opts.guard({ type: c.type.name, login: c.login, columns: c.columns, purpose: 'save' });
  var sealed = await seal(c.login);
  var inserted = await ConnectionInfo.query().insert(Object.assign({
    id: generateId(), label: c.label, connectionType: c.type.name, dbType: c.columns.dbType || null,
    otherOptions: otherOptionsOf(c.type, c.login, c.columns), recordCreatedBy: by || null
  }, sealed));
  return shown(inserted);
}

async function save(id, body, by) {
  var r = await row(id);
  var c = await checked(body, { row: r, login: await unseal(r) }, by);
  if (await labelTaken(c.label, r.id)) throw taken(c.label);
  if (_opts.guard) await _opts.guard({ type: c.type.name, row: r, login: c.login, columns: c.columns, purpose: 'save' });
  var patch = Object.assign({
    label: c.label, dbType: c.columns.dbType || null,
    otherOptions: otherOptionsOf(c.type, c.login, c.columns, r.otherOptions),
    // A changed login has not been tried yet.
    status: null, lastChecked: null,
    recordModifiedDate: new Date().toISOString(), recordModifiedBy: by || null
  }, await seal(c.login));
  return shown(await ConnectionInfo.query().patchAndFetchById(r.id, patch));
}

/** Removed (isActive false — rows that name it keep a valid id), unless something still uses it. */
async function remove(id) {
  var r = await row(id);
  var using = _opts.inUse ? await _opts.inUse(r.id) : [];
  if (using && using.length) {
    var err = new Error(r.label + ' is used by ' + using.join(', ') + ' — change ' + (using.length === 1 ? 'that' : 'those') + ' first.');
    err.status = 409;
    err.code = 'CONNECTION_IN_USE';
    throw err;
  }
  await ConnectionInfo.query().patchAndFetchById(r.id, { isActive: false, recordModifiedDate: new Date().toISOString() });
  return { id: r.id, label: r.label };
}

function failed(err) { return { ok: false, message: err.message || String(err) }; }

async function tryIt(type, login, columns, row0, opts) {
  try {
    if (_opts.guard) await _opts.guard({ type: type.name, row: row0 || null, login: login, columns: columns, purpose: 'test' });
    return { ok: true, message: await type.test(login, columns, opts || {}) };
  } catch (err) {
    return failed(err);
  }
}

/**
 * Try what was typed, before saving. `body.id` (an edit): empty secrets are
 * the saved ones. Never throws for a login that does not work — says so.
 */
async function testUnsaved(body, opts) {
  var previous = null;
  if (body && body.id) { var r = await row(body.id); previous = { row: r, login: await unseal(r) }; }
  var c;
  try { c = await checked(Object.assign({ label: 'test' }, body), previous, opts && opts.by); } catch (err) { return failed(err); }
  return tryIt(c.type, c.login, c.columns, previous && previous.row, opts);
}

/** Try a saved connection; its status and when it was tried are kept. */
async function test(id, opts) {
  var r = await row(id);
  var type = typeOf(r.connectionType);
  var out = await tryIt(type, await unseal(r), columnsOf(r), r, opts);
  await ConnectionInfo.query().patchAndFetchById(r.id, { status: out.ok ? 'ok' : 'failed', lastChecked: new Date().toISOString() });
  return out;
}

/**
 * The login a step or a job uses, for that call only — what the connection's
 * type makes of it (a database: { dbType, connection }; an API or a service:
 * { baseUrl, auth }). null when there is no such connection here (another
 * company's, removed): @xeplr/actions then refuses to run.
 *
 * `ctx` is @xeplr/actions' { field, inputs }.
 */
async function resolve(id, ctx) {
  var r = await ConnectionInfo.query().findById(text(id, 25));
  if (!r) return null;
  var type = typeOf(r.connectionType);
  var login = await unseal(r);
  if (_opts.guard) await _opts.guard({ type: type.name, row: r, login: login, columns: columnsOf(r), purpose: 'open' });
  return type.toConnection(login, r, ctx || {});
}

/** Whether every sign-in a type asks for is set up in this app (else it is not offered). */
function canSignIn(t) {
  return (t.fields || []).every(function(f) { return f.kind !== 'signIn' || browserSignIn.ready(f.provider); });
}

/** Step 1 of a sign-in (lib/browserSignIn.js): the provider's page for this type's field. */
function signInStart(body, who) {
  var t = types.get(text(body && body.connectionType, 30));
  if (!t || !canSignIn(t)) throw fields.refuse('"' + ((body && body.connectionType) || '') + '" connections are not offered here.', 'CONNECTION_TYPE_UNKNOWN');
  return browserSignIn.start(t, body, who);
}

/** Step 2: the provider sent the window back → the little page for it. Touches no table. */
async function signInReturn(query, opts) {
  return browserSignIn.page(await browserSignIn.finish(query, types.get, opts));
}

/** The types offered, as a form draws them. */
function typesShown() {
  return types.list().filter(canSignIn).map(function(t) {
    return { name: t.name, label: t.label, description: t.description || '', fields: fields.describe(t.fields) };
  });
}

module.exports = {
  ConnectionInfo: ConnectionInfo,
  configure: configure,
  checked: checked,
  shown: shown,
  list: list,
  edit: edit,
  add: add,
  save: save,
  remove: remove,
  test: test,
  testUnsaved: testUnsaved,
  resolve: resolve,
  typesShown: typesShown,
  signInStart: signInStart,
  signInReturn: signInReturn
};
