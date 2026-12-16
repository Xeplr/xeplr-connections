// What the connections' router serves, by group — for the app that mounts it.
//
// The app mounts `router()` and this list together (@xeplr/base-apis 3.3:
// `routes: { '/api/connections': { router: connections.router(cfg), catalog: connections.catalog } }`),
// and base-apis registers each route with the app's auth, with the app's
// prefix in front. Each route sits in the group of the name it checks with
// requireApi, and carries that name as `label` (the label rows are in
// migrations-auth/connections_0001_access.sql, mapped to roles there).
//
// Every route lib/router.js serves is here, and nothing else:
// test/catalog.test.js lists the real router and fails when they differ.
//
//   connections:view    the list, the types, one for its form, Test a saved one
//   connections:manage  add, edit, remove, try one before it is saved
//   connections:upload  a file straight to an S3 connection's bucket (signed links)
module.exports = {
  source: '@xeplr/connections',
  groups: ['connections:view', 'connections:manage', 'connections:upload'],
  routes: [
    { method: 'GET',    path: '/types',    group: 'connections:view', label: 'List connections' },
    { method: 'GET',    path: '/',         group: 'connections:view', label: 'List connections' },
    { method: 'GET',    path: '/:id',      group: 'connections:view', label: 'List connections' },
    { method: 'POST',   path: '/:id/test', group: 'connections:view', label: 'Test a connection' },
    { method: 'POST',   path: '/test',     group: 'connections:manage', label: 'Try a new connection' },
    { method: 'POST',   path: '/',         group: 'connections:manage', label: 'Save a connection' },
    { method: 'PATCH',  path: '/:id',      group: 'connections:manage', label: 'Save a connection' },
    { method: 'DELETE', path: '/:id',      group: 'connections:manage', label: 'Remove a connection' },
    { method: 'POST',   path: '/:id/s3/start',  group: 'connections:upload', label: 'Upload to a connection' },
    { method: 'POST',   path: '/:id/s3/links',  group: 'connections:upload', label: 'Upload to a connection' },
    { method: 'POST',   path: '/:id/s3/finish', group: 'connections:upload', label: 'Upload to a connection' },
    { method: 'POST',   path: '/:id/s3/cancel', group: 'connections:upload', label: 'Upload to a connection' }
  ],
  menus: [
    { name: 'Connections', group: 'connections:view' }
  ]
};
