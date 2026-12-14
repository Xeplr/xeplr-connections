// SIGN IN IN THE BROWSER — a connection whose login is a person signing in
// to a service ("Sign in with Google"), instead of a key or a password typed.
//
// A type asks for it with a field of kind 'signIn' (fields.js):
//   { name: 'account', label: 'Google account', kind: 'signIn', provider: 'google',
//     scopes: ['https://www.googleapis.com/auth/drive.file'], required: true }
// The field's scopes are the type's: a browser never chooses what is asked.
//
// THE HOST sets up each provider once (its own OAuth client, made in the
// provider's console) and the one address the provider sends people back to:
//   configure({ signIn: { returnUrl: 'https://app.example.com/api/connections/sign-in/return',
//                         google: { clientId, clientSecret } } })
// and lets that address through its sign-in gate (base-apis `publicPaths`):
// the person arrives there from Google, without the app's token.
//
// THE FLOW (OAuth 2 "authorization code" with PKCE):
//   1. The form opens a small window and asks POST /sign-in/start
//      { connectionType, field, nonce } (signed in, connections:manage) →
//      { url }: the provider's page, with a STATE sealed with ENCRYPTION_KEY —
//      type, field, who asked, where the form is, the PKCE verifier, ten
//      minutes to live. Nothing is stored: the state carries it all.
//   2. The person signs in at the provider, which sends the window to
//      GET /sign-in/return?code&state (public). The state is opened (a forged
//      or old one is refused), the code is exchanged for a refresh token, and
//      the account's address read from the id token. Back to the form goes a
//      TICKET — the account, sealed, for the one who asked, for an hour — by
//      postMessage to the window that opened it (only to the form's origin)
//      and a BroadcastChannel (when a COOP header cut the opener), with the
//      form's nonce, so only that form takes it. The window closes.
//   3. The ticket is the field's value. Saving (or Test) opens it in the store
//      (open()), and the account { provider, email, refreshToken, scope } is
//      sealed with the rest of the login. It never goes back to a browser.
//
// What a provider is: below, PROVIDERS. `endpoint` holds its addresses so a
// test can point them at a local stand-in; production never sets them.

var crypto = require('crypto');

var STATE_MS = 10 * 60 * 1000;
var TICKET_MS = 60 * 60 * 1000;
var CHANNEL = 'xeplr-sign-in';

var PROVIDERS = {
  google: {
    label: 'Google',
    endpoint: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' },
    // Who signed in: their address, from the id token.
    scopes: ['openid', 'email'],
    // A refresh token every time (offline + consent), and only what is asked.
    params: { access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false' }
  }
};

var _cfg = { returnUrl: null, origins: [], providers: {} };

function refuse(message, code, status) {
  var err = new Error(message);
  err.status = status || 400;
  err.code = code || 'SIGN_IN_REFUSED';
  return err;
}

/** signIn: { returnUrl, origins?, google?: { clientId, clientSecret } } */
function configure(signIn) {
  var s = signIn || {};
  var providers = {};
  Object.keys(PROVIDERS).forEach(function(name) {
    var p = s[name];
    if (!p) return;
    if (!p.clientId || !p.clientSecret) throw new Error('@xeplr/connections: signIn.' + name + ' needs clientId and clientSecret (the app\'s OAuth client).');
    providers[name] = { clientId: String(p.clientId), clientSecret: String(p.clientSecret) };
  });
  if (Object.keys(providers).length && !/^https?:\/\/[^/]+\/./.test(String(s.returnUrl || ''))) {
    throw new Error('@xeplr/connections: signIn.returnUrl is the whole address of the sign-in/return route (https://…/sign-in/return), as given to the provider.');
  }
  _cfg = { returnUrl: s.returnUrl || null, origins: (s.origins || []).map(originOf).filter(Boolean), providers: providers };
}

/** Whether a provider is set up here: a type that needs one that is not, is not offered. */
function ready(provider) { return Boolean(_cfg.providers[provider]); }

/** The host's OAuth client for a provider (for a type's toConnection), or a refusal. */
function client(provider) {
  var c = _cfg.providers[provider];
  if (!c) throw refuse('Signing in with ' + ((PROVIDERS[provider] || {}).label || provider) + ' is not set up in this app.', 'SIGN_IN_NOT_SET_UP', 503);
  return { clientId: c.clientId, clientSecret: c.clientSecret, tokenUrl: PROVIDERS[provider].endpoint.token };
}

function originOf(url) {
  try { var u = new URL(String(url)); return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null; } catch (e) { return null; }
}

function key() {
  var k = process.env.ENCRYPTION_KEY;
  if (!k) throw new Error('@xeplr/connections: ENCRYPTION_KEY is required — sign-ins are sealed with it');
  return k;
}

async function seal(kind, value) {
  var { encrypt } = require('@xeplr/utils/isomorphic/crypto');
  return encrypt(JSON.stringify(Object.assign({ k: kind }, value)), key());
}

/** A sealed value of that kind, still in date — else null (forged, changed, old, another kind). */
async function unsealed(kind, text) {
  if (typeof text !== 'string' || !text || text.length > 8192) return null;
  try {
    var { decrypt } = require('@xeplr/utils/isomorphic/crypto');
    var v = JSON.parse(await decrypt(text, key()));
    if (!v || v.k !== kind || !(v.exp > Date.now())) return null;
    return v;
  } catch (e) {
    return null;
  }
}

function b64url(buf) { return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

/** The signIn field a type declares under that name, or a refusal. */
function fieldOf(type, name) {
  var f = type && (type.fields || []).filter(function(x) { return x.name === name && x.kind === 'signIn'; })[0];
  if (!f) throw refuse('There is no sign-in to do for that.', 'SIGN_IN_UNKNOWN');
  if (!PROVIDERS[f.provider]) throw refuse('Signing in with "' + f.provider + '" is not known here.', 'SIGN_IN_UNKNOWN');
  return f;
}

function scopesOf(f) {
  var seen = {};
  return PROVIDERS[f.provider].scopes.concat(f.scopes || []).filter(function(s) { if (seen[s]) return false; seen[s] = true; return true; });
}

/**
 * Step 1: the provider's page to send the window to.
 * @param {object} type    the connection type (types.get)
 * @param {object} body    { field, nonce }
 * @param {object} who     { by, origin } — the person asking and the form's origin (the request's Origin)
 */
async function start(type, body, who) {
  var b = body || {};
  var f = fieldOf(type, String(b.field || ''));
  var c = client(f.provider);
  var nonce = String(b.nonce || '');
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce)) throw refuse('The form sent no nonce for its sign-in window.', 'SIGN_IN_NONCE');
  var origin = originOf(who && who.origin) || originOf(_cfg.returnUrl);
  var allowed = [originOf(_cfg.returnUrl)].concat(_cfg.origins);
  if (allowed.indexOf(origin) === -1) throw refuse('This app may not sign in from ' + origin + '.', 'SIGN_IN_ORIGIN', 403);
  var verifier = b64url(crypto.randomBytes(32));
  var state = await seal('state', {
    t: type.name, f: f.name, by: (who && who.by) || null, o: origin, n: nonce, v: verifier, exp: Date.now() + STATE_MS
  });
  var p = PROVIDERS[f.provider];
  var q = new URLSearchParams(Object.assign({
    client_id: c.clientId,
    redirect_uri: _cfg.returnUrl,
    response_type: 'code',
    scope: scopesOf(f).join(' '),
    state: state,
    code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256'
  }, p.params));
  return { url: p.endpoint.authorize + '?' + q.toString() };
}

/** The payload of a JWT (the id token, straight from the provider over TLS: not re-checked). */
function claimsOf(idToken) {
  try { return JSON.parse(Buffer.from(String(idToken).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()); } catch (e) { return {}; }
}

async function exchange(f, code, verifier, opts) {
  var c = client(f.provider);
  var res;
  try {
    res = await fetch(PROVIDERS[f.provider].endpoint.token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code: code, redirect_uri: _cfg.returnUrl,
        client_id: c.clientId, client_secret: c.clientSecret, code_verifier: verifier
      }).toString(),
      signal: AbortSignal.timeout((opts && opts.timeoutMs) || 15000)
    });
  } catch (e) {
    throw refuse(PROVIDERS[f.provider].label + ' did not answer. Try again.', 'SIGN_IN_UNREACHABLE', 502);
  }
  var body = await res.json().catch(function() { return {}; });
  if (!res.ok) throw refuse(PROVIDERS[f.provider].label + ' refused the sign-in (' + (body.error_description || body.error || res.status) + '). Try again.', 'SIGN_IN_FAILED', 502);
  if (!body.refresh_token) throw refuse(PROVIDERS[f.provider].label + ' gave no lasting sign-in. Try again.', 'SIGN_IN_FAILED', 502);
  var granted = String(body.scope || '').split(/\s+/).filter(Boolean);
  var missing = (f.scopes || []).filter(function(s) { return granted.length && granted.indexOf(s) === -1; });
  if (missing.length) throw refuse('Access was not allowed. Sign in again and tick the box that lets this app ' + (f.allowWords || 'use the account') + '.', 'SIGN_IN_SCOPE');
  var email = claimsOf(body.id_token).email;
  if (!email) throw refuse(PROVIDERS[f.provider].label + ' did not say which account signed in. Try again.', 'SIGN_IN_FAILED', 502);
  return { provider: f.provider, email: String(email), refreshToken: String(body.refresh_token), scope: granted.join(' ') || scopesOf(f).join(' ') };
}

/**
 * Step 2: the provider sent the window back. → { origin, message } to post to
 * the form, or { error } (in words) when there is no form to post to.
 * @param {(name: string) => object|null} typeNamed  types.get
 */
async function finish(query, typeNamed, opts) {
  var q = query || {};
  var state = await unsealed('state', String(q.state || ''));
  if (!state) return { error: 'This sign-in is too old, or did not start here. Close this window and press Sign in again.' };
  var reply = function(m) { return { origin: state.o, message: Object.assign({ type: CHANNEL, nonce: state.n }, m) }; };
  if (q.error) return reply({ error: q.error === 'access_denied' ? 'You did not allow it. Press Sign in again to try once more.' : 'The sign-in stopped (' + String(q.error).slice(0, 80) + ').' });
  try {
    var f = fieldOf(typeNamed(state.t), state.f);
    var account = await exchange(f, String(q.code || ''), state.v, opts);
    var ticket = await seal('ticket', { t: state.t, f: state.f, by: state.by, a: account, exp: Date.now() + TICKET_MS });
    return reply({ ticket: ticket, email: account.email });
  } catch (err) {
    return reply({ error: err.message });
  }
}

/**
 * Step 3, in the store: a field's ticket → the account it carries. Anything
 * else (a ticket of another type, field or person, an old one) is refused.
 */
async function open(ticket, typeName, fieldName, by) {
  var v = await unsealed('ticket', ticket);
  if (!v) throw refuse('That sign-in has run out (an hour). Press Sign in again.', 'SIGN_IN_EXPIRED');
  if (v.t !== typeName || v.f !== fieldName || (v.by && by && String(v.by) !== String(by))) {
    throw refuse('That sign-in was not made for this. Press Sign in again.', 'SIGN_IN_REFUSED');
  }
  return Object.assign({}, v.a, { signedInAt: new Date().toISOString() });
}

/** The little page the provider sends the window back to: hands the answer to the form, then closes. */
function page(out) {
  var nonce = b64url(crypto.randomBytes(16));
  var data = JSON.stringify({ origin: out.origin || null, message: out.message || null, error: out.error || (out.message && out.message.error) || null, channel: CHANNEL })
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  var html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
    '<title>Signing in</title><style>body{font:15px system-ui,sans-serif;margin:3em auto;max-width:28em;padding:0 1em;color:#222}</style></head>' +
    '<body><p id="m">Signed in. This window closes by itself.</p><script nonce="' + nonce + '">(function(){' +
    'var d=' + data + ',m=document.getElementById("m");' +
    'if(d.error)m.textContent=d.error;' +
    'if(!d.message)return;' +
    'var sent=false;' +
    'try{if(window.opener&&!window.opener.closed){window.opener.postMessage(d.message,d.origin);sent=true;}}catch(e){}' +
    'try{if(location.origin===d.origin){var c=new BroadcastChannel(d.channel);c.postMessage(d.message);c.close();sent=true;}}catch(e){}' +
    'if(!sent){m.textContent="Signed in, but the form that asked is gone. Close this window and press Sign in again.";return;}' +
    'if(!d.error)setTimeout(function(){window.close();},50);' +
    '})();</script></body></html>';
  return {
    html: html,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-" + nonce + "'; frame-ancestors 'none'",
      // The opener stays reachable after the provider's pages.
      'cross-origin-opener-policy': 'unsafe-none'
    }
  };
}

module.exports = {
  configure: configure,
  ready: ready,
  client: client,
  start: start,
  finish: finish,
  open: open,
  page: page,
  PROVIDERS: PROVIDERS,
  CHANNEL: CHANNEL
};
