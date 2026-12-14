// GOOGLE SHEETS: the key file Google gives a service account, and nothing to
// type. Read with @xeplr/actions' google-sheets step.
//
// How a person sets it up (the form says it in these words):
//   1. In Google Cloud: IAM → Service accounts → make one (or pick one) →
//      Keys → Add key → JSON. A file downloads.
//   2. Upload that file here.
//   3. Share each sheet to read with the address it shows
//      (name@project.iam.gserviceaccount.com) — Viewer is enough.
// No OAuth app to register: the key signs in by itself.
//
// Saved login: { key: <the key file>, testSheet? }. What an action gets: an
// API connection for the Sheets API v4, signing in with the key, read-only.

var fields = require('./fields');

var SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
// Where the Sheets API answers. A property so a test can point it at a local
// server (the key file's own token_uri says where to sign in).
var endpoint = { baseUrl: 'https://sheets.googleapis.com/v4' };

function keyOf(value) {
  var key = value;
  if (typeof key === 'string') {
    try { key = JSON.parse(key); } catch (e) {
      throw fields.refuse('That is not a key file. Upload the JSON file Google gave you (Service accounts → Keys → Add key → JSON).', 'KEY_INVALID');
    }
  }
  if (!key || typeof key !== 'object' || key.type !== 'service_account' || !key.client_email || !key.private_key) {
    throw fields.refuse('That is not a service account key. Upload the JSON file Google gave you (Service accounts → Keys → Add key → JSON).', 'KEY_INVALID');
  }
  return key;
}

/** The spreadsheet id from a link (…/spreadsheets/d/<id>/edit) or the id itself. */
function sheetIdOf(value) {
  var s = String(value || '').trim();
  var m = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(s);
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]{20,}$/.test(s)) return s;
  throw fields.refuse('A sheet to try is its link (https://docs.google.com/spreadsheets/d/…) or its id.', 'SHEET_INVALID');
}

function toConnection(login) {
  return { baseUrl: endpoint.baseUrl, auth: { type: 'serviceAccount', key: login.key, scope: SCOPE } };
}

function shareWith(login) {
  return 'Share each sheet with ' + login.key.client_email + ' (Viewer is enough).';
}

module.exports = {
  name: 'google_sheets',
  label: 'Google Sheets',
  description: 'Read your Google Sheets. Upload a Google service account key, then share each sheet with it.',
  fields: [
    { name: 'key', label: 'Key file', kind: 'file', accept: '.json', required: true,
      help: 'In Google Cloud: IAM → Service accounts → Keys → Add key → JSON. Upload the file it downloads.' },
    { name: 'testSheet', label: 'A sheet to try', placeholder: 'https://docs.google.com/spreadsheets/d/…',
      help: 'Test opens it, to show the sheet is shared with the key.' }
  ],

  check: function(login) {
    login.key = keyOf(login.key);
    if (login.testSheet) sheetIdOf(login.testSheet);
    return login;
  },

  summary: function(login) { return login.key.client_email; },
  hint: shareWith,

  toConnection: toConnection,

  // Signs in with the key (a bad key is refused here), then opens the sheet to
  // try, when one was given: a sheet not shared with the key says so, by name.
  test: async function(login, columns, opts) {
    var actions = require('@xeplr/actions');
    var email = login.key.client_email;
    var id = login.testSheet ? sheetIdOf(login.testSheet) : null;
    var res = await actions.runAction(actions.builtins.httpRequest, {
      connection: toConnection(login), method: 'GET',
      // Without a sheet, any id: Google says 404 only to a key it accepted.
      path: '/spreadsheets/' + (id || 'xeplr-connection-test-0000000000') + '?fields=properties.title',
      failOnError: false, retries: 0, timeoutMs: (opts && opts.timeoutMs) || 15000
    }, { system: { signal: opts && opts.signal } });
    if (res.status !== 'success') throw new Error('Google refused the key: ' + ((res.error && res.error.message) || 'no answer'));
    var status = res.output.status;
    var body = res.output.body || {};
    if (status === 401) throw new Error('Google refused the key (401). Upload a new key file: this one may have been deleted.');
    if (id) {
      if (status === 403) throw new Error('Signed in as ' + email + ', but the sheet is not shared with it. Open the sheet → Share → add ' + email + ' as Viewer.');
      if (status === 404) throw new Error('Signed in as ' + email + ', but there is no sheet at that link.');
      if (status >= 300) throw new Error('Google answered ' + status + '.');
      var title = body.properties && body.properties.title;
      return 'Signed in as ' + email + ' and can read "' + (title || 'the sheet') + '".';
    }
    if (status !== 404 && status !== 403 && status >= 300) throw new Error('Google answered ' + status + '.');
    return 'Signed in as ' + email + '. ' + shareWith(login);
  },

  SCOPE: SCOPE,
  endpoint: endpoint,
  sheetIdOf: sheetIdOf,
  // The key file check, shared with every type that signs in with a Google service account (googleAnalytics.js).
  keyOf: keyOf
};
