// Meta's Graph API, as far as a system user's token goes: who it is, its
// permissions, and its ad accounts over two pages (paging.next is a whole
// address on the same host, as Meta sends it). Used by metaAds.test.js (no
// database) and store.test.js (saved and sealed).
//   EAAgood        ads_read, four ad accounts
//   EAAnoads       no ads_read
//   EAAnoaccounts  ads_read, no ad accounts
//   EAAbroken      Meta answers 500 with no error body
//   anything else  Meta's "Invalid OAuth access token" (code 190)

function mount(app, base) {
  var META = { 'EAAgood': ['ads_read'], 'EAAnoads': ['public_profile'], 'EAAnoaccounts': ['ads_read'] };
  function metaToken(req, res) {
    if (req.headers.authorization === 'Bearer EAAbroken') { res.status(500).end(); return null; }
    var token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (!META[token]) { res.status(400).json({ error: { message: 'Invalid OAuth access token.', type: 'OAuthException', code: 190 } }); return null; }
    return token;
  }
  app.get('/v26.0/me', function(req, res) {
    if (metaToken(req, res)) res.json({ id: '6100', name: 'xeplr reader' });
  });
  app.get('/v26.0/me/permissions', function(req, res) {
    var token = metaToken(req, res);
    if (token) res.json({ data: META[token].map(function(p) { return { permission: p, status: 'granted' }; }).concat([{ permission: 'ads_management', status: 'declined' }]) });
  });
  app.get('/v26.0/me/adaccounts', function(req, res) {
    var token = metaToken(req, res);
    if (!token) return;
    if (token === 'EAAnoaccounts') return res.json({ data: [] });
    if (req.query.after !== 'p2') {
      return res.json({ data: [{ id: 'act_111', account_id: '111', name: 'Acme India', currency: 'INR', timezone_name: 'Asia/Kolkata', account_status: 1 },
        { id: 'act_222', account_id: '222', name: 'Acme US', currency: 'USD', timezone_name: 'America/New_York', account_status: 2 }],
        paging: { cursors: { after: 'p2' }, next: base() + '/v26.0/me/adaccounts?after=p2&limit=200' } });
    }
    res.json({ data: [{ id: 'act_333', account_id: '333', name: 'Acme UK', currency: 'GBP', timezone_name: 'Europe/London', account_status: 1 },
      { id: 'act_444', account_id: '444', name: 'Acme EU', currency: 'EUR', timezone_name: 'Europe/Berlin', account_status: 101 }], paging: { cursors: {} } });
  });
}

module.exports = { mount: mount };
