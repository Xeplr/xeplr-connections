// GOOGLE ANALYTICS (GA4): the key file Google gives a service account, and
// the property it reads. Read with @xeplr/actions' google-analytics step (and
// BI's Google Analytics sync).
//
// How a person sets it up (the form says it in these words):
//   1. In Google Cloud: APIs & Services → Library → Google Analytics Data
//      API → Enable (in the project the key will come from).
//   2. IAM → Service accounts → make one (or pick one) → Keys → Add key →
//      JSON. A file downloads. Upload it here.
//   3. In Google Analytics: Admin → Property access management → Add users →
//      the key's address (name@project.iam.gserviceaccount.com), Viewer.
//   4. The property id: Admin → Property details (a number, not the G- id).
//
// Saved login: { key: <the key file>, propertyId }. What an action gets: an
// API connection for the GA4 Data API, signing in with the key, read-only,
// with the property on it ({ baseUrl, auth, propertyId }).

var fields = require('./fields');
var googleSheets = require('./googleSheets');

var SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
// Where the Data API answers. A property so a test can point it at a local
// server (the key file's own token_uri says where to sign in).
var endpoint = { baseUrl: 'https://analyticsdata.googleapis.com/v1beta' };

function propertyOf(value) {
  var s = String(value || '').trim().replace(/^properties\//, '');
  if (/^G-/i.test(s)) throw fields.refuse('That is the measurement id (G-…). The property id is the number in Admin → Property details.', 'PROPERTY_INVALID');
  if (!/^\d+$/.test(s)) throw fields.refuse('The property id is a number: Admin → Property details in Google Analytics.', 'PROPERTY_INVALID');
  return s;
}

function toConnection(login) {
  return { baseUrl: endpoint.baseUrl, auth: { type: 'serviceAccount', key: login.key, scope: SCOPE }, propertyId: login.propertyId };
}

function addViewer(login) {
  return 'In Google Analytics, add ' + login.key.client_email + ' as a Viewer (Admin → Property access management).';
}

module.exports = {
  name: 'google_analytics',
  label: 'Google Analytics',
  description: 'Read a Google Analytics 4 property. Upload a Google service account key and give it Viewer on the property.',
  fields: [
    { name: 'key', label: 'Key file', kind: 'file', accept: '.json', required: true,
      help: 'In Google Cloud: IAM → Service accounts → Keys → Add key → JSON. Upload the file it downloads. Turn on the Google Analytics Data API in the same project.' },
    { name: 'propertyId', label: 'Property id', required: true, placeholder: '123456789',
      help: 'In Google Analytics: Admin → Property details. A number, not the G-… id.' }
  ],

  check: function(login) {
    login.key = googleSheets.keyOf(login.key);
    login.propertyId = propertyOf(login.propertyId);
    return login;
  },

  summary: function(login) { return 'Property ' + login.propertyId + ' · ' + login.key.client_email; },
  hint: addViewer,

  toConnection: toConnection,

  // Signs in with the key (a bad key is refused here), then asks the
  // property what it has (the Data API's metadata): no access, or the API
  // off in the key's project, each said with what to do.
  test: async function(login, columns, opts) {
    var actions = require('@xeplr/actions');
    var email = login.key.client_email;
    var res = await actions.runAction(actions.builtins.httpRequest, {
      connection: toConnection(login), method: 'GET', path: '/properties/' + login.propertyId + '/metadata',
      failOnError: false, retries: 0, timeoutMs: (opts && opts.timeoutMs) || 15000
    }, { system: { signal: opts && opts.signal } });
    if (res.status !== 'success') throw new Error('Google refused the key: ' + ((res.error && res.error.message) || 'no answer'));
    var status = res.output.status;
    var body = res.output.body || {};
    var why = (body.error && body.error.message) || '';
    if (status === 401) throw new Error('Google refused the key (401). Upload a new key file: this one may have been deleted.');
    if (status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(why)) {
      throw new Error('Signed in as ' + email + ', but the Google Analytics Data API is off in its Google Cloud project: APIs & Services → Library → Google Analytics Data API → Enable.');
    }
    if (status === 403) throw new Error('Signed in as ' + email + ', but it cannot read property ' + login.propertyId + '. ' + addViewer(login));
    if (status === 404 || status === 400) throw new Error('Signed in as ' + email + ', but Google has no property ' + login.propertyId + ' (Admin → Property details has the number).');
    if (status >= 300) throw new Error('Google answered ' + status + (why ? ': ' + why : '') + '.');
    var metrics = (body.metrics || []).length;
    return 'Signed in as ' + email + ' and can read property ' + login.propertyId + (metrics ? ' (' + metrics + ' metrics).' : '.');
  },

  SCOPE: SCOPE,
  endpoint: endpoint,
  propertyOf: propertyOf
};
