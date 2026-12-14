// FIELDS: WHAT A PERSON FILLS IN, AND THE LOGIN IT BECOMES.
//
// A connection type declares its form as a list of fields; this file turns
// what was typed into the login that is saved (sealed), and a saved login back
// into what an edit form shows. One engine for every type, so a new type is a
// list of fields and a few lines of checking — and the screen that draws it
// (@xeplr/ui-connections) needs no code for it.
//
// A field:
//   name         where the value goes in the login: 'host', 'auth.token' (dots nest)
//   label        what the form calls it
//   kind         text | secret | number | select | json | file | textarea | signIn   (default text)
//                signIn: a "Sign in with …" button (lib/browserSignIn.js); its value
//                is a sealed ticket, opened by the store into the account. Kept,
//                like a secret, when left alone on an edit.
//   provider, scopes   a signIn's: 'google', and what it asks for
//   options      [{ value, label }] for a select
//   default      used when nothing was typed
//   required     refused when empty (a secret on an edit: empty keeps the saved one)
//   when         { otherField: value | [values] } — shown and used only then
//   column       saved in the row's own column of that name, not in the login (dbType)
//   virtual      a choice that only steers the form (which other fields show); not saved
//   help, placeholder, accept (a file's types, e.g. '.json')
//
// THE SAME FILE RUNS IN THE BROWSER (@xeplr/connections/fields): the form
// shows and checks fields with it, so the two can never disagree. It requires
// nothing, and must stay that way.
//
// SECRETS NEVER GO BACK. formValues() leaves every secret empty and names it
// in `secretsSet`, so a browser can say "saved — leave empty to keep it".

function refuse(message, code) {
  var err = new Error(message);
  err.status = 400;
  err.code = code || 'CONNECTION_INVALID';
  return err;
}

function getPath(obj, path) {
  var parts = String(path).split('.');
  var cur = obj;
  for (var i = 0; i < parts.length; i++) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[parts[i]];
  }
  return cur;
}

function setPath(obj, path, value) {
  var parts = String(path).split('.');
  var cur = obj;
  for (var i = 0; i < parts.length - 1; i++) {
    if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

/** A field whose saved value stays when the form leaves it empty (and is never sent back). */
function keptKind(f) { return f.kind === 'secret' || f.kind === 'file' || f.kind === 'signIn'; }

function blank(v) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

/** The value a field has in `values`, or its default. */
function valueOf(field, values) {
  var v = values ? values[field.name] : undefined;
  return blank(v) && field.default !== undefined ? field.default : v;
}

/**
 * The fields in use, given what was chosen: a field with `when` counts only
 * when each field it names has one of the listed values (a select left alone
 * counts as its default).
 */
function visibleIn(fields, values) {
  var byName = {};
  fields.forEach(function(f) { byName[f.name] = f; });
  return fields.filter(function(f) {
    if (!f.when) return true;
    return Object.keys(f.when).every(function(other) {
      var want = Array.isArray(f.when[other]) ? f.when[other] : [f.when[other]];
      return want.indexOf(valueOf(byName[other] || { name: other }, values)) !== -1;
    });
  });
}

function parsed(field, raw) {
  var kind = field.kind || 'text';
  if (kind === 'number') {
    var n = Number(String(raw).trim());
    if (!Number.isFinite(n)) throw refuse(field.label + ' is a number.');
    return n;
  }
  if (kind === 'json') {
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(String(raw)); } catch (e) { throw refuse(field.label + ' is not JSON: ' + e.message); }
  }
  if (kind === 'select') {
    var ok = (field.options || []).some(function(o) { return o.value === raw; });
    if (!ok) throw refuse(field.label + ' must be one of: ' + (field.options || []).map(function(o) { return o.label; }).join(', ') + '.');
    return raw;
  }
  // A file already read (a saved key, checked again by a host) stays what it is;
  // so does a sign-in already opened (a saved account).
  if ((kind === 'file' || kind === 'signIn') && typeof raw === 'object') return raw;
  if (kind === 'secret' || kind === 'file' || kind === 'textarea' || kind === 'signIn') return String(raw);
  return String(raw).trim();
}

/**
 * What was typed → { login, columns }. `previous` is the saved login on an
 * edit: an empty secret keeps the saved value at that place.
 */
function build(fields, values, previous) {
  values = values || {};
  var login = {};
  var columns = {};
  visibleIn(fields, values).forEach(function(f) {
    if (f.virtual) return;
    var raw = valueOf(f, values);
    var kept = keptKind(f);
    if (blank(raw) && kept && previous && !blank(getPath(previous, f.name))) {
      setPath(login, f.name, getPath(previous, f.name));
      return;
    }
    if (blank(raw)) {
      if (f.required) throw refuse(f.label + ' is needed.', 'FIELD_REQUIRED');
      return;
    }
    var v = parsed(f, raw);
    if (f.column) columns[f.name] = v;
    else setPath(login, f.name, v);
  });
  return { login: login, columns: columns };
}

/**
 * A saved login → what an edit form shows: every field's value except
 * secrets, which are listed in secretsSet instead. A sign-in shows only whose
 * it is: signedIn { field: 'asha@gmail.com' }.
 */
function formValues(fields, login, columns) {
  var values = {};
  var secretsSet = [];
  var signedIn = {};
  fields.forEach(function(f) {
    if (f.virtual) return;
    var v = f.column ? (columns || {})[f.name] : getPath(login || {}, f.name);
    if (blank(v)) return;
    if (f.kind === 'signIn' && v && typeof v === 'object' && v.email) signedIn[f.name] = String(v.email);
    if (keptKind(f)) { secretsSet.push(f.name); return; }
    values[f.name] = f.kind === 'json' && typeof v === 'object' ? JSON.stringify(v, null, 2) : v;
  });
  return { values: values, secretsSet: secretsSet, signedIn: signedIn };
}

/**
 * Every problem at once, by field — what a form shows beside each box before
 * it sends anything (build() stops at the first). `secretsSet`: the secrets
 * already saved, which may be left empty on an edit.
 */
function problems(fields, values, secretsSet) {
  values = values || {};
  var kept = secretsSet || [];
  var out = {};
  visibleIn(fields, values).forEach(function(f) {
    if (f.virtual && !f.required) return;
    var raw = valueOf(f, values);
    if (blank(raw)) {
      if (f.required && kept.indexOf(f.name) === -1) out[f.name] = f.label + ' is needed.';
      return;
    }
    try { parsed(f, raw); } catch (e) { out[f.name] = e.message; }
  });
  return out;
}

/** The fields as a browser gets them: no functions, nothing internal. */
function describe(fields) {
  return fields.map(function(f) {
    var out = { name: f.name, label: f.label, kind: f.kind || 'text' };
    ['options', 'default', 'required', 'when', 'help', 'placeholder', 'accept', 'provider'].forEach(function(k) {
      if (f[k] !== undefined) out[k] = f[k];
    });
    return out;
  });
}

module.exports = {
  refuse: refuse,
  keptKind: keptKind,
  getPath: getPath,
  setPath: setPath,
  build: build,
  formValues: formValues,
  describe: describe,
  visibleIn: visibleIn,
  problems: problems
};
