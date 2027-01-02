import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openDatabase } from '../server/database.ts';
import { createApp } from '../server/app.ts';
import type { SharedStation } from '../shared/routeStations.ts';
import { drives } from './fixtures/drive.ts';

async function setup() {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const call = (cookie: string) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) as any };
  };
  const register = async (nick: string, role?: string) => {
    const r = await fetch(base + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${nick}@example.com`, nick, password: 'long-password-123' }) });
    if (role) db.prepare('UPDATE users SET role=? WHERE nick=?').run(role, nick);
    return call(r.headers.get('set-cookie')!.split(';')[0]);
  };
  const guest = call('');
  const count = async () => (await guest('GET', '/found-stations/count')).body.countries;
  type Who = ReturnType<typeof call>;
  /** The list once every place is worked out. */
  const list = async (who: Who): Promise<SharedStation[]> => {
    for (let i = 0; i < 400; i++) {
      const { status, body } = await who('GET', '/found-stations');
      assert.equal(status, 200);
      if (!body.pending) return body.items;
      await new Promise(r => setTimeout(r, 50));
    }
    throw new Error('the places are not ready');
  };
  return { db, guest, register, count, list, end: () => { server.close(); db.close(); } };
}
const start = Date.now() - 86_400_000;
const MAST = { plmn: '25501', node: 73310, lat: 49.0151, lng: 31.5183, tac: 42501 };
const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_195, (a.lng - b.lng) * 111_195 * Math.cos(a.lat * Math.PI / 180));
const cell = { tech: 'LTE', band: '1800 (b3)', nodeId: 73310, cellId: 1, pci: 1, earfcn: 1300 };
const station = { operator: 'Vodafone UA', stationId: 'BT_UA_73310', address: 'Радіомісто, вул. Головна 14', province: '', lat: 49.0151, lng: 31.5183, mastType: 'Wieża kratowa', azimuths: [], technologies: ['LTE'], cells: [cell] };

test('everybody gets the number of stations still to add, per country and without repeats, never Polish ones', async () => {
  const { db, register, count, end } = await setup();
  try {
    assert.deepEqual(await count(), {});
    const one = await register('Pierwszy'), two = await register('Drugi');
    await one('POST', '/tracks', { trips: [...drives(MAST, start), ...drives({ ...MAST, plmn: '26001', node: 24102, lat: 52.1, lng: 21.3 }, start + 10_000_000)] });
    await two('POST', '/tracks', { trips: [...drives(MAST, start), ...drives({ ...MAST, plmn: '22610', node: 5120, lat: 45.9, lng: 25.1 }, start + 10_000_000)] });
    assert.deepEqual(await count(), { UA: 1, RO: 1 });
    // Sent by anybody and waiting: it is being added already. Refused, it is missing again.
    const sent = await one('POST', '/submit', { type: 'NEW_STATION', data: station });
    assert.equal(sent.body.status, 'PENDING', JSON.stringify(sent.body));
    assert.deepEqual(await count(), { RO: 1 });
    db.prepare("UPDATE queue SET status='REJECTED' WHERE id=?").run(sent.body.id);
    assert.deepEqual(await count(), { UA: 1, RO: 1 });
    await two('DELETE', '/tracks');
    assert.deepEqual(await count(), { UA: 1 });
  } finally { end(); }
});

test('moderators see the stations of users who agreed, and nothing about the users or their routes', async () => {
  const { db, guest, register, list, end } = await setup();
  try {
    const driver = await register('Kierowca'), other = await register('Inny'), moderator = await register('Mod', 'MODERATOR'), admin = await register('Admin', 'ADMIN');
    await driver('POST', '/tracks', { trips: drives(MAST, start) });
    await other('POST', '/tracks', { trips: drives({ ...MAST, node: 73400, lat: 49.03, lng: 31.53 }, start) });
    // Nobody has agreed yet, and agreeing takes a real yes.
    assert.equal((await driver('GET', '/auth/me')).body.shareFound, false);
    assert.equal((await driver('POST', '/my/profile', { shareFound: 'tak' })).body.shareFound, false);
    assert.deepEqual([await list(moderator), await list(admin)], [[], []]);

    assert.equal((await driver('POST', '/my/profile', { shareFound: true })).body.shareFound, true);
    // Saving something else in the profile leaves the choice as it was.
    assert.equal((await driver('POST', '/my/profile', { country: 'UA' })).body.shareFound, true);
    const items = await list(moderator);
    assert.deepEqual(items.map(s => [s.operator, s.country, s.node, s.tac, s.cells.length]), [['Vodafone UA', 'UA', 73310, 42501, 6]]);
    assert.ok(metres(items[0].estimate, MAST) <= Math.max(100, items[0].estimate.radiusM));
    assert.equal(items[0].estimate.sectors.length, 3);
    assert.deepEqual(await list(admin), items);
    // Only these fields leave the server: no measurements, no number of routes, no nick or id.
    assert.deepEqual(Object.keys(items[0]).sort(), ['cells', 'country', 'estimate', 'node', 'operator', 'plmn', 'tac']);
    assert.deepEqual(Object.keys(items[0].estimate).filter(k => !['lat', 'lng', 'radiusM', 'other', 'used', 'withDistance', 'sectors'].includes(k)), []);
    const driverId = String((db.prepare("SELECT id FROM users WHERE nick='Kierowca'").get() as { id: string }).id);
    assert.ok(!JSON.stringify(items).includes('Kierowca') && !JSON.stringify(items).includes(driverId));

    // Not for anybody else, nor for a moderator whose role is suspended.
    assert.equal((await guest('GET', '/found-stations')).status, 401);
    assert.equal((await driver('GET', '/found-stations')).status, 403);
    db.prepare("UPDATE users SET modSuspendedAt='2027-01-01' WHERE nick='Mod'").run();
    assert.equal((await moderator('GET', '/found-stations')).status, 403);
    db.prepare("UPDATE users SET modSuspendedAt=NULL WHERE nick='Mod'").run();

    // Taken back at once, and so are deleted routes.
    await driver('POST', '/my/profile', { shareFound: false });
    assert.deepEqual(await list(moderator), []);
    await driver('POST', '/my/profile', { shareFound: true });
    assert.equal((await list(moderator)).length, 1);
    await driver('DELETE', '/tracks');
    assert.deepEqual(await list(moderator), []);
  } finally { end(); }
});

test('a shared station leaves the list when it is added or sent, comes back when that is undone, and is listed once', async () => {
  const { db, register, list, end } = await setup();
  try {
    const driver = await register('Kierowca'), second = await register('Drugi'), admin = await register('Admin', 'ADMIN');
    const nodes = async () => (await list(admin)).map(s => s.node).sort();
    await driver('POST', '/tracks', { trips: drives(MAST, start) });
    // The second one only drove by one street, so the first one's place is the better of the two.
    await second('POST', '/tracks', { trips: [drives(MAST, start)[0], ...drives({ ...MAST, node: 73400, lat: 49.03, lng: 31.53 }, start + 10_000_000)] });
    for (const who of [driver, second]) await who('POST', '/my/profile', { shareFound: true });
    const both = await list(admin);
    assert.deepEqual(both.map(s => s.node).sort(), [73310, 73400]);
    await second('POST', '/my/profile', { shareFound: false });
    const alone = await list(admin);
    assert.ok(both.find(s => s.node === 73310)!.estimate.radiusM <= alone[0].estimate.radiusM);
    await second('POST', '/my/profile', { shareFound: true });

    db.prepare(`INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status,createdAt,country) VALUES('a','BT_UA_73310','x','',49.0151,31.5183,?,'BTMAP','APPROVED','2026-12-12','UA')`).run(JSON.stringify([{ name: 'Vodafone UA', bands: [cell] }]));
    assert.deepEqual(await nodes(), [73400]);
    db.prepare("UPDATE towers SET status='HIDDEN' WHERE id='a'").run();
    assert.deepEqual(await nodes(), [73310, 73400]);
    const sent = await second('POST', '/submit', { type: 'NEW_STATION', data: station });
    assert.deepEqual(await nodes(), [73400]);
    db.prepare("UPDATE queue SET status='REJECTED' WHERE id=?").run(sent.body.id);
    assert.deepEqual(await nodes(), [73310, 73400]);
    // A route sent later counts too, and several questions at once share the work.
    await driver('POST', '/tracks', { trips: drives({ ...MAST, node: 73500, lat: 49.05 }, start + 20_000_000) });
    const answers = await Promise.all([nodes(), nodes(), nodes()]);
    for (const a of answers) assert.deepEqual(a, [73310, 73400, 73500]);
  } finally { end(); }
});
