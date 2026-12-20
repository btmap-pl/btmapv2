import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';

test('stations share a site only when the submitter picked the other station’s mast', async () => {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
  const r = await fetch(base + '/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: 'mod@example.com', nick: 'Mod', password: 'long-password-123'})});
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  db.prepare("UPDATE users SET role='ADMIN' WHERE nick='Mod'").run();
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, {method, headers: {'Content-Type': 'application/json', cookie}, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: res.status, body: await res.json().catch(() => null) as any};
  };
  const station = (operator: string, stationId: string, lat: number, lng: number, mastTowerId?: string) =>
    call('POST', '/submit', {type: 'NEW_STATION', data: {operator, stationId, address: 'Kraków, Długa 1', province: 'Małopolskie', lat, lng, cells: [], mastTowerId}});
  try {
    const first = (await station('Orange', 'KRA001', 50.06, 19.94)).body.towerId;
    // A neighbour 20 m away, without picking the mast: not the same site.
    const neighbour = (await station('Play', 'KRA002', 50.06018, 19.94)).body.towerId;
    assert.deepEqual((await call('GET', `/towers/${first}/site`)).body.items, []);
    // Put on the first station's mast: one site, listed from both sides.
    const shared = (await station('Plus', 'KRA003', 50.06, 19.94, first)).body.towerId;
    const siteOf = (id: string) => (db.prepare('SELECT siteId FROM towers WHERE id=?').get(id) as {siteId: string | null}).siteId;
    assert.equal(siteOf(first), first); assert.equal(siteOf(shared), first); assert.equal(siteOf(neighbour), null);
    assert.deepEqual((await call('GET', `/towers/${first}/site`)).body.items.map((t: any) => t.id), [shared]);
    assert.deepEqual((await call('GET', `/towers/${shared}/site`)).body.items.map((t: any) => t.id), [first]);
    // A third operator picking the second one joins the same site.
    const third = (await station('T-Mobile', 'KRA004', 50.06, 19.94, shared)).body.towerId;
    assert.equal(siteOf(third), first);
    // The map list carries the site, so the markers can be merged.
    const map = (await call('GET', '/towers?minLat=50.05&maxLat=50.07&minLng=19.93&maxLng=19.95&view=map&source=BTMAP')).body.items;
    assert.equal(map.filter((t: any) => t.siteId === first).length, 3);
  } finally {
    server.close();
  }
});
