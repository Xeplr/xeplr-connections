// GOOGLE DRIVE, SIGNED IN: a person's own Google Drive — a Gmail account
// works, no Google Workspace needed. They press "Sign in with Google" in the
// form (lib/browserSignIn.js) and allow the app to keep its own files there.
// Written with @xeplr/actions' drive-upload step (a version that takes { account }).
//
// It asks Google only for `drive.file`: the app sees nothing in their Drive
// but the files it made. So it cannot be pointed at one of their folders: it
// makes its own, named here (default "Uploads"), in their My Drive the first
// time, and finds it by name after. They may move or share it.
//
// The host sets up Google once — its OAuth client (Google Cloud → APIs &
// Services → Credentials → OAuth client ID → Web application, with the
// sign-in/return address as an authorised redirect URI; the Google Drive API
// turned on) — in configure({ signIn: { google: { clientId, clientSecret } } }).
// Without it this type is not offered.
//
// Saved login: { account: { provider, email, refreshToken, scope, signedInAt }, folderName }.
// What an action gets: drive-upload's { account: { refreshToken, clientId,
// clientSecret, tokenUrl, email }, folderName } — the app's client added then,
// never saved with the login.

var browserSignIn = require('../browserSignIn');

var FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
var FOLDER_NAME = 'Uploads';
// Where the Drive API answers. A property so a test can point it at a local server.
var endpoint = { baseUrl: null };

function folderNameOf(v) {
  return String(v || '').trim().replace(/[\\/]+/g, '_').slice(0, 255) || FOLDER_NAME;
}

function toConnection(login) {
  var c = browserSignIn.client('google');
  var a = login.account || {};
  var out = {
    account: { refreshToken: a.refreshToken, clientId: c.clientId, clientSecret: c.clientSecret, tokenUrl: c.tokenUrl, email: a.email },
    folderName: folderNameOf(login.folderName)
  };
  if (endpoint.baseUrl) out.endpoint = endpoint.baseUrl;
  return out;
}

module.exports = {
  name: 'google_drive_account',
  label: 'Google Drive (sign in)',
  description: 'Save files in your own Google Drive — a Gmail account works. Sign in with Google; the app keeps its files in one folder there and sees nothing else.',
  fields: [
    { name: 'account', label: 'Google account', kind: 'signIn', provider: 'google', scopes: [FILE_SCOPE], required: true,
      allowWords: 'see, edit, create and delete only the Google Drive files it uses',
      help: 'Google asks whether this app may keep files in your Drive. It can only see the files it makes.' },
    { name: 'folderName', label: 'Folder', default: FOLDER_NAME, placeholder: FOLDER_NAME,
      help: 'Made in your My Drive the first time a file is saved. You may move it or share it.' }
  ],

  check: function(login) {
    login.folderName = folderNameOf(login.folderName);
    return login;
  },

  summary: function(login) { return login.account.email + ' · My Drive/' + login.folderName; },

  toConnection: toConnection,

  // Signs in with the saved sign-in and finds (or makes) the app's folder:
  // a sign-in Google took back says "sign in again".
  test: function(login, columns, opts) {
    var driveUpload = require('@xeplr/actions').builtins.driveUpload;
    if (!driveUpload || !driveUpload.FILE_SCOPE) throw new Error('This app\'s @xeplr/actions is too old to save in a Google Drive signed in to: update it.');
    return driveUpload.checkFolder(toConnection(login), opts);
  },

  FILE_SCOPE: FILE_SCOPE,
  endpoint: endpoint
};
