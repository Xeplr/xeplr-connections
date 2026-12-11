// SLACK: a Slack bot, by its token. Posting, the channel list and the token
// check are @xeplr/utils' Slack client; this type only keeps the token
// (sealed, like every secret here) and says whether Slack takes it.
//
// Saved login: { token } — the Slack app's "Bot User OAuth Token" (xoxb-…).
// What a step gets: { token, endpoint? } — hand it to utils.slack.create().
//
// Off unless an app lists it (`configure({ types: [..., 'slack'] })`): only
// apps that post to Slack offer it.

var fields = require('./fields');

// Slack's Web API. A property so a test can point it at a local server.
var endpoint = { api: null };

function toConnection(login) {
  var out = { token: login.token };
  if (endpoint.api) out.endpoint = endpoint.api;
  return out;
}

module.exports = {
  name: 'slack',
  label: 'Slack',
  description: 'A Slack bot: posts messages into your workspace\'s channels.',
  fields: [
    { name: 'token', label: 'Bot token', kind: 'secret', required: true, placeholder: 'xoxb-…',
      help: 'In your Slack app: OAuth & Permissions → Bot User OAuth Token. Give the app chat:write, chat:write.public, channels:read and groups:read, and install it in the workspace.' }
  ],

  check: function(login) {
    login.token = String(login.token || '').trim();
    if (!/^xoxb-[A-Za-z0-9-]+$/.test(login.token)) {
      throw fields.refuse('A bot token starts with xoxb- (OAuth & Permissions → Bot User OAuth Token). A user token (xoxp-) or an app token (xapp-) cannot post as the bot.', 'TOKEN_INVALID');
    }
    return login;
  },

  summary: function() { return 'Slack bot'; },

  toConnection: toConnection,

  // Whether Slack takes the token, and which workspace and bot it is.
  test: async function(login, columns, opts) {
    var slack = require('@xeplr/utils').slack;
    var c = toConnection(login);
    var who = await slack.create({ token: c.token, endpoint: c.endpoint, retries: 0, timeoutMs: (opts && opts.timeoutMs) || 15000 })
      .check({ signal: opts && opts.signal });
    return 'Connected to ' + (who.team || 'the workspace') + ' as ' + (who.botName || 'the bot');
  },

  endpoint: endpoint
};
