// ANOTHER SYSTEM'S API: its address and how to sign in.
//
// Saved login — exactly what @xeplr/actions' http-request takes as
// `connection`, so it is handed over as it is:
//   { baseUrl, testPath?, headers?, auth: { type, ... } }
// auth.type: none | apiKey | bearer | basic | login (a login call first) |
// oauth2 (client credentials). The fields of each are below; only the chosen
// kind's are saved.

var fields = require('./fields');

var AUTH = [
  { value: 'none', label: 'No sign-in' },
  { value: 'apiKey', label: 'API key' },
  { value: 'bearer', label: 'Token' },
  { value: 'basic', label: 'Username and password' },
  { value: 'login', label: 'Login call first' },
  { value: 'oauth2', label: 'OAuth2 (client credentials)' }
];

function on(kind) { return { 'auth.type': kind }; }

module.exports = {
  name: 'api',
  label: 'API',
  description: 'Another system\'s API: its address and how to sign in.',
  fields: [
    { name: 'baseUrl', label: 'Address', required: true, placeholder: 'https://api.example.com/v2' },
    { name: 'auth.type', label: 'Sign in with', kind: 'select', options: AUTH, default: 'none', required: true },

    { name: 'auth.in', label: 'Sent in', kind: 'select', options: [{ value: 'header', label: 'a header' }, { value: 'query', label: 'the address' }], default: 'header', when: on('apiKey') },
    { name: 'auth.name', label: 'Named', placeholder: 'X-API-Key', required: true, when: on('apiKey') },
    { name: 'auth.value', label: 'Key', kind: 'secret', required: true, when: on('apiKey') },

    { name: 'auth.token', label: 'Token', kind: 'secret', required: true, when: on('bearer') },

    { name: 'auth.username', label: 'Username', required: true, when: on('basic') },
    { name: 'auth.password', label: 'Password', kind: 'secret', required: true, when: on('basic') },

    { name: 'auth.url', label: 'Login address', placeholder: '/auth/login', required: true, help: 'A path on the API, or a whole address.', when: on('login') },
    { name: 'auth.body', label: 'What to send (JSON)', kind: 'json', placeholder: '{ "username": "…", "password": "…" }', when: on('login') },
    { name: 'auth.bodyType', label: 'Sent as', kind: 'select', options: [{ value: 'json', label: 'JSON' }, { value: 'form', label: 'a form' }], default: 'json', when: on('login') },
    { name: 'auth.tokenPath', label: 'Token in the answer at', placeholder: 'data.token', required: true, when: on('login') },
    { name: 'auth.expiresInPath', label: 'Seconds it lasts, at', placeholder: 'data.expires_in', when: on('login') },
    { name: 'auth.lastsSeconds', label: 'Lasts (seconds), when the answer does not say', kind: 'number', when: on('login') },
    { name: 'auth.header', label: 'Sent back in the header', placeholder: 'Authorization', when: on(['login', 'oauth2']) },
    { name: 'auth.prefix', label: 'Before the token', placeholder: 'Bearer', help: 'e.g. "Token" — empty: Bearer.', when: on(['login', 'oauth2']) },
    { name: 'auth.refreshUrl', label: 'Refresh address', placeholder: '/auth/refresh', when: on('login') },
    { name: 'auth.refreshTokenPath', label: 'Refresh token in the answer at', placeholder: 'refresh_token', when: on('login') },

    { name: 'auth.tokenUrl', label: 'Token address', placeholder: 'https://login.example.com/oauth2/token', required: true, when: on('oauth2') },
    { name: 'auth.clientId', label: 'Client ID', required: true, when: on('oauth2') },
    { name: 'auth.clientSecret', label: 'Client secret', kind: 'secret', required: true, when: on('oauth2') },
    { name: 'auth.scope', label: 'Scope', placeholder: 'read', when: on('oauth2') },

    { name: 'testPath', label: 'Test with', placeholder: '/', help: 'A path Test calls. Any answer but a refused sign-in counts.' },
    { name: 'headers', label: 'Extra headers (JSON)', kind: 'json', placeholder: '{ "X-Tenant": "acme" }' }
  ],

  check: function(login) {
    login.baseUrl = String(login.baseUrl || '').replace(/\/+$/, '');
    if (!/^https?:\/\/[^\s/]+/i.test(login.baseUrl)) throw fields.refuse('The address starts with https:// (or http://), e.g. https://api.example.com/v2.');
    if (login.headers !== undefined && (!login.headers || typeof login.headers !== 'object' || Array.isArray(login.headers))) {
      throw fields.refuse('Extra headers are an object, e.g. { "X-Tenant": "acme" }.');
    }
    if (login.auth && login.auth.body !== undefined && (typeof login.auth.body !== 'object' || login.auth.body === null)) {
      throw fields.refuse('What to send is a JSON object.');
    }
    return login;
  },

  summary: function(login) {
    var kind = AUTH.filter(function(a) { return a.value === (login.auth && login.auth.type); })[0];
    return login.baseUrl + (kind && kind.value !== 'none' ? ' · ' + kind.label : '');
  },

  toConnection: function(login) { return login; },

  // Signs in (a login call or OAuth gets its token) and calls the test path.
  test: async function(login, columns, opts) {
    var actions = require('@xeplr/actions');
    var res = await actions.runAction(actions.builtins.httpRequest, {
      connection: login, method: 'GET', path: login.testPath || '/', failOnError: false, retries: 0, timeoutMs: (opts && opts.timeoutMs) || 15000
    }, { system: { signal: opts && opts.signal } });
    if (res.status !== 'success') throw new Error((res.error && res.error.message) || 'Could not reach the API');
    var status = res.output.status;
    if (status === 401 || status === 403) throw new Error('The API refused the sign-in (' + status + ').');
    if (status >= 500) throw new Error('The API answered ' + status + '.');
    return 'Reached ' + login.baseUrl + ' (it answered ' + status + ')';
  },

  AUTH: AUTH
};
