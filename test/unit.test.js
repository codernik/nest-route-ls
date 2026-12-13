// Unit tests that need no Nest app. The CLI is tested end to end against a real app in nestjs-example-app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterRoutes } from '../lib/list-routes.js';
import { formatDetails, formatTable } from '../lib/format.js';

const route = (over = {}) => ({
  method: 'GET', path: '/a/:id', handler: 'A#b', controller: 'A', module: 'AModule', status: 200,
  middleware: [], guards: [], interceptors: [], pipes: [], filters: [], params: [], validation: [], metadata: {}, ...over,
});

test('filterRoutes by path, method list, guard and controller', () => {
  const routes = [
    route({ method: 'GET', path: '/users', handler: 'UsersController#findAll', guards: ['AuthGuard'] }),
    route({ method: 'POST', path: '/users', handler: 'UsersController#create', guards: ['AuthGuard', 'RolesGuard'] }),
    route({ method: 'ALL', path: '/ping', handler: 'PingController#ping' }),
  ];
  const handlers = (f) => filterRoutes(routes, f).map((r) => r.handler.split('#')[1]).join();
  assert.equal(handlers({ path: 'USERS' }), 'findAll,create');
  assert.equal(handlers({ method: 'post, put' }), 'create,ping');
  assert.equal(handlers({ guard: 'roles' }), 'create');
  assert.equal(handlers({ controller: 'ping' }), 'ping');
});

test('formatTable without color', () => {
  const out = formatTable([route()]);
  assert.match(out, /│ GET    │ \/a\/:id │ A#b     │ —      │/);
  assert.match(out, /1 route in 1 controller   GET 1/);
});

test('formatDetails shows params, validation warnings and metadata', () => {
  const out = formatDetails([
    route({
      params: [{ decorator: '@Param', name: 'id', type: 'number', pipes: ['ParseIntPipe'] }],
      validation: ['param.id: ParseIntPipe', 'warning: no ValidationPipe applies, so these DTO rules are not enforced'],
      metadata: { roles: '["admin"]' },
    }),
  ]);
  assert.match(out, /params\s+@Param\('id', ParseIntPipe\): number/);
  assert.match(out, /validation\s+param\.id: ParseIntPipe\n\s+warning: no ValidationPipe/);
  assert.match(out, /metadata\s+roles = \["admin"\]/);
});
