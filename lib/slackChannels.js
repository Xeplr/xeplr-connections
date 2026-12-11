// WHERE A SLACK MESSAGE CAN GO — across every saved Slack connection, for a
// channel box: each bot's channels (asked of Slack, kept a minute so typing
// does not ask at every pause — read again when older, no timer), and each
// webhook as the one choice it is (its address is its channel).
//
//   find(q, { signal })         → { channels: [{ name, channelId, connectionId,
//                                   connectionLabel, isPrivate, viaWebhook }],
//                                   problems: ['Bot X: why'], connections: n }
//   pick(typed, { connectionId, channelId }, { signal })
//                               → the one choice `typed` names, preferring the
//                                 one already chosen; null when none
//   functions                   screen functions an app registers with
//                               @xeplr/actions: `slackChannels` (suggest)
//
// The connection is resolved here (store.resolve) and never leaves: only its
// id and label go back.

var store = require('./store');

var KEEP_MS = 60000;
var cache = new Map();

function utilsSlack() {
  return require('@xeplr/utils').slack;
}

async function channelsOf(id, login, signal) {
  var hit = cache.get(id);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.list;
  var list = await utilsSlack().create({ token: login.token, endpoint: login.endpoint }).channels({ signal: signal });
  cache.set(id, { at: Date.now(), list: list });
  return list;
}

async function find(q, opts) {
  var signal = opts && opts.signal;
  var want = String(q || '').replace(/^#/, '').trim().toLowerCase();
  var saved = await store.list(['slack']);
  var found = [];
  var problems = [];
  for (var i = 0; i < saved.length; i++) {
    var s = saved[i];
    try {
      var login = await store.resolve(s.id);
      if (login && login.postsWith === 'webhook') {
        if (!want || String(s.label || '').toLowerCase().indexOf(want) !== -1) {
          found.push({ name: s.label, channelId: '', connectionId: s.id, connectionLabel: s.label, isPrivate: false, viaWebhook: true });
        }
        continue;
      }
      (await channelsOf(s.id, login || {}, signal)).forEach(function(c) {
        if (!want || c.name.toLowerCase().indexOf(want) !== -1) {
          found.push({ name: c.name, channelId: c.id, connectionId: s.id, connectionLabel: s.label, isPrivate: c.isPrivate, viaWebhook: false });
        }
      });
    } catch (err) {
      if (signal && signal.aborted) throw err;
      problems.push(s.label + ': ' + err.message);
    }
  }
  return { channels: found, problems: problems, connections: saved.length };
}

async function pick(typed, chosen, opts) {
  var name = String(typed || '').replace(/^#/, '').trim().toLowerCase();
  if (!name) return null;
  var found = await find(name, opts);
  var exact = found.channels.filter(function(c) { return c.name.toLowerCase() === name; });
  var c = chosen || {};
  var mine = exact.filter(function(x) { return x.connectionId === c.connectionId && (x.viaWebhook || x.channelId === c.channelId); });
  var hit = mine[0] || exact[0] || null;
  return hit ? Object.assign({ problems: found.problems, connections: found.connections }, hit) : { none: true, problems: found.problems, connections: found.connections };
}

/** How a channel box shows a choice: "#shipments", or a webhook's name. */
function shownAs(c) {
  return c.viaWebhook ? c.name : '#' + c.name;
}

var functions = [{
  name: 'slackChannels',
  event: 'suggest',
  description: 'Where a Slack message can go: the channels each saved Slack bot sees, and each Slack webhook. Picking one fills slackChannelId and slackConnectionId.',
  execute: async function(ctx) {
    var found = await find(ctx.query && ctx.query.q, { signal: ctx.signal });
    return found.channels.slice(0, 20).map(function(c) {
      return {
        value: shownAs(c),
        label: shownAs(c),
        sub: c.viaWebhook ? 'Webhook — posts to its own channel' : c.connectionLabel + (c.isPrivate ? ' · private' : ''),
        fill: { slackChannelId: c.channelId, slackConnectionId: c.connectionId }
      };
    });
  }
}];

module.exports = { find: find, pick: pick, shownAs: shownAs, functions: functions, _cache: cache, KEEP_MS: KEEP_MS };
