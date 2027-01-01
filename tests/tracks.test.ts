import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';

async function setup() {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
  const as = (cookie: string) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, {method, headers: {'Content-Type': 'application/json', ...(cookie ? {cookie} : {})}, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, body: await r.json().catch(() => null) as any};
  };
  const register = async (nick: string) => {
    const r = await fetch(base + '/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: `${nick}@example.com`, nick, password: 'long-password-123'})});
    return as(r.headers.get('set-cookie')!.split(';')[0]);
  };
  return {db, server, guest: as(''), register};
}
const start = Date.now() - 3_600_000;
const trip = (from = start, n = 10) => ({points: Array.from({length: n}, (_, i) => [from + i * 5000, 52.1 + i * 0.001, 21, 'LTE', -90 - i, '1800', `LTE:${i < 5 ? 6165249 : 6165250}:12:1300`, -11, 8, '26006'])});

test('routes belong to their owner only', async () => {
  const {db, server, guest, register} = await setup();
  try {
    const owner = await register('Kierowca'), other = await register('Obcy');
    assert.equal((await guest('POST', '/tracks', {trips: [trip()]})).status, 401);
    assert.equal((await guest('GET', '/tracks')).status, 401);
    const sent = await owner('POST', '/tracks', {trips: [trip()]});
    assert.equal(sent.status, 201); assert.deepEqual(sent.body.stored, [start]);
    // Sent again (a retry after a lost answer): still one route.
    await owner('POST', '/tracks', {trips: [trip()]});
    const list = (await owner('GET', '/tracks')).body.items;
    assert.equal(list.length, 1);
    assert.equal(list[0].points, 10); assert.equal(list[0].cells, 2); assert.deepEqual(list[0].rats, ['LTE']);
    assert.ok(Math.abs(list[0].meters - 1001) < 5);
    const full = (await owner('GET', `/tracks/${list[0].id}`)).body;
    assert.deepEqual(full.track[0], [start, 52.1, 21, 'LTE', -90, '1800', 'LTE:6165249:12:1300', -11, 8, '26006']);
    // Someone else, even signed in, neither sees nor removes it.
    assert.equal((await other('GET', '/tracks')).body.items.length, 0);
    assert.equal((await other('GET', `/tracks/${list[0].id}`)).status, 404);
    assert.equal((await other('DELETE', `/tracks/${list[0].id}`)).status, 404);
    assert.equal((await owner('DELETE', `/tracks/${list[0].id}`)).status, 200);
    assert.equal((await owner('GET', '/tracks')).body.items.length, 0);
  } finally { server.close(); db.close(); }
});

test('malformed route points are dropped and values out of range become unknown', async () => {
  const {db, server, register} = await setup();
  try {
    const user = await register('Kierowca');
    const points = [...trip().points, ['x', 1, 2], [start, 999, 21], [5, 52, 21], [start + 90_000, 52.2, 21, '<b>', -5, '<script>', 'nope', 999, 999, 'abc']];
    assert.equal((await user('POST', '/tracks', {trips: [{points}]})).status, 201);
    const id = (await user('GET', '/tracks')).body.items[0].id;
    const track = (await user('GET', `/tracks/${id}`)).body.track;
    assert.equal(track.length, 11);
    assert.deepEqual(track[10].slice(3), [null, null, null, null, null, null, null]);
    // The second SIM travels with the point; rubbish in its place is dropped.
    await user('POST', '/tracks', {trips: [{points: trip(start - 7_200_000).points.map((p, i) => [...p, i ? [['LTE', -101, '800', 'LTE:25601:5:6300', -12, 3, '26001'], 'x'] : 'x'])}]});
    const dual = (await user('GET', '/tracks')).body.items[1];
    assert.deepEqual(dual.plmns, ['26006', '26001']);
    const points2 = (await user('GET', `/tracks/${dual.id}`)).body.track;
    assert.equal(points2[0].length, 10); assert.deepEqual(points2[1][10], [['LTE', -101, '800', 'LTE:25601:5:6300', -12, 3, '26001']]);
    assert.equal((await user('POST', '/tracks', {trips: []})).status, 400);
    assert.equal((await user('POST', '/tracks', {trips: [trip(start, 20_001)]})).status, 400);
  } finally { server.close(); db.close(); }
});

test('the ranking lists only users who asked for it, and coverage stays without places', async () => {
  const {db, server, guest, register} = await setup();
  try {
    const listed = await register('Zapalony'), quiet = await register('Cichy');
    const sample = {lat: 52.2, lng: 21, mcc: '260', mnc: '06', tech: 'LTE', band: '800', rsrp: -95};
    assert.equal((await listed('POST', '/my/ranking', {enabled: true})).body.inRanking, true);
    for (const user of [listed, quiet]) {
      await user('POST', '/tracks', {trips: [trip()]});
      assert.equal((await user('POST', '/coverage', {samples: [sample, sample]})).body.accepted, 2);
    }
    await guest('POST', '/coverage', {samples: [sample]});
    const all = (await guest('GET', '/contributors?period=all')).body;
    assert.deepEqual(all.routes.map((r: any) => [r.nick, r.routes]), [['Zapalony', 1]]);
    assert.deepEqual(all.coverage, [{nick: 'Zapalony', avatar: null, samples: 2}]);
    // Nothing at all is kept about a user who is not listed.
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM coverage_contributions').get() as {n: number}).n, 1);
    assert.deepEqual((db.prepare('PRAGMA table_info(coverage_contributions)').all() as Array<{name: string}>).map(c => c.name), ['userId', 'month', 'samples']);
    // Turning it off hides the user at once.
    await listed('POST', '/my/ranking', {enabled: false});
    const after = (await guest('GET', '/contributors?period=month')).body;
    assert.deepEqual([after.routes, after.coverage], [[], []]);
  } finally { server.close(); db.close(); }
});
