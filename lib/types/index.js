// THE CONNECTION TYPES an app offers.
//
// Each type is { name, label, description, fields, check, summary, hint?,
// formValues?, toConnection, test } — see database.js for a commented one and
// fields.js for what a field may say. Built-ins below; an app adds its own
// with add(type) and picks which are offered with use([...names]).
//
// The type's `name` is what the row's connectionType column holds, so it never
// changes once rows are saved with it ('google_sheets', not 'Google Sheets').

var BUILT_IN = {
  database: require('./database'),
  api: require('./api'),
  s3: require('./s3'),
  shopify: require('./shopify'),
  google_sheets: require('./googleSheets'),
  google_analytics: require('./googleAnalytics'),
  meta_ads: require('./metaAds'),
  slack: require('./slack'),
  whatsapp: require('./whatsapp'),
  sftp: require('./sftp'),
  directory: require('./directory'),
  shiprocket: require('./couriers').shiprocket,
  delhivery: require('./couriers').delhivery
};

// directory, slack, whatsapp, shiprocket and delhivery are off unless asked for: see directory.js, slack.js, whatsapp.js, couriers.js.
var DEFAULT = ['database', 'api', 's3', 'shopify', 'google_sheets', 'google_analytics', 'meta_ads', 'sftp'];

var _all = Object.assign({}, BUILT_IN);
var _on = DEFAULT.slice();

function need(type, key, kind) {
  if (typeof type[key] !== kind) throw new Error('@xeplr/connections: type "' + (type.name || '?') + '" needs ' + key + ' (' + kind + ')');
}

/** Add a type of the app's own (or replace a built-in). Offered at once. */
function add(type) {
  need(type, 'name', 'string');
  need(type, 'label', 'string');
  need(type, 'toConnection', 'function');
  need(type, 'test', 'function');
  if (!Array.isArray(type.fields)) throw new Error('@xeplr/connections: type "' + type.name + '" needs fields (an array)');
  _all[type.name] = type;
  if (_on.indexOf(type.name) === -1) _on.push(type.name);
  return type;
}

/** Which types are offered, in this order. Unknown names are refused. */
function use(names) {
  (names || []).forEach(function(n) { if (!_all[n]) throw new Error('@xeplr/connections: no connection type "' + n + '". Types: ' + Object.keys(_all).join(', ')); });
  _on = (names || DEFAULT).slice();
}

/** A type offered here, or null. */
function get(name) {
  return _on.indexOf(name) !== -1 ? _all[name] : null;
}

function list() {
  return _on.map(function(n) { return _all[n]; });
}

/** Back to the built-ins (tests). */
function reset() {
  _all = Object.assign({}, BUILT_IN);
  _on = DEFAULT.slice();
}

module.exports = { add: add, use: use, get: get, list: list, reset: reset, BUILT_IN: BUILT_IN, DEFAULT: DEFAULT };
