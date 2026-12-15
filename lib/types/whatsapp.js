// WHATSAPP: a business number on Meta's WhatsApp Cloud API, for the actions
// `whatsapp` sender (the notify step).
//
// Saved login: { token, phoneNumberId, businessAccountId }
//   token              a system user's token, never expires, with
//                      whatsapp_business_messaging (send) and
//                      whatsapp_business_management (read the templates)
//   phoneNumberId      the sending number's id (not the number itself)
//   businessAccountId  the WhatsApp Business Account the number is in — its
//                      approved templates are listed from it (templates())
//
// What an action gets: { baseUrl, auth: bearer, phoneNumberId }. Meta's API
// version is metaAds.API_VERSION — one place for every Meta type.
//
// Off unless an app lists it (`configure({ types: [..., 'whatsapp'] })`): only
// apps that send WhatsApp messages offer it.

var fields = require('./fields');
var meta = require('./metaAds');

function toConnection(login) {
  return { baseUrl: meta.endpoint.origin + '/' + meta.API_VERSION, auth: { type: 'bearer', token: login.token }, phoneNumberId: login.phoneNumberId };
}

/** Meta's own reason, in words a person can act on. */
function refused(got) {
  var e = got.body && got.body.error;
  if (!e) return new Error('Meta answered ' + got.status + '.');
  var why = e.error_user_msg || e.message || 'refused';
  var code = Number(e.code);
  if (code === 190) return new Error('Meta refused the token: ' + why + ' Generate a new one for the system user and save it here.');
  if (code === 10 || code === 200) return new Error('Meta refused: ' + why + ' The token needs whatsapp_business_messaging and whatsapp_business_management.');
  if (code === 100) return new Error('Meta does not know that id: ' + why + ' Copy the phone number id and the WhatsApp Business Account id again from WhatsApp → API Setup.');
  return new Error('Meta answered: ' + why);
}

async function read(login, path, query, opts) {
  var got = await meta.get(login, path, query, opts);
  if (got.status >= 300 || got.body.error) throw refused(got);
  return got.body;
}

/** Every page of a Graph list, up to `max`. */
async function all(login, path, query, opts, max) {
  var out = [];
  while (path && out.length < max) {
    var body = await read(login, path, query, opts);
    out = out.concat(body.data || []);
    var next = body.paging && body.paging.next;
    if (!next || !(body.data || []).length) break;
    path = next;          // a whole address on Meta's own host; http-request checks that
    query = undefined;
  }
  return out.slice(0, max);
}

/** How many {{1}}, {{2}} … a template's body takes. */
function valuesIn(components) {
  var body = (components || []).find(function(c) { return c && c.type === 'BODY'; });
  var seen = {};
  String((body && body.text) || '').replace(/\{\{(\d+)\}\}/g, function(x, n) { seen[n] = true; return x; });
  return Object.keys(seen).length;
}

/**
 * The account's APPROVED templates: [{ name, language, category, values }] —
 * `values` = how many {{n}} its body takes. Every page, up to `max` (default 1000).
 */
async function templates(login, opts) {
  var list = await all(login, '/' + login.businessAccountId + '/message_templates',
    { fields: 'name,language,status,category,components', limit: 100 }, opts, (opts && opts.max) || 1000);
  return list.filter(function(t) { return t.status === 'APPROVED'; }).map(function(t) {
    return { name: t.name, language: t.language, category: t.category, values: valuesIn(t.components) };
  });
}

function digits(login, name, label) {
  login[name] = String(login[name] || '').trim();
  if (!/^\d+$/.test(login[name])) throw fields.refuse(label + ' is a number Meta gives (digits only), from WhatsApp → API Setup — not the phone number itself.', 'ID_INVALID');
}

module.exports = {
  name: 'whatsapp',
  label: 'WhatsApp',
  description: 'A WhatsApp business number: send messages and approved templates.',
  fields: [
    { name: 'token', label: 'System user token', kind: 'secret', required: true, placeholder: 'EAA…',
      help: 'Meta Business Settings → Users → System users → pick one (or add one) → Assign assets: the app and the WhatsApp account, ' +
        'full control → Generate new token: your app, never expires, permissions whatsapp_business_messaging and whatsapp_business_management.' },
    { name: 'phoneNumberId', label: 'Phone number ID', required: true, placeholder: '106540352242922',
      help: 'developers.facebook.com → your app → WhatsApp → API Setup → "Phone number ID" under the sending number. Not the number itself.' },
    { name: 'businessAccountId', label: 'WhatsApp Business Account ID', required: true, placeholder: '102290129340398',
      help: 'The same page → "WhatsApp Business Account ID". Its approved templates are the ones a message can use.' }
  ],

  check: function(login) {
    login.token = String(login.token || '').trim().replace(/^Bearer\s+/i, '');
    if (/\s/.test(login.token)) throw fields.refuse('The token is one word with no spaces: paste it again, all of it.', 'TOKEN_INVALID');
    digits(login, 'phoneNumberId', 'The phone number ID');
    digits(login, 'businessAccountId', 'The WhatsApp Business Account ID');
    return login;
  },

  summary: function() { return 'WhatsApp Cloud API ' + meta.API_VERSION; },

  toConnection: toConnection,

  // The number (its name and quality), that it belongs to the account, and
  // how many templates are ready: sending needs all three.
  test: async function(login, columns, opts) {
    var number = await read(login, '/' + login.phoneNumberId, { fields: 'display_phone_number,verified_name,quality_rating' }, opts);
    var numbers = await all(login, '/' + login.businessAccountId + '/phone_numbers', { fields: 'id', limit: 100 }, opts, 1000);
    if (!numbers.some(function(n) { return String(n.id) === login.phoneNumberId; })) {
      throw new Error('The number ' + (number.display_phone_number || login.phoneNumberId) + ' is not in this WhatsApp Business Account. ' +
        'Copy both ids from the same WhatsApp → API Setup page.');
    }
    var ready = await templates(login, opts);
    return 'Connected: ' + (number.verified_name || 'the business') + ' (' + (number.display_phone_number || login.phoneNumberId) + ')' +
      (number.quality_rating ? ', quality ' + String(number.quality_rating).toLowerCase() : '') +
      '; ' + ready.length + ' approved template' + (ready.length === 1 ? '' : 's');
  },

  templates: templates
};
