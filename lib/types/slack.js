// SLACK: how this app posts into a Slack workspace — one of two ways, chosen
// on the form ("Posts with"):
//
//   bot      a Slack bot, by its token: posts in ANY channel it is in, lists
//            them for a dropdown, and Slack answers with the message's id.
//            Saved login: { postsWith: 'bot', token } — "Bot User OAuth Token" (xoxb-…).
//            A step gets { postsWith: 'bot', token, endpoint? } → utils.slack.create().
//   webhook  an incoming webhook: an address Slack made for ONE channel. No
//            channel to pick (the address is the channel), no list, no id back.
//            Saved login: { postsWith: 'webhook', webhookUrl }.
//            A step gets { postsWith: 'webhook', webhookUrl, origin? } → utils.slack.webhook().
//
// A login saved before the choice existed has only a token: it is a bot.
// Posting, the channel list and the checks are @xeplr/utils' Slack client;
// this type keeps the secret (sealed, like every secret here) and says
// whether Slack takes it.
//
// Off unless an app lists it (`configure({ types: [..., 'slack'] })`): only
// apps that post to Slack offer it.

var fields = require('./fields');

// Slack's addresses. Properties so a test can point them at local servers;
// production never sets them.
var endpoint = { api: null, webhooks: null };

var WEBHOOK_ORIGIN = 'https://hooks.slack.com';

function postsWith(login) {
  return login && login.postsWith === 'webhook' ? 'webhook' : 'bot';
}

function toConnection(login) {
  if (postsWith(login) === 'webhook') {
    var hook = { postsWith: 'webhook', webhookUrl: login.webhookUrl };
    if (endpoint.webhooks) {
      // The saved address, on the test server: same path.
      hook.webhookUrl = endpoint.webhooks + String(login.webhookUrl).slice(WEBHOOK_ORIGIN.length);
      hook.origin = endpoint.webhooks;
    }
    return hook;
  }
  var out = { postsWith: 'bot', token: login.token };
  if (endpoint.api) out.endpoint = endpoint.api;
  return out;
}

module.exports = {
  name: 'slack',
  label: 'Slack',
  description: 'Posts messages into your Slack workspace — as a bot (any channel it is in) or through a webhook (one channel).',
  fields: [
    { name: 'postsWith', label: 'Posts with', kind: 'select', default: 'bot', required: true,
      options: [
        { value: 'bot', label: 'A bot (one connection, any channel)' },
        { value: 'webhook', label: 'A webhook (one channel)' }
      ] },
    { name: 'token', label: 'Bot token', kind: 'secret', required: true, placeholder: 'xoxb-…', when: { postsWith: 'bot' },
      help: 'In your Slack app: OAuth & Permissions → Bot User OAuth Token. Give the app chat:write, chat:write.public, channels:read and groups:read, and install it in the workspace.' },
    { name: 'webhookUrl', label: 'Webhook address', kind: 'secret', required: true, placeholder: 'https://hooks.slack.com/services/…', when: { postsWith: 'webhook' },
      help: 'In your Slack app: Incoming Webhooks → Add New Webhook to Workspace → pick the channel → copy the Webhook URL. It posts only to that channel.' }
  ],

  check: function(login) {
    if (postsWith(login) === 'webhook') {
      login.postsWith = 'webhook';
      login.webhookUrl = String(login.webhookUrl || '').trim();
      delete login.token;
      if (!/^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_\-/]+$/.test(login.webhookUrl)) {
        throw fields.refuse('A Slack webhook address starts with https://hooks.slack.com/services/ (the Slack app → Incoming Webhooks → Webhook URL).', 'WEBHOOK_INVALID');
      }
      return login;
    }
    login.postsWith = 'bot';
    login.token = String(login.token || '').trim();
    delete login.webhookUrl;
    if (!/^xoxb-[A-Za-z0-9-]+$/.test(login.token)) {
      throw fields.refuse('A bot token starts with xoxb- (OAuth & Permissions → Bot User OAuth Token). A user token (xoxp-) or an app token (xapp-) cannot post as the bot.', 'TOKEN_INVALID');
    }
    return login;
  },

  summary: function(login) { return postsWith(login) === 'webhook' ? 'Slack webhook (one channel)' : 'Slack bot'; },

  toConnection: toConnection,
  postsWith: postsWith,

  // Whether Slack takes it. A bot: which workspace and bot it is. A webhook
  // has no "who am I": it is sent an EMPTY message, which Slack refuses with
  // `no_text` when it knows the address — so nothing appears in the channel.
  test: async function(login, columns, opts) {
    var slack = require('@xeplr/utils').slack;
    var c = toConnection(login);
    var timeoutMs = (opts && opts.timeoutMs) || 15000;
    if (c.postsWith === 'webhook') {
      try {
        await slack.webhook({ url: c.webhookUrl, origin: c.origin, retries: 0, timeoutMs: timeoutMs }).post({ text: '' }, { signal: opts && opts.signal });
      } catch (err) {
        if (err.code === 'no_text' || err.code === 'invalid_payload') return 'Slack knows this webhook address';
        throw err;
      }
      return 'Slack knows this webhook address';
    }
    var who = await slack.create({ token: c.token, endpoint: c.endpoint, retries: 0, timeoutMs: timeoutMs })
      .check({ signal: opts && opts.signal });
    return 'Connected to ' + (who.team || 'the workspace') + ' as ' + (who.botName || 'the bot');
  },

  endpoint: endpoint
};
