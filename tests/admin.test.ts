import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openDatabase } from '../server/database.ts';
import { createApp } from '../server/app.ts';

async function setup(syncs = {}) {
  const db = openDatabase(':memory:');
  const server = createApp(db, undefined, { syncs }).listen(0); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const call = async (path: string, { cookie = '', method = 'GET', body }: { cookie?: string; method?: string; body?: unknown } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  const register = async (nick: string) => (await call('/api/auth/register', { method: 'POST', body: { email: `${nick}@example.com`, nick, password: 'a-long-password' } })).cookie;
  const admin = await register('Admin');
  db.prepare("UPDATE users SET role='ADMIN' WHERE nick='Admin'").run();
  const user = await register('Jan');
  const idOf = (nick: string) => String((db.prepare('SELECT id FROM users WHERE nick=?').get(nick) as { id: string }).id);
  return { db, server, call, admin, user, idOf, close: () => { server.close(); db.close(); } };
}

test('admin panel needs an admin and shows an overview', async () => {
  const s = await setup();
  assert.equal((await s.call('/api/admin/overview', { cookie: s.user })).status, 403);
  const { status, json } = await s.call('/api/admin/overview', { cookie: s.admin });
  assert.equal(status, 200);
  assert.equal(json.users.total, 2);
  assert.equal(json.users.admins, 1);
  assert.ok(json.system.databaseMb >= 0);
  const users = await s.call('/api/admin/users?q=jan', { cookie: s.admin });
  assert.deepEqual(users.json.map((u: { nick: string }) => u.nick), ['Jan']);
  s.close();
});

test('a blocked account is signed out and cannot sign in again', async () => {
  const s = await setup();
  const blocked = await s.call(`/api/admin/users/${s.idOf('Jan')}`, { cookie: s.admin, method: 'PATCH', body: { role: 'BLOCKED' } });
  assert.equal(blocked.json.role, 'BLOCKED');
  assert.equal((await s.call('/api/auth/me', { cookie: s.user })).json, null);
  const login = await s.call('/api/auth/login', { method: 'POST', body: { email: 'jan@example.com', password: 'a-long-password' } });
  assert.equal(login.status, 403);
  // Unblocked, the account signs in again.
  await s.call(`/api/admin/users/${s.idOf('Jan')}`, { cookie: s.admin, method: 'PATCH', body: { role: 'USER' } });
  assert.equal((await s.call('/api/auth/login', { method: 'POST', body: { email: 'jan@example.com', password: 'a-long-password' } })).status, 200);
  s.close();
});

test('the last admin cannot be demoted, points are validated', async () => {
  const s = await setup();
  const self = await s.call(`/api/admin/users/${s.idOf('Admin')}`, { cookie: s.admin, method: 'PATCH', body: { role: 'USER' } });
  assert.equal(self.status, 400);
  assert.equal((await s.call(`/api/admin/users/${s.idOf('Jan')}`, { cookie: s.admin, method: 'PATCH', body: { points: -5 } })).status, 400);
  assert.equal((await s.call(`/api/admin/users/${s.idOf('Jan')}`, { cookie: s.admin, method: 'PATCH', body: { points: 42 } })).json.points, 42);
  s.close();
});

test('coverage of one operator can be removed and syncs started by hand', async () => {
  let ran = 0;
  const s = await setup({ uke: { syncNow: async () => { ran++; } } });
  s.db.prepare("INSERT INTO coverage(operator,tech,band,gy,gx,samples,rsrp_sum,rsrp_best,updated) VALUES ('Plus','LTE','1800',1,1,3,-300,-90,'2026-12-01')").run();
  const removed = await s.call('/api/admin/coverage/Plus', { cookie: s.admin, method: 'DELETE' });
  assert.equal(removed.json.removed, 1);
  assert.equal((await s.call('/api/admin/coverage/Nope', { cookie: s.admin, method: 'DELETE' })).status, 400);
  assert.equal((await s.call('/api/admin/sync/uke', { cookie: s.admin, method: 'POST', body: {} })).status, 202);
  assert.equal((await s.call('/api/admin/sync/radiolines', { cookie: s.admin, method: 'POST', body: {} })).status, 404);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ran, 1);
  const logs = await s.call('/api/admin/logs', { cookie: s.admin });
  assert.ok(logs.json.some((l: { action: string }) => l.action === 'DELETE_COVERAGE'));
  s.close();
});
