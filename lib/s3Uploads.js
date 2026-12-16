// A FILE STRAIGHT TO A SAVED S3 CONNECTION'S BUCKET — the four calls a browser
// makes (@xeplr/ui-utils uploadToS3), signed with @xeplr/actions `s3`
// (lib/s3/presign.js). The login is opened here and never leaves: the browser
// gets links and a ticket, never a key.
//
//   POST /:id/s3/start   { name, bytes, contentType? } → { ticket, key, multipart, partSize, parts, links, … }
//   POST /:id/s3/links   { ticket, parts: [n…] }       → { links, linksExpireAt }
//   POST /:id/s3/finish  { ticket, parts: [{ partNumber, etag }] } → { bucket, key, bytes, etag, versionId }
//   POST /:id/s3/cancel  { ticket }                    → { cancelled }
//
// WHERE a file may go is the HOST's, never the browser's: `folder(req, row)`
// (default: the person's own id, so one person never writes over another's
// files), under the connection's own prefix; `maxBytes` (default 5 GB).
// `onUploaded(req, result, row)` hears each finished upload (to record it).
var store = require('./store');

var DEFAULT_MAX = 5 * 1024 * 1024 * 1024;

function refuse(message, status, code) {
  var err = new Error(message);
  err.status = status;
  err.statusCode = status;
  err.code = code;
  return err;
}

function presign() {
  var actions;
  try { actions = require('@xeplr/actions'); } catch (_) { actions = null; }
  if (!actions || !actions.s3) throw refuse('Uploading straight to S3 needs @xeplr/actions 2.19 or later.', 500, 'MISSING_DEPENDENCY');
  return actions.s3;
}

/** The saved connection, only when it is an S3 bucket; its login opened for this use. */
async function bucketOf(id) {
  var row = await store.ConnectionInfo.query().findById(String(id || '').slice(0, 25));
  if (!row) throw refuse('There is no such connection.', 404, 'NOT_FOUND');
  if (row.connectionType !== 's3') throw refuse('"' + row.label + '" is not an S3 bucket.', 400, 'NOT_S3');
  return { row: row, login: await store.resolve(row.id) };
}

/** A status for a refusal from the signing code: the caller's mistake, or the bucket's answer. */
function statusOf(err) {
  if (err && (err.status || err.statusCode)) return err;
  var mine = { TICKET_EXPIRED: 410, TOO_BIG: 413, MISSING_DEPENDENCY: 500, NO_TICKET_SECRET: 500, NO_BUCKET: 500, NO_REGION: 500 };
  if (err && err.code) {
    err.status = err.statusCode = mine[err.code] || 400;
    return err;
  }
  var s3 = err && err.$metadata && err.$metadata.httpStatusCode;
  var out = refuse('The bucket refused it' + (err && err.name ? ' (' + err.name + ')' : '') + '. Check the connection\'s key and the bucket\'s CORS.', 502, 'S3_REFUSED');
  out.s3Status = s3 || null;
  return out;
}

/**
 * @param {{ folder?: (req, row) => string|Promise<string>, maxBytes?: number,
 *           onUploaded?: (req, result, row) => any, who: (req) => string|null,
 *           signal: (req, res) => AbortSignal }} opts
 */
function handlers(opts) {
  var maxBytes = opts.maxBytes == null ? DEFAULT_MAX : Number(opts.maxBytes);
  var folderFor = opts.folder || function(req) {
    var me = opts.who(req);
    if (!me) throw refuse('Sign in to upload.', 401, 'NOT_SIGNED_IN');
    return String(me);
  };

  function wrap(fn) {
    return async function(req, res) {
      try { return await fn(req, res, req.body || {}); } catch (err) { throw statusOf(err); }
    };
  }

  return {
    start: wrap(async function(req, res, body) {
      var b = await bucketOf(req.params.id);
      var folder = await folderFor(req, b.row);
      return presign().start(b.login, { name: body.name, folder: folder, bytes: body.bytes, contentType: body.contentType },
        { maxBytes: maxBytes, signal: opts.signal(req, res) });
    }),
    links: wrap(async function(req, res, body) {
      var b = await bucketOf(req.params.id);
      return presign().links(b.login, body.ticket, body.parts);
    }),
    finish: wrap(async function(req, res, body) {
      var b = await bucketOf(req.params.id);
      var done = await presign().finish(b.login, body.ticket, body.parts, { signal: opts.signal(req, res) });
      if (opts.onUploaded) await opts.onUploaded(req, done, b.row);
      return done;
    }),
    cancel: wrap(async function(req, res, body) {
      var b = await bucketOf(req.params.id);
      return presign().cancel(b.login, body.ticket);
    })
  };
}

module.exports = { handlers: handlers, statusOf: statusOf, DEFAULT_MAX: DEFAULT_MAX };
