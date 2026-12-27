// COURIER ACCOUNTS: Shiprocket and Delhivery. Each holds the login AND the
// warehouse parcels leave from, under the name that courier registered it,
// because a rate is asked from the warehouse's pin and a booking names it.
//
// What a step or an app gets (toConnection) is an ACCOUNT for @xeplr/couriers:
// { courier, label, login } — handed straight to couriers.rates() / book().
// Test is couriers.checkAccount(): Shiprocket finds the pickup address by name
// and checks its pin; Delhivery checks the token and that the pin is served.
//
// Off by default: an app that ships parcels lists 'shiprocket' / 'delhivery'
// in configure({ types }).
var fields = require('./fields');

function pinOf(login) {
  login.pickupPin = String(login.pickupPin || '').replace(/\s/g, '');
  if (!/^[1-9][0-9]{5}$/.test(login.pickupPin)) throw fields.refuse('The warehouse pin code is 6 digits.', 'PIN_INVALID');
}

function trimmed(login, names) {
  names.forEach(function(n) { if (typeof login[n] === 'string') login[n] = login[n].trim(); });
}

// @xeplr/couriers is loaded when a courier is called, never at start.
function couriers() { return require('@xeplr/couriers'); }

var PIN_FIELD = { name: 'pickupPin', label: 'Warehouse pin code', required: true, placeholder: '110028', help: 'Rates are asked from here.' };

var shiprocket = {
  name: 'shiprocket',
  label: 'Shiprocket',
  description: 'Shiprocket account: rates from the carriers it books (DTDC, Xpressbees, Blue Dart…) and booking them.',
  fields: [
    { name: 'email', label: 'API user email', required: true, placeholder: 'api@yourshop.in',
      help: 'Shiprocket → Settings → API → Configure → Create an API user. Not your own sign-in.' },
    { name: 'password', label: 'API user password', kind: 'secret', required: true },
    { name: 'pickupLocation', label: 'Pickup address name', required: true, placeholder: 'Main warehouse',
      help: 'Exactly as in Shiprocket → Settings → Pickup addresses. Test finds it and checks its pin code.' },
    PIN_FIELD
  ],
  check: function(login) {
    trimmed(login, ['email', 'pickupLocation']);
    if (!/^[^\s@]+@[^\s@]+$/.test(login.email || '')) throw fields.refuse('The API user email is an email address.', 'EMAIL_INVALID');
    pinOf(login);
    return login;
  },
  summary: function(login) { return login.pickupLocation + ' · ' + login.pickupPin; },
  toConnection: function(login, row) {
    return { courier: 'shiprocket', label: (row && row.label) || 'Shiprocket',
      login: { email: login.email, password: login.password, pickupLocation: login.pickupLocation, pickupPin: login.pickupPin } };
  },
  test: function(login, columns, opts) { return couriers().checkAccount(shiprocket.toConnection(login), opts); }
};

var delhivery = {
  name: 'delhivery',
  label: 'Delhivery',
  description: 'Delhivery account: Surface and Express rates and booking.',
  fields: [
    { name: 'token', label: 'API token', kind: 'secret', required: true, help: 'Delhivery One → Settings → API setup.' },
    { name: 'system', label: 'System', kind: 'select', default: 'live',
      options: [{ value: 'live', label: 'Live' }, { value: 'test', label: 'Test system (staging token)' }] },
    { name: 'warehouseName', label: 'Warehouse name', required: true, placeholder: 'Main warehouse',
      help: 'Exactly as registered with Delhivery. Delhivery cannot list warehouses, so the first booking checks it.' },
    PIN_FIELD
  ],
  check: function(login) {
    trimmed(login, ['token', 'warehouseName']);
    login.token = String(login.token || '').replace(/^Token\s+/i, '');
    if (/\s/.test(login.token)) throw fields.refuse('The token is one word with no spaces: paste it again, all of it.', 'TOKEN_INVALID');
    pinOf(login);
    return login;
  },
  summary: function(login) { return login.warehouseName + ' · ' + login.pickupPin + (login.system === 'test' ? ' · test system' : ''); },
  toConnection: function(login, row) {
    return { courier: 'delhivery', label: (row && row.label) || 'Delhivery',
      login: { token: login.token, warehouseName: login.warehouseName, pickupPin: login.pickupPin, staging: login.system === 'test' } };
  },
  test: function(login, columns, opts) { return couriers().checkAccount(delhivery.toConnection(login), opts); }
};

module.exports = { shiprocket: shiprocket, delhivery: delhivery };
