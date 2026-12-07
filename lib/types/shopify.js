// SHOPIFY: a shop and a key; the address (API version included) is worked out
// HERE, so moving to Shopify's next version is one line and every saved
// connection follows.
//
// Saved login (as BI saved it): { shop, clientId, clientSecret } — an app
// installed on the store, signing in by client credentials — or
// { shop, accessToken }. What an action gets: an API connection
// ({ baseUrl, auth }) for http-request and the shopify-analytics reader.

var fields = require('./fields');

// Shopify's Admin API version. Shopify supports each for a year; move it on
// with the analytics reader (@xeplr/actions shopify-analytics) in mind.
var API_VERSION = '2026-10';

// Where a shop answers. A property so a test can point it at a local server.
var endpoint = { origin: function(host) { return 'https://' + host; } };

/**
 * The store's own address, from whatever was typed: "acme", "acme.myshopify.com",
 * "https://acme.myshopify.com/admin". Only a *.myshopify.com address: the API
 * answers there, never on the store's own domain.
 */
function shopHost(value) {
  var s = String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '');
  if (s && s.indexOf('.') === -1) s += '.myshopify.com';
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(s)) {
    throw fields.refuse('The shop address is the store\'s myshopify.com address, e.g. acme.myshopify.com ' +
      '(Shopify admin → Settings → Domains shows it), not "' + String(value || '').trim() + '".', 'SHOP_INVALID');
  }
  return s;
}

function toConnection(login) {
  var origin = endpoint.origin(shopHost(login.shop));
  var auth = login.accessToken
    ? { type: 'apiKey', in: 'header', name: 'X-Shopify-Access-Token', value: login.accessToken }
    // A token for 24 hours, renewed by @xeplr/actions' signIn when it runs out.
    : { type: 'oauth2', tokenUrl: origin + '/admin/oauth/access_token', clientId: login.clientId,
        clientSecret: login.clientSecret, header: 'X-Shopify-Access-Token', prefix: '' };
  return { baseUrl: origin + '/admin/api/' + API_VERSION, auth: auth };
}

module.exports = {
  name: 'shopify',
  label: 'Shopify',
  description: 'A Shopify store: its sales, orders and reports.',
  fields: [
    { name: 'shop', label: 'Shop address', required: true, placeholder: 'acme.myshopify.com', help: 'The store\'s myshopify.com address (Shopify admin → Settings → Domains).' },
    { name: 'signIn', label: 'Sign in with', kind: 'select', virtual: true, default: 'app',
      options: [{ value: 'app', label: 'An app (client ID and secret)' }, { value: 'token', label: 'An access token' }] },
    { name: 'clientId', label: 'Client ID', required: true, when: { signIn: 'app' }, help: 'From the app in the Shopify Dev Dashboard, installed on this store with read_reports.' },
    { name: 'clientSecret', label: 'Client secret', kind: 'secret', required: true, when: { signIn: 'app' } },
    { name: 'accessToken', label: 'Access token', kind: 'secret', required: true, placeholder: 'shpat_…', when: { signIn: 'token' } }
  ],

  check: function(login) {
    login.shop = shopHost(login.shop);
    return login;
  },

  // Which way it signs in, for an edit form (it is not saved, only seen).
  formValues: function(login) { return { signIn: login.accessToken ? 'token' : 'app' }; },

  summary: function(login) { return login.shop; },

  toConnection: toConnection,

  // Who the store is, and whether the app may read reports (read_reports):
  // a sync needs it, so it is said here and not on the first sync.
  test: async function(login, columns, opts) {
    var actions = require('@xeplr/actions');
    var res = await actions.runAction(actions.builtins.httpRequest, {
      connection: toConnection(login), method: 'POST', path: '/graphql.json',
      body: { query: '{ shop { name } currentAppInstallation { accessScopes { handle } } }' },
      failOnError: false, retries: 0, timeoutMs: (opts && opts.timeoutMs) || 15000
    }, { system: { signal: opts && opts.signal } });
    if (res.status !== 'success') throw new Error((res.error && res.error.message) || 'Could not reach Shopify');
    var status = res.output.status;
    var body = res.output.body || {};
    if (status === 401 || status === 403) throw new Error('Shopify refused the sign-in (' + status + '). Check the client ID and secret, and that the app is installed on this store.');
    if (status === 404) throw new Error('Shopify has no store at this address.');
    if (status >= 300) throw new Error('Shopify answered ' + status + '.');
    if (body.errors && body.errors.length) throw new Error('Shopify answered: ' + body.errors.map(function(e) { return e.message; }).join('; '));
    var data = body.data || {};
    var name = data.shop && data.shop.name;
    var scopes = ((data.currentAppInstallation && data.currentAppInstallation.accessScopes) || []).map(function(s) { return s.handle; });
    if (scopes.indexOf('read_reports') === -1) {
      throw new Error('Connected to ' + (name || 'the store') + ', but the app cannot read reports. ' +
        'Give it the read_reports access in the Dev Dashboard, release that version and install it again.');
    }
    return 'Connected to ' + (name || 'the store');
  },

  API_VERSION: API_VERSION,
  endpoint: endpoint,
  shopHost: shopHost
};
