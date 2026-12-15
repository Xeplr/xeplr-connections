// META ADS: a system user's token; the address (API version included) is
// worked out HERE, so moving to Meta's next version is one line and every
// saved connection follows.
//
// Saved login: { token } — a system user's token from Meta Business Settings,
// with ads_read, the system user assigned to the ad accounts. It does not run
// out, so there is no sign-in flow.
//
// What an action gets: an API connection ({ baseUrl, auth: bearer }) for
// http-request and @xeplr/actions' meta-ads reader.

var fields = require('./fields');

// The Graph / Marketing API version. Meta supports each for about two years;
// move it on with the meta-ads reader (@xeplr/actions) in mind.
var API_VERSION = 'v26.0';

// Where Meta answers. A property so a test can point it at a local server.
var endpoint = { origin: 'https://graph.facebook.com' };

// Meta's account_status numbers, in words.
var ACCOUNT_STATUS = { 1: 'active', 2: 'disabled', 3: 'unsettled', 7: 'pending risk review', 8: 'pending settlement',
  9: 'in grace period', 100: 'pending closure', 101: 'closed', 201: 'any active', 202: 'any closed' };

function toConnection(login) {
  return { baseUrl: endpoint.origin + '/' + API_VERSION, auth: { type: 'bearer', token: login.token } };
}

async function get(login, path, query, opts) {
  var actions = require('@xeplr/actions');
  var res = await actions.runAction(actions.builtins.httpRequest, {
    connection: toConnection(login), method: 'GET', path: path, query: query,
    failOnError: false, retries: 0, timeoutMs: (opts && opts.timeoutMs) || 15000
  }, { system: { signal: opts && opts.signal } });
  if (res.status !== 'success') throw new Error((res.error && res.error.message) || 'Could not reach Meta');
  return { status: res.output.status, body: res.output.body || {} };
}

/** Meta's own reason, in words a person can act on. */
function refused(got) {
  var e = got.body && got.body.error;
  if (!e) return new Error('Meta answered ' + got.status + '.');
  var why = e.error_user_msg || e.message || 'refused';
  var code = Number(e.code);
  if (code === 190) return new Error('Meta refused the token: ' + why + ' Generate a new one for the system user and save it here.');
  if (code === 10 || code === 200 || (code >= 200 && code < 300)) {
    return new Error('Meta refused: ' + why + ' The token needs the ads_read permission.');
  }
  return new Error('Meta answered: ' + why);
}

/**
 * The ad accounts this token can read: [{ id: 'act_…', accountId, name, currency, timezone, status }].
 * Every page (Meta's paging.next), up to `max` (default 1000).
 */
async function adAccounts(login, opts) {
  var max = (opts && opts.max) || 1000;
  var out = [];
  var path = '/me/adaccounts';
  var query = { fields: 'account_id,name,currency,timezone_name,account_status', limit: 200 };
  while (path && out.length < max) {
    var got = await get(login, path, query, opts);
    if (got.status >= 300 || got.body.error) throw refused(got);
    (got.body.data || []).forEach(function(a) {
      out.push({ id: a.id || ('act_' + a.account_id), accountId: String(a.account_id || '').replace(/^act_/, ''), name: a.name,
        currency: a.currency, timezone: a.timezone_name, status: ACCOUNT_STATUS[a.account_status] || String(a.account_status || '') });
    });
    var next = got.body.paging && got.body.paging.next;
    if (!next || !(got.body.data || []).length) break;
    // paging.next is a whole address on Meta's own host; http-request checks that.
    path = next;
    query = undefined;
  }
  return out.slice(0, max);
}

module.exports = {
  name: 'meta_ads',
  label: 'Meta Ads',
  description: 'Facebook and Instagram ad accounts: campaigns, ad sets, ads and their results.',
  fields: [
    { name: 'token', label: 'System user token', kind: 'secret', required: true, placeholder: 'EAA…',
      help: 'Meta Business Settings → Users → System users → pick one (or add one) → Assign assets: the ad accounts, ' +
        'with "View performance" → Generate new token: your app, never expires, permission ads_read.' }
  ],

  check: function(login) {
    login.token = String(login.token || '').trim().replace(/^Bearer\s+/i, '');
    if (/\s/.test(login.token)) throw fields.refuse('The token is one word with no spaces: paste it again, all of it.', 'TOKEN_INVALID');
    return login;
  },

  summary: function() { return 'Graph API ' + API_VERSION; },

  toConnection: toConnection,

  // Who the token is, whether it may read ads, and which ad accounts it sees:
  // a sync needs all three, so they are said here and not on the first sync.
  test: async function(login, columns, opts) {
    var me = await get(login, '/me', { fields: 'id,name' }, opts);
    if (me.status >= 300 || me.body.error) throw refused(me);
    var who = me.body.name || me.body.id || 'the token';
    var perms = await get(login, '/me/permissions', undefined, opts);
    if (perms.status < 300 && Array.isArray(perms.body.data)) {
      var granted = perms.body.data.filter(function(p) { return p.status === 'granted'; }).map(function(p) { return p.permission; });
      if (granted.indexOf('ads_read') === -1 && granted.indexOf('ads_management') === -1) {
        throw new Error('Signed in as ' + who + ', but the token cannot read ads. Generate it again with the ads_read permission ticked.');
      }
    }
    var accounts = await adAccounts(login, opts);
    if (!accounts.length) {
      throw new Error('Signed in as ' + who + ', but it sees no ad accounts. In Business Settings → System users → Assign assets, ' +
        'give it the ad accounts with "View performance".');
    }
    var names = accounts.slice(0, 3).map(function(a) { return a.name || a.id; }).join(', ');
    return 'Connected as ' + who + ': ' + accounts.length + ' ad account' + (accounts.length === 1 ? '' : 's') +
      ' (' + names + (accounts.length > 3 ? ', …' : '') + ')';
  },

  adAccounts: adAccounts,
  get: get,
  API_VERSION: API_VERSION,
  endpoint: endpoint
};
