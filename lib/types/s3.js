// AN S3 BUCKET: its name, region, a folder in it, and an access key.
//
// Saved login: { bucket, region, prefix?, accessKeyId, secretAccessKey } —
// what @xeplr/actions' s3-upload takes, handed over as it is.
//
// TEST CANNOT PROVE MUCH. A well-made key may only write in its folder (no
// list, no read), so there is nothing safe to ask; the first upload is the
// test, and Test says so rather than claiming it worked.

var fields = require('./fields');

// Only for tests: an S3 stand-in on this machine ({ url }). Production never
// sets it — a saved login names a real bucket and region.
var endpoint = { url: null };

/** "AKIA…WXYZ": enough to tell keys apart, nothing to sign in with. */
function keyHint(id) {
  var s = String(id || '');
  return s.length > 8 ? s.slice(0, 4) + '…' + s.slice(-4) : (s ? '…' : '');
}

module.exports = {
  name: 's3',
  label: 'S3 bucket',
  description: 'An Amazon S3 bucket (or one that speaks S3), for files and backups.',
  fields: [
    { name: 'bucket', label: 'Bucket', required: true, placeholder: 'acme-files' },
    { name: 'region', label: 'Region', required: true, placeholder: 'ap-south-1' },
    { name: 'prefix', label: 'Folder', placeholder: 'backups', help: 'Files go in this folder of the bucket.' },
    { name: 'accessKeyId', label: 'Access key ID', kind: 'secret', required: true },
    { name: 'secretAccessKey', label: 'Secret access key', kind: 'secret', required: true }
  ],

  check: function(login) {
    login.bucket = String(login.bucket).toLowerCase();
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(login.bucket)) throw fields.refuse('A bucket name is 3 to 63 lowercase letters, numbers, dots and hyphens.');
    if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(login.region)) throw fields.refuse('Give the bucket\'s region, e.g. ap-south-1.');
    if (login.prefix !== undefined) login.prefix = String(login.prefix).replace(/^\/+|\/+$/g, '');
    return login;
  },

  summary: function(login) {
    return 's3://' + login.bucket + (login.prefix ? '/' + login.prefix : '') + ' · ' + login.region + ' · key ' + keyHint(login.accessKeyId);
  },

  toConnection: function(login) {
    return endpoint.url ? Object.assign({}, login, { endpoint: endpoint.url, forcePathStyle: true }) : login;
  },

  test: async function() {
    return 'Saved. An S3 key may only write, so the first upload is the test.';
  },

  keyHint: keyHint,
  endpoint: endpoint
};
