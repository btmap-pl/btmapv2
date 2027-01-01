import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openDatabase } from '../server/database.ts';
import { createApp } from '../server/app.ts';
import { recordTowerChange } from '../server/towerHistory.ts';
import { ensureTrackSchema } from '../server/tracks.ts';

async function setup() {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const call = (cookie: string) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) as any };
  };
  const register = async (nick: string) => {
    const r = await fetch(base + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${nick}@example.com`, nick, password: 'long-password-123' }) });
    return call(r.headers.get('set-cookie')!.split(';')[0]);
  };
  const station = (id: string, addedBy: string, operator = 'Kyivstar', nodeId = 251838) => db.prepare(`INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,addedBy,status,createdAt,country)
    VALUES(?,?,?,?,?,?,?,'BTMAP',?,'APPROVED','2026-12-12T10:00:00.000Z','UA')`).run(id, id, 'вул. Щоглова 4', '', 49.0128, 31.5142, JSON.stringify([{ name: operator, stationIds: [id], bands: [{ tech: 'LTE', band: '1800 (b3)', nodeId, cellId: 1 }] }]), addedBy);
  return { db, server, guest: call(''), register, station };
}
const start = Date.now() - 3_600_000;
const trip = (plmn: string, node: number, from = start) => ({ points: Array.from({ length: 10 }, (_, i) => [from + i * 5000, 49 + i * 0.001, 31.5, 'LTE', -90 - i, '1800', `LTE:${node * 256 + 1}:12:1300`, -11, 8, plmn]) });

test('a station names who added it and who helped, with an account', async () => {
  const { db, server, guest, register, station } = await setup();
  try {
    await register('Nela'); await register('Marek'); await register('Zablokowany');
    station('S1', 'Nela'); station('S2', 'Import KML');
    recordTowerChange(db, { towerId: 'S1', userNick: 'Marek', changeType: 'UPDATED', title: 'x', diff: { __cells: { old: null, new: [{ kind: 'added', cell: 'LTE 900' }] } } });
    recordTowerChange(db, { towerId: 'S1', userNick: 'Zablokowany', changeType: 'UPDATED', title: 'x' });
    db.prepare("INSERT INTO photos(id,towerId,userNick,url,createdAt,status) VALUES('p1','S1','Marek','/api/uploads/a.webp','2026-12-30T10:00:00.000Z','APPROVED'),('p2','S1','Nela','/api/uploads/b.webp','2026-12-30T10:00:00.000Z','PENDING')").run();
    db.prepare("UPDATE users SET role='BLOCKED' WHERE nick='Zablokowany'").run();
    const { items } = (await guest('GET', '/towers/S1/people')).body;
    assert.deepEqual(items.map((p: any) => [p.nick, p.did]), [['Nela', ['added']], ['Marek', ['cells', 'photos']]]);
    assert.equal(items[0].date, '2026-12-12T10:00:00.000Z');
    // No account, no person; no e-mail or id either.
    assert.deepEqual((await guest('GET', '/towers/S2/people')).body.items, []);
    assert.deepEqual(Object.keys(items[1]).sort(), ['avatar', 'date', 'did', 'nick']);
    assert.equal((await guest('GET', '/towers/nope/people')).status, 404);
  } finally { server.close(); db.close(); }
});

test('a phone that measured the station is named only after its owner agreed', async () => {
  const { db, server, guest, register, station } = await setup();
  try {
    const driver = await register('Kierowca');
    station('S1', 'Import KML');
    await driver('POST', '/tracks', { trips: [trip('25503', 251838), trip('25503', 251838, start - 7_200_000), trip('25501', 251838, start - 9_200_000), trip('25503', 251839, start - 11_200_000)] });
    assert.deepEqual((await guest('GET', '/towers/S1/people')).body.items, []);
    assert.equal((await driver('POST', '/my/profile', { country: 'UA', showHelp: 'tak' })).body.showHelp, false);
    assert.equal((await driver('POST', '/my/profile', { showHelp: true })).body.showHelp, true);
    // Saving the rest of the profile leaves the choice alone.
    assert.equal((await driver('POST', '/my/profile', { country: 'PL' })).body.showHelp, true);
    // The same number on another network and another station do not count.
    let { items } = (await guest('GET', '/towers/S1/people')).body;
    assert.deepEqual(items.map((p: any) => [p.nick, p.did, p.routes]), [['Kierowca', ['routes'], 2]]);
    // Deleting a route, and changing one's mind, work at once.
    const routes = (await driver('GET', '/tracks')).body.items;
    await driver('DELETE', `/tracks/${routes[0].id}`);
    ({ items } = (await guest('GET', '/towers/S1/people')).body);
    assert.equal(items[0].routes, 1);
    await driver('POST', '/my/profile', { showHelp: false });
    assert.deepEqual((await guest('GET', '/towers/S1/people')).body.items, []);
    await driver('DELETE', '/tracks');
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM track_nodes').get() as { n: number }).n, 0);
  } finally { server.close(); db.close(); }
});

test('routes sent before this version are indexed when the server starts', async () => {
  const { db, server, register } = await setup();
  try {
    const driver = await register('Kierowca');
    await driver('POST', '/tracks', { trips: [trip('25503', 251838)] });
    db.exec('DELETE FROM track_nodes; UPDATE tracks SET indexed=0');
    ensureTrackSchema(db);
    assert.deepEqual({ ...db.prepare('SELECT plmn,node,points FROM track_nodes').get() }, { plmn: '25503', node: 'LTE:251838', points: 10 });
    // Sent again with other cells: the old ones are forgotten.
    await driver('POST', '/tracks', { trips: [trip('25503', 300)] });
    assert.deepEqual(db.prepare('SELECT node FROM track_nodes').all().map(r => r.node), ['LTE:300']);
  } finally { server.close(); db.close(); }
});
