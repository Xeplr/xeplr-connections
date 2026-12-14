// THE CONNECTIONS' ROUTES — mounted where the host says (e.g. /api/connections),
// behind its sign-in and company scope. A secret goes in and never comes out.
//
//   GET    /types       the types offered, with their fields — the form draws these
//   GET    /            every connection (never a login); ?type=google_sheets or ?type=api,shopify
//   GET    /:id         one, for its edit form: values minus secrets (secretsSet names them)
//   POST   /            { label, connectionType, values } — add one
//   PATCH  /:id         { label, values } — an empty secret keeps the saved one
//   DELETE /:id         remove it, unless the host says something uses it (409, naming what)
//   POST   /test        { connectionType, values, id? } — try it before saving → { ok, message }
//   POST   /:id/test    try a saved one → { ok, message }; its status is kept
//   POST   /sign-in/start   { connectionType, field, nonce } → { url }: a "Sign in
//                        with …" window's first page (lib/browserSignIn.js)
//   GET    /sign-in/return  PUBLIC — where the provider sends that window back;
//                        the host lets it through its gate (publicPaths)
//
// Each route checks its permission with the host's requireApi; the names are
// API below, inserted by migrations-auth/connections_0001_access.sql.
// A test stops when the person leaves (the request closes): its signal
// reaches the database or the call.

var express = require('express');
var store = require('./store');

var API = {
  list: 'List connections',
  save: 'Save a connection',
  remove: 'Remove a connection',
  test: 'Test a connection',
  // Trying a login before it is saved calls whatever address was typed: only
  // for those who may save one.
  tryNew: 'Try a new connection',
  // Signing in to a service for a connection ("Sign in with Google"):
  // the start of adding one, so for those who may save one.
  signIn: 'Sign in for a connection'
};

function who(req) { return (req.user && (req.user.id || req.user.email)) || null; }
function ipOf(req) { return req.ip || (req.socket && req.socket.remoteAddress) || null; }

function answer(fn) {
  return function(req, res, next) {
    Promise.resolve().then(function() { return fn(req, res); }).then(function(out) {
      if (!res.headersSent) res.json(out === undefined ? { ok: true } : out);
    }).catch(function(err) { if (!res.headersSent) next(err); });
  };
}

/** A signal that fires when the person stops waiting (the request closes early). */
function stopWhenGone(req, res) {
  var ctl = new AbortController();
  res.on('close', function() { if (!res.writableFinished) ctl.abort(new Error('The request was closed')); });
  return ctl.signal;
}

/**
 * @param {{ requireApi: (name: string) => Function,
 *           audit?: (entry: { userId, ip, action, label, ok, error? }) => any }} opts
 */
function router(opts) {
  if (!opts || typeof opts.requireApi !== 'function') throw new Error('@xeplr/connections router: pass { requireApi } — each route checks its permission');
  var requireApi = opts.requireApi;
  var audit = opts.audit || function() {};
  var r = express.Router();

  // A change goes in the host's audit log, worked or not — by name, never a login.
  function change(action, fn) {
    return answer(async function(req) {
      var label = (req.body && req.body.label) || req.params.id || null;
      try {
        var out = await fn(req);
        await audit({ userId: who(req), ip: ipOf(req), action: action, label: (out && out.label) || label, ok: true });
        return out;
      } catch (err) {
        await audit({ userId: who(req), ip: ipOf(req), action: action, label: label, ok: false, error: err.message });
        throw err;
      }
    });
  }

  r.get('/types', requireApi(API.list), answer(function() {
    return { dataArray: store.typesShown() };
  }));
  r.get('/', requireApi(API.list), answer(async function(req) {
    var type = req.query.type ? String(req.query.type).split(',') : null;
    return { dataArray: await store.list(type) };
  }));
  r.post('/test', requireApi(API.tryNew), answer(function(req, res) {
    return store.testUnsaved(req.body, { signal: stopWhenGone(req, res), by: who(req) });
  }));
  r.post('/sign-in/start', requireApi(API.signIn), answer(function(req) {
    return store.signInStart(req.body, { by: who(req), origin: req.get('origin') });
  }));
  // No requireApi: the person comes back from the provider without the app's
  // token. The sealed state is what lets them in; nothing here reads a table.
  r.get('/sign-in/return', function(req, res, next) {
    store.signInReturn(req.query).then(function(out) {
      res.status(200).set(out.headers).send(out.html);
    }).catch(next);
  });
  r.get('/:id', requireApi(API.list), answer(function(req) { return store.edit(req.params.id); }));
  r.post('/', requireApi(API.save), change('connection-add', function(req) { return store.add(req.body, who(req)); }));
  r.patch('/:id', requireApi(API.save), change('connection-edit', function(req) { return store.save(req.params.id, req.body, who(req)); }));
  r.delete('/:id', requireApi(API.remove), change('connection-remove', function(req) { return store.remove(req.params.id); }));
  r.post('/:id/test', requireApi(API.test), answer(function(req, res) {
    return store.test(req.params.id, { signal: stopWhenGone(req, res) });
  }));
  return r;
}

module.exports = { router: router, API: API };
