// A SAVED CONNECTION, PICKED BY ITS NAME — for a screen's connection box (an
// `autocomplete` field): the company's saved connections of the types asked
// for, matched as the person types; picking one fills a hidden field with its
// id. Only the id and the label leave: never a login.
//
//   functions({ name, types, fill })  screen functions an app registers with
//                                     @xeplr/actions — one `suggest`, named `name`
//   pick(typed, types, chosenId)      → { id, label, … } the connection `typed`
//                                       names (the one chosen first, when it
//                                       still has that name); null when none
//
//   connectionChoices.functions({ name: 'apiConnections', types: ['api'], fill: 'apiConnectionId' }).forEach(register)

var store = require('./store');

var MAX = 20;

function typesOf(types) {
  var list = [].concat(types || []).map(String).filter(Boolean);
  if (!list.length) throw new Error('@xeplr/connections connectionChoices: say which connection types, e.g. { types: [\'api\'] }');
  return list;
}

/** The saved connections of these types whose name holds `q` (all of them when q is empty), by name. */
async function find(q, types) {
  var want = String(q || '').trim().toLowerCase();
  var all = await store.list(typesOf(types));
  return all.filter(function(c) { return !want || String(c.label || '').toLowerCase().indexOf(want) !== -1; });
}

async function pick(typed, types, chosenId) {
  var name = String(typed || '').trim().toLowerCase();
  if (!name) return null;
  var all = await store.list(typesOf(types));
  var same = all.filter(function(c) { return String(c.label || '').toLowerCase() === name; });
  return same.filter(function(c) { return chosenId && c.id === chosenId; })[0] || same[0] || null;
}

function functions(opts) {
  var o = opts || {};
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(String(o.name || ''))) throw new Error('@xeplr/connections connectionChoices: `name` is the function\'s name, e.g. "apiConnections"');
  if (!o.fill) throw new Error('@xeplr/connections connectionChoices: `fill` names the hidden field the id goes in, e.g. "apiConnectionId"');
  var types = typesOf(o.types);
  return [{
    name: o.name,
    event: 'suggest',
    description: 'The saved connections (' + types.join(', ') + ') whose name holds what is typed. Picking one fills ' + o.fill + ' with its id.',
    execute: async function(ctx) {
      var found = await find(ctx.query && ctx.query.q, types);
      return found.slice(0, MAX).map(function(c) {
        var fill = {};
        fill[o.fill] = c.id;
        return { value: c.label, label: c.label, sub: c.typeLabel + (c.summary ? ' · ' + c.summary : ''), fill: fill };
      });
    }
  }];
}

module.exports = { functions: functions, find: find, pick: pick };
