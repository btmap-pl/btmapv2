import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openDatabase } from '../server/database.ts';
import { createApp } from '../server/app.ts';
import { bySector, placeOf, type RouteStations } from '../shared/routeStations.ts';
import { routeStations } from '../server/routeStations.ts';
import { drives } from './fixtures/drive.ts';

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
  return { db, guest: call(''), register, end: () => { server.close(); db.close(); } };
}
const start = Date.now() - 86_400_000;
const MAST = { plmn: '25501', node: 73310, lat: 49.0151, lng: 31.5183, tac: 42501 };
const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_195, (a.lng - b.lng) * 111_195 * Math.cos(a.lat * Math.PI / 180));
const near = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const cell = (nodeId: number, cellId: number) => ({ tech: 'LTE', band: '1800 (b3)', nodeId, cellId, pci: 1, earfcn: 1300 });
const station = (operator: string, stationId: string, cells: unknown[] = []) => ({ operator, stationId, address: 'Радіомісто, вул. Головна 14', province: '', lat: 49.0151, lng: 31.5183, mastType: 'Wieża kratowa', azimuths: [], technologies: ['LTE'], cells, notes: '' });

test('a station of the user\'s own routes comes with its cells, TAC and measurements, and can be placed', async () => {
  const { guest, register, end } = await setup();
  try {
    const driver = await register('Kierowca'), other = await register('Inny');
    assert.equal((await driver('POST', '/tracks', { trips: [...drives(MAST, start), ...drives({ ...MAST, node: 73400, lat: 49.03, lng: 31.53, tac: undefined }, start + 10_000_000)] })).status, 201);
    const { items, others } = (await driver('GET', '/my/route-stations')).body as RouteStations, s = items.find(i => i.node === 73310)!;
    assert.equal(items.length, 2);
    assert.deepEqual([s.operator, s.country, s.routes, s.tac], ['Vodafone UA', 'UA', 3, 42501]);
    assert.deepEqual(s.cells.map(c => [c.cell, c.pci, c.earfcn, c.band]), [[1, 210, 1300, '1800 (b3)'], [2, 211, 1300, '1800 (b3)'], [3, 212, 1300, '1800 (b3)'], [11, 210, 3564, '900 (b8)'], [12, 211, 3564, '900 (b8)'], [13, 212, 3564, '900 (b8)']]);
    assert.ok(s.cells.every(c => c.dbm < -40 && c.dbm >= Math.max(...s.points.filter(p => p[3] === c.cell).map(p => p[2]))));
    assert.equal(items.find(i => i.node === 73400)!.tac, null);

    const e = placeOf(s, others)!;
    assert.ok(metres(e, MAST) <= Math.max(100, e.radiusM), `${Math.round(metres(e, MAST))} m of ${e.radiusM}`);
    assert.deepEqual(e.sectors.length, 3);
    for (const [i, azimuth] of [40, 160, 280].entries()) assert.ok(near(e.sectors[i].azimuth, azimuth) <= 25, `${e.sectors[i].azimuth} for ${azimuth}`);
    assert.deepEqual(bySector(s, e).map(g => g.cells.map(c => c.cell)), [[1, 11], [2, 12], [3, 13]]);

    // Routes are their owner's only.
    assert.deepEqual((await other('GET', '/my/route-stations')).body.items, []);
    assert.equal((await guest('GET', '/my/route-stations')).status, 401);
  } finally { end(); }
});

test('nothing is estimated in Poland, from a few readings, or for a station BTMap has', async () => {
  const { db, register, end } = await setup();
  try {
    const driver = await register('Kierowca'), list = async () => ((await driver('GET', '/my/route-stations')).body as RouteStations).items.map(i => i.node).sort();
    const few = drives({ ...MAST, node: 73500 }, start + 30_000_000)[0];
    await driver('POST', '/tracks', { trips: [...drives(MAST, start), ...drives({ ...MAST, plmn: '26001', node: 24102, lat: 52.1, lng: 21.3 }, start + 10_000_000), { points: few.points.slice(0, 2) }] });
    assert.deepEqual(await list(), [73310]);
    // The same number in another network is another station.
    const add = (id: string, operator: string, stationId: string, bands: unknown[]) => db.prepare(`INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status,createdAt,country) VALUES(?,?,'x','',49,31,?,'BTMAP','APPROVED','2026-12-12','UA')`).run(id, stationId, JSON.stringify([{ name: operator, stationIds: [stationId], bands }]));
    add('a', 'Kyivstar', 'BT_UA_73310', [cell(73310, 1)]);
    assert.deepEqual(await list(), [73310]);
    add('b', 'Vodafone UA', 'KV0001', [cell(73310, 1)]);
    assert.deepEqual(await list(), []);
    // Asked for by its number it still comes, for the log analyser.
    assert.equal((await driver('GET', `/my/route-stations?station=${encodeURIComponent('25501|73310')}`)).body.items[0].node, 73310);
  } finally { end(); }
});

test('with more routes than are read at once, the stations of the newest routes are still shown', async () => {
  const { db, register, end } = await setup();
  try {
    const driver = await register('Kierowca'), day = 86_400_000;
    for (const [i, node] of [73310, 73400, 73500].entries()) assert.equal((await driver('POST', '/tracks', { trips: drives({ ...MAST, node, lat: 49.0151 + i * .03 }, start - (3 - i) * day) })).status, 201);
    const user = String((db.prepare("SELECT id FROM users WHERE nick='Kierowca'").get() as { id: string }).id), one = (db.prepare('SELECT SUM(points) AS n FROM tracks').get() as { n: number }).n / 3;
    assert.deepEqual(routeStations(db, user, undefined, { stations: 1, points: one }).items.map(i => i.node), [73500]);
    assert.equal(routeStations(db, user, undefined, { stations: 2, points: one * 3 }).items.length, 2);
  } finally { end(); }
});

test('a station sent for approval is shown to its author and the administration only, until it is decided', async () => {
  const { db, guest, register, end } = await setup();
  try {
    const driver = await register('Kierowca'), other = await register('Inny'), admin = await register('Admin');
    db.prepare("UPDATE users SET role='ADMIN' WHERE nick='Admin'").run();
    await driver('POST', '/tracks', { trips: drives(MAST, start) });
    const sent = await driver('POST', '/submit', { type: 'NEW_STATION', data: station('Vodafone UA', 'BT_UA_73310', [cell(73310, 1)]) });
    assert.equal(sent.body.status, 'PENDING', JSON.stringify(sent.body));
    assert.deepEqual((await driver('GET', '/my/route-stations')).body.items, []);

    const [mine] = (await driver('GET', '/waiting-stations')).body.items;
    assert.deepEqual([mine.id, mine.stationId, mine.country, mine.operators[0].name, mine.operators[0].bands[0].nodeId, mine.waiting], [`waiting:${sent.body.id}`, 'BT_UA_73310', 'UA', 'Vodafone UA', 73310, { nick: 'Kierowca', mine: true, photos: [] }]);
    assert.deepEqual((await other('GET', '/waiting-stations')).body.items, []);
    assert.equal((await guest('GET', '/waiting-stations')).status, 401);
    assert.equal((await admin('GET', '/waiting-stations')).body.items[0].waiting.mine, false);
    // Nor does it slip into the public list.
    assert.equal((await guest('GET', '/towers?minLat=49&maxLat=49.1&minLng=31.4&maxLng=31.6')).body.items.length, 0);

    assert.equal((await admin('POST', '/admin/moderate', { id: sent.body.id, action: 'REJECT', reason: 'x' })).status, 200);
    assert.deepEqual((await driver('GET', '/waiting-stations')).body.items, []);
    assert.equal((await driver('GET', '/my/route-stations')).body.items.length, 1);
  } finally { end(); }
});

test('TAC in a route: kept for both SIMs, and routes of older versions stay as they were', async () => {
  const { register, end } = await setup();
  try {
    const driver = await register('Kierowca');
    const old = [start, 49, 31.5, 'LTE', -90, 'B3', 'LTE:18767361:1:1300', -10, 5, '25501'], second = ['LTE', -95, 'B8', 'LTE:64470529:2:3564', -11, 4, '25503'];
    const at = (i: number, ...more: unknown[]) => [start + i * 5000, ...old.slice(1), ...more];
    const { stored } = (await driver('POST', '/tracks', { trips: [{ points: [at(0), at(1, null, 234), at(2, null, null, 42501), at(3, [[...second, null, 41205]], 156, 42501), at(4, null, null, 0), at(5, [second])] }] })).body;
    assert.equal(stored.length, 1);
    const id = (await driver('GET', '/tracks')).body.items[0].id, { track } = (await driver('GET', `/tracks/${id}`)).body;
    assert.deepEqual(track.map((p: unknown[]) => p.slice(10)), [[], [null, 234], [null, null, 42501], [[[...second, null, 41205]], 156, 42501], [], [[second]]]);
    const cells = (await driver('GET', `/tracks/${id}/stations?plmn=25503`)).body.cells;
    assert.equal((Object.values(cells)[0] as { tac: number }).tac, 41205);
  } finally { end(); }
});
