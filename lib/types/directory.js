// A FOLDER ON THIS SERVER. OFF unless the host turns it on (configure({ types })):
// whoever may add one can point a step at any folder the app can read. BI has
// it; an app that does not want that never offers it.
//
// Saved login: { path } — absolute, so the same connection never reads a
// different folder depending on where the app was started.

var fs = require('fs');
var fsp = require('fs/promises');
var path = require('path');
var fields = require('./fields');

module.exports = {
  name: 'directory',
  label: 'Folder',
  description: 'A folder on this server.',
  fields: [
    { name: 'path', label: 'Folder', required: true, placeholder: '/srv/data/exports', help: 'The whole path, from /.' }
  ],

  check: function(login) {
    if (!path.isAbsolute(login.path)) throw fields.refuse('The folder is a whole path, from / (e.g. /srv/data/exports).');
    login.path = path.normalize(login.path);
    return login;
  },

  summary: function(login) { return login.path; },

  toConnection: function(login) { return login; },

  test: async function(login) {
    var stat = await fsp.stat(login.path).catch(function() { return null; });
    if (!stat) throw new Error('There is no folder at ' + login.path + '.');
    if (!stat.isDirectory()) throw new Error(login.path + ' is a file, not a folder.');
    await fsp.access(login.path, fs.constants.R_OK).catch(function() { throw new Error('The app cannot read ' + login.path + '.'); });
    return 'The app can read ' + login.path;
  }
};
