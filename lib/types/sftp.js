// FILES ON ANOTHER SERVER, over SFTP (SSH).
//
// Saved login: { host, port?, username, password? | privateKey? (+ passphrase?),
// hostKey, folder? } — what @xeplr/actions' SFTP file source takes (file-upload
// `connectionInfoId`, the move action's `sourceConnectionInfoId`), handed over
// as it is.
//
// THE SERVER'S KEY. hostKey is the server's fingerprint (SHA256:…, as
// `ssh-keygen -lf` prints it). The file source refuses a server without one,
// or with another one — whoever sits between here and the server would
// otherwise get the password and the files. So Test with the field empty
// fails and SAYS the key the server showed: the person confirms it with the
// server's owner and pastes it in. Nothing trusts a key on its own.

var fields = require('./fields');

function source() { return require('@xeplr/actions').drivers.file.getSource('sftp'); }

module.exports = {
  name: 'sftp',
  label: 'SFTP server',
  description: 'Files on another server, over SFTP — for Move data and file steps.',
  fields: [
    { name: 'host', label: 'Server', required: true, placeholder: 'files.example.com' },
    { name: 'port', label: 'Port', kind: 'number', help: 'Empty: 22.' },
    { name: 'username', label: 'User', required: true },
    { name: 'signIn', label: 'Sign in with', kind: 'select', virtual: true, default: 'password',
      options: [{ value: 'password', label: 'A password' }, { value: 'key', label: 'A private key' }] },
    { name: 'password', label: 'Password', kind: 'secret', required: true, when: { signIn: 'password' } },
    { name: 'privateKey', label: 'Private key', kind: 'file', required: true, when: { signIn: 'key' },
      help: 'The key file (OpenSSH or PEM), e.g. id_ed25519.' },
    { name: 'passphrase', label: 'Key passphrase', kind: 'secret', when: { signIn: 'key' }, help: 'Empty when the key has none.' },
    { name: 'hostKey', label: 'Server key', placeholder: 'SHA256:…',
      help: 'The server\'s key fingerprint. Leave it empty and press Test: it shows the key the server gives — check it with the server\'s owner, then paste it here.' },
    { name: 'folder', label: 'Folder', placeholder: '/exports', help: 'Where its files are. Test lists it.' }
  ],

  check: function(login) {
    login.host = String(login.host).trim();
    if (/\s|\//.test(login.host)) throw fields.refuse('The server is a name or an address (files.example.com), with no path.');
    if (login.port !== undefined && login.port !== null && login.port !== '') {
      var p = Number(login.port);
      if (!(p >= 1 && p <= 65535 && Math.floor(p) === p)) throw fields.refuse('The port is a number from 1 to 65535.');
      login.port = p;
    }
    if (login.hostKey !== undefined) {
      var keys = String(login.hostKey).split(/[\s,]+/).filter(Boolean);
      keys.forEach(function(k) {
        if (!/^(SHA256:)?[A-Za-z0-9+/]{43}$/.test(k)) throw fields.refuse('The server key is a SHA256 fingerprint: SHA256: and 43 letters, digits, + and /.');
      });
      login.hostKey = keys.map(function(k) { return /^SHA256:/.test(k) ? k : 'SHA256:' + k; }).join(' ');
    }
    if (login.folder !== undefined) login.folder = String(login.folder).trim().replace(/\/+$/, '') || undefined;
    return login;
  },

  formValues: function(login) { return { signIn: login.privateKey ? 'key' : 'password' }; },

  summary: function(login) {
    return 'sftp://' + login.username + '@' + login.host + (login.port && login.port !== 22 ? ':' + login.port : '') + (login.folder || '');
  },

  hint: function(login) { return login.hostKey ? null : 'No server key yet: Test shows it.'; },

  toConnection: function(login) { return login; },

  // Signs in, checks the server's key, and lists the folder.
  test: async function(login, columns, opts) {
    var o = opts || {};
    var files = await source().listFiles(Object.assign({}, login, { path: login.folder || '.', timeoutMs: o.timeoutMs || 15000 }));
    return 'Connected to ' + login.host + ': ' + files.length + ' file' + (files.length === 1 ? '' : 's') + ' in ' + (login.folder || 'the home folder') + '.';
  }
};
