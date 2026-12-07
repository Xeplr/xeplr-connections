// A DATABASE SERVER: PostgreSQL, MySQL or SQL Server — host, port, user,
// password, and (optionally) the database to open.
//
// Saved login: { host, port, user, password, database? }; the kind is the
// row's own dbType column (so a list can say "PostgreSQL" without unsealing).
// Only servers: DuckDB is a file on this machine, never a login.
//
// What an action gets: { dbType, connection } — @xeplr/actions puts dbType
// beside the connection, so nobody chooses postgres/mysql/mssql twice. Which
// database: the step's own `database` input (or `<prefix>Database` for a
// sourceConnectionInfoId), else the one saved here.

var fields = require('./fields');

var DB_TYPES = [
  { value: 'postgres', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL' },
  { value: 'mssql', label: 'SQL Server' }
];
var PORTS = { postgres: 5432, mysql: 3306, mssql: 1433 };
// The database every server of that kind has, to prove a login works.
var PROBE = { postgres: 'postgres', mysql: undefined, mssql: 'master' };

function kindLabel(dbType) {
  var k = DB_TYPES.filter(function(t) { return t.value === dbType; })[0];
  return k ? k.label : String(dbType || 'Database');
}

function driverOf(dbType) {
  if (!PORTS[dbType]) throw fields.refuse('A database connection is PostgreSQL, MySQL or SQL Server' + (dbType ? ', not "' + dbType + '"' : '') + '.', 'DB_TYPE_REFUSED');
  return require('@xeplr/actions').drivers.db.getDriver(dbType);
}

module.exports = {
  name: 'database',
  label: 'Database',
  description: 'A database server: PostgreSQL, MySQL or SQL Server.',
  fields: [
    { name: 'dbType', label: 'Kind', kind: 'select', options: DB_TYPES, default: 'postgres', required: true, column: true },
    { name: 'host', label: 'Host', required: true, placeholder: 'db.example.com' },
    { name: 'port', label: 'Port', kind: 'number', help: 'Empty: the usual one (5432, 3306 or 1433).' },
    { name: 'user', label: 'User', required: true },
    { name: 'password', label: 'Password', kind: 'secret', help: 'Empty when the server asks for none.' },
    { name: 'database', label: 'Database', help: 'Optional. Empty: each step says which database on the server.' }
  ],

  check: function(login, columns) {
    if (!PORTS[columns.dbType]) driverOf(columns.dbType);
    if (login.port === undefined) login.port = PORTS[columns.dbType];
    if (!(Number.isInteger(login.port) && login.port > 0 && login.port < 65536)) throw fields.refuse('The port is a number from 1 to 65535.');
    return login;
  },

  summary: function(login, columns) {
    return kindLabel(columns.dbType) + ' · ' + login.user + '@' + login.host + ':' + login.port + (login.database ? '/' + login.database : '');
  },

  toConnection: function(login, row, ctx) {
    var c = { host: login.host, port: login.port, user: login.user, password: login.password };
    var inputs = (ctx && ctx.inputs) || {};
    var prefix = String((ctx && ctx.field) || '').replace(/ConnectionInfoId$/, '');
    var database = inputs[prefix ? prefix + 'Database' : 'database'] || login.database;
    if (database) c.database = database;
    return { dbType: row.dbType, connection: c };
  },

  // Signs in and runs SELECT 1, with a time limit that reaches the server.
  test: async function(login, columns, opts) {
    var driver = driverOf(columns.dbType);
    var pool = await driver.connect({
      host: login.host, port: login.port, user: login.user, password: login.password,
      database: login.database || PROBE[columns.dbType], maxConnections: 1, readOnly: true
    });
    try {
      await driver.query(pool, 'SELECT 1', [], { timeoutMs: (opts && opts.timeoutMs) || 15000, signal: opts && opts.signal });
    } finally {
      await driver.close(pool);
    }
    return 'Connected to ' + kindLabel(columns.dbType) + ' at ' + login.host;
  },

  DB_TYPES: DB_TYPES,
  PORTS: PORTS
};
