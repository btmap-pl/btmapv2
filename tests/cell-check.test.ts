import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import type {AddressInfo} from 'node:net';
import {createApp} from '../server/app.ts';
import {checkCells, withCell, type AskedCell} from '../server/cellCheck.ts';
import {openDatabase} from '../server/database.ts';

const lte = (enb: number, cid: number, pci: number | '' = 10, ch: number | '' = 1800) => `LTE:${enb * 256 + cid}:${pci}:${ch}`;
const ask = (key: string, plmn: string | null, more: Partial<AskedCell> = {}): AskedCell => ({key, plmn, tac: null, band: null, lat: 52, lng: 21, dbm: -90, n: 5, ...more});
function setup() {
  const db = openDatabase(':memory:');
  const add = (id: string, source: string, operator: string, stationId: string, lat: number, lng: number, bands: unknown[], country = 'PL') =>
    db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status,country) VALUES(?,?,?,'',?,?,?,?,'APPROVED',?)")
      .run(id, stationId, `Adres ${id}`, lat, lng, JSON.stringify([{name: operator, stationIds: [stationId], bands}]), source, country);
  return {db, add};
}
const bands = (id: string, db: ReturnType<typeof openDatabase>) => JSON.parse(String((db.prepare('SELECT operators FROM towers WHERE id=?').get(id) as {operators: string}).operators))[0].bands as Array<Record<string, unknown>>;

test('each cell is compared with the station its number names', () => {
  const {db, add} = setup();
  add('BTMAP_a', 'BTMAP', 'Kyivstar', 'BT_UA_1', 50.45, 30.52, [
    {tech: 'LTE', band: '1800 (b3)', nodeId: 700, cellId: 1, pci: 10, earfcn: 1800, tac: 77}, {tech: 'LTE', band: '1800 (b3)', nodeId: 700, cellId: 2, pci: 11, earfcn: 1800, tac: 77},
    {tech: 'LTE', band: '2600 (b7)', nodeId: 700, pci: 12, earfcn: 3000}, {tech: 'GSM', band: '900', cellId: 501, lac: 9}, {tech: 'UMTS', band: '2100 (b1)', nodeId: 40, cellId: 6, pci: 200, earfcn: 10663},
    {tech: '5G', band: '3500 (n78)', nodeId: 5000, cellId: 3, pci: 300, earfcn: 640000},
  ], 'UA');
  const at = {lat: 50.451, lng: 30.521};
  const cell = (key: string, more: Partial<AskedCell> = {}) => ask(key, '25503', {...at, ...more});
  const status = (key: string, more: Partial<AskedCell> = {}) => { const [r] = checkCells(db, [cell(key, more)]); return [r.status, r.station?.id, ...(r.diffs ?? []).map(d => `${d.field}:${d.old}>${d.new}`)]; };
  assert.deepEqual(status(lte(700, 1), {tac: 77}), ['known', 'BTMAP_a']);
  // What the source does not say is not a difference.
  assert.deepEqual(status(lte(700, 1, '', '')), ['known', 'BTMAP_a']);
  assert.deepEqual(status(lte(700, 3)), ['new', 'BTMAP_a']);
  assert.deepEqual(status(lte(700, 2, 99)), ['pci', 'BTMAP_a', 'pci:11>99']);
  assert.deepEqual(status(lte(700, 1, 10, 3000), {tac: 78}), ['changed', 'BTMAP_a', 'earfcn:1800>3000', 'band:1800 (b3)>2600 (b7)', 'tac:77>78']);
  // The cell is there, only its number was not known.
  assert.deepEqual(status(lte(700, 21, 12, 3000)), ['changed', 'BTMAP_a', 'cellId:>21']);
  assert.deepEqual(status(lte(701, 1)), ['missing', undefined]);
  assert.deepEqual(status('GSM:501::', {tac: 9}), ['known', 'BTMAP_a']);
  assert.deepEqual(status('GSM:501::', {tac: 10}), ['missing', undefined]);
  assert.deepEqual(status(`WCDMA:${40 * 65536 + 6}:200:10663`), ['known', 'BTMAP_a']);
  assert.deepEqual(status(`NR:${5000 * 4096 + 3}:300:640000`), ['known', 'BTMAP_a']);
  assert.deepEqual(status(`NR:${5000 * 4096 + 4}:301:640000`), ['new', 'BTMAP_a']);
  // Far away it is another cell; without a place the number decides.
  assert.deepEqual(status(lte(700, 1), {lat: 48.5, lng: 35}), ['missing', undefined]);
  assert.deepEqual(status(lte(700, 1), {lat: null, lng: null}), ['known', 'BTMAP_a']);
  // No number, another network, a network outside BTMap.
  assert.deepEqual(status('LTE::10:1800'), ['none', undefined]);
  assert.equal(checkCells(db, [ask(lte(700, 1), '25506', at)])[0].status, 'missing');
  assert.equal(checkCells(db, [ask(lte(700, 1), '23001', at)])[0].status, 'none');
});

test('of two readings of one cell the rarer is only doubtful', () => {
  const {db} = setup();
  const [often, rare] = checkCells(db, [ask(lte(5, 1, 10), '26006', {n: 40}), ask(lte(5, 1, 77), '26006', {n: 1})]);
  assert.deepEqual([often.doubt, rare.doubt], [undefined, true]);
});

test('Polish stations from the registry: new cells of Plus and of the shared masts', () => {
  const {db, add} = setup();
  add('UKE_plus', 'UKE', 'Plus', 'BT24102', 52.001, 21, [{tech: 'LTE', band: '1800'}]);
  add('UKE_tm', 'UKE', 'T-Mobile', '51234', 52.002, 21, [{tech: 'LTE', band: '1800'}]);
  add('UKE_play', 'UKE', 'Play', 'WAR1010', 52.001, 21, [{tech: 'LTE', band: '1800'}]);
  const [plus, orange, play] = checkCells(db, [ask(lte(24102, 1), '26001'), ask(lte(151234, 1), '26003'), ask(lte(777, 1), '26006')]);
  assert.deepEqual([plus.status, plus.station?.id], ['new', 'UKE_plus']);
  assert.deepEqual([orange.status, orange.station?.id, orange.station?.host], ['new', 'UKE_tm', 'T-Mobile']);
  // Near and with the band, but its number is not known.
  assert.deepEqual([play.status, play.station], ['missing', undefined]);
});

test('a cell is put on a station without touching the others', () => {
  const others = [{tech: 'LTE', band: '1800 (b3)', nodeId: 7, cellId: 1, pci: 1, earfcn: 1800, azimuth: 120}, {tech: 'LTE', band: '800'}];
  const cell = (more: object) => ({tech: 'LTE', band: '1800 (b3)', nodeId: 7, cellId: 1, pci: 5, earfcn: 1800, ...more});
  // The same cell: new values, its azimuth stays.
  assert.deepEqual(withCell(others, cell({})), [{...others[0], pci: 5}, others[1]]);
  // The registry's empty 800 MHz row becomes the first 800 MHz cell; the next one is added.
  const first = withCell(others, cell({band: '800 (b20)', cellId: 11, earfcn: 6400}));
  assert.deepEqual([first.length, first[0], first[1].cellId, first[1].band], [2, others[0], 11, '800']);
  assert.equal(withCell(first, cell({band: '800 (b20)', cellId: 12, earfcn: 6400})).length, 3);
});

test('every ticked cell becomes a submission of its own, and approving one adds just that cell', async () => {
  const {db, add} = setup();
  add('UKE_plus', 'UKE', 'Plus', 'BT24102', 52.001, 21, [{tech: 'LTE', band: '1800'}, {tech: 'LTE', band: '800'}]);
  add('UKE_play', 'UKE', 'Play', 'WAR1010', 52.001, 21, [{tech: 'LTE', band: '1800'}]);
  add('UKE_play2', 'UKE', 'Play', 'WAR1011', 52.02, 21, [{tech: 'LTE', band: '1800'}]);
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const as = (cookie: string) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, {method, headers: {'Content-Type': 'application/json', ...(cookie ? {cookie} : {})}, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, body: await r.json() as any};
  };
  const register = async (nick: string) => as((await fetch(base + '/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: `${nick}@example.com`, nick, password: 'long-password-123'})})).headers.get('set-cookie')!.split(';')[0]);
  try {
    const guest = as(''), user = await register('Kierowca'), admin = await register('Szef');
    db.prepare("UPDATE users SET role='ADMIN' WHERE nick='Szef'").run();
    const cells = [ask(lte(24102, 1), '26001'), ask(lte(24102, 2, 11), '26001'), ask(lte(24102, 11, 12, 6400), '26001'), ask(lte(777, 1, 40), '26006', {lat: 52.012345, lng: 21.012345}), ask('LTE::5:1800', '26001')];
    assert.equal((await guest('POST', '/cells/check', {cells})).status, 401);
    assert.equal((await guest('POST', '/submit/cells', {cells})).status, 401);
    assert.deepEqual((await user('POST', '/cells/check', {cells: [...cells, {key: 'x'}]})).body.items.map((c: any) => c.status), ['new', 'new', 'new', 'missing', 'none', 'none']);
    assert.equal((await user('POST', '/cells/check', {cells: []})).status, 400);
    assert.equal((await user('POST', '/submit/cells', {cells: Array.from({length: 201}, () => cells[0])})).status, 400);

    const sent = await user('POST', '/submit/cells', {source: {kind: 'file', name: 'moje.ntm'}, cells: [...cells, cells[0]]});
    assert.equal(sent.status, 201);
    assert.deepEqual(sent.body, {sent: 4, items: ['sent', 'sent', 'sent', 'sent', 'invalid', 'waiting']});
    // Sent once: until a decision nobody sends the same cell again.
    assert.deepEqual((await user('POST', '/submit/cells', {cells: [cells[0]]})).body, {sent: 0, items: ['waiting']});
    assert.equal((await user('POST', '/cells/check', {cells: [cells[0]]})).body.items[0].waiting, true);
    assert.deepEqual((await user('GET', '/my/submissions')).body.map((s: any) => [s.type, s.status, s.data]), Array(4).fill(['CELL', 'PENDING', undefined]));
    assert.ok((await user('GET', '/my/submissions')).body.some((s: any) => s.title === 'LTE 1800 (b3) · eNB 24102 · CID 1'));

    const queue = (await admin('GET', '/admin/queue')).body;
    assert.deepEqual(queue.map((q: any) => [q.type, q.data.status, q.data.cell.cellId, q.data.towerId]), [['CELL', 'new', 1, 'UKE_plus'], ['CELL', 'new', 2, 'UKE_plus'], ['CELL', 'new', 11, 'UKE_plus'], ['CELL', 'missing', 1, null]]);
    // The user's place: none for a cell with a station, about 100 m for one without.
    assert.deepEqual([queue[0].data.asked.lat, queue[3].data.asked.lat, queue[3].data.lat], [52.001, 52.012, 52.012]);
    assert.equal((await user('POST', '/admin/moderate', {id: queue[0].id, action: 'APPROVE'})).status, 403);

    const decide = (i: number, action: string, more = {}) => admin('POST', '/admin/moderate', {id: queue[i].id, action, ...more});
    assert.deepEqual((await decide(0, 'APPROVE')).body, {ok: true, towerId: 'BTMAP_plus'});
    // The registry's 1800 MHz row took the cell, 800 MHz stays as it was, and the registry itself is untouched.
    assert.deepEqual(bands('BTMAP_plus', db).map(b => [b.band, b.nodeId ?? null, b.cellId ?? null, b.pci ?? null]), [['1800', 24102, 1, 10], ['800', null, null, null]]);
    assert.deepEqual(bands('UKE_plus', db), [{tech: 'LTE', band: '1800'}, {tech: 'LTE', band: '800'}]);
    assert.equal((await decide(1, 'REJECT')).status, 200);
    assert.equal(bands('BTMAP_plus', db).length, 2);
    await decide(2, 'APPROVE');
    assert.deepEqual(bands('BTMAP_plus', db).map(b => [b.band, b.cellId]), [['1800', 1], ['800', 11]]);
    // A cell without a station waits for the moderator's choice.
    const blind = await decide(3, 'APPROVE');
    assert.deepEqual([blind.status, blind.body.error], [400, 'Wybierz stację, do której należy ta komórka.']);
    assert.match((await decide(3, 'APPROVE', {towerId: 'UKE_plus'})).body.error, /nie ma operatora Play/);
    assert.deepEqual((await decide(3, 'APPROVE', {towerId: 'UKE_play2'})).body, {ok: true, towerId: 'BTMAP_play2'});

    // From now on the database knows them, the rejected one is new again and its place's station is certain.
    const after = (await user('POST', '/cells/check', {cells: [cells[0], cells[1], cells[3], {...cells[3], key: lte(777, 2, 41)}, {...cells[0], key: lte(24102, 1, 99)}].map((c, i) => ({...c, n: i === 4 ? 9 : 5}))})).body.items;
    assert.deepEqual(after.map((c: any) => [c.status, c.station?.id]), [['known', 'UKE_plus'], ['new', 'UKE_plus'], ['known', 'BTMAP_play2'], ['new', 'BTMAP_play2'], ['pci', 'UKE_plus']]);
    assert.equal((db.prepare("SELECT points FROM users WHERE nick='Kierowca'").get() as {points: number}).points, 6);
    // Another PCI changes the PCI and nothing else.
    await user('POST', '/submit/cells', {cells: [{...cells[0], key: lte(24102, 1, 99, '')}]});
    const again = (await admin('GET', '/admin/queue')).body;
    assert.deepEqual(again.map((q: any) => [q.data.status, q.data.diffs]), [['pci', [{field: 'pci', old: '10', new: '99'}]]]);
    await admin('POST', '/admin/moderate', {id: again[0].id, action: 'APPROVE'});
    assert.deepEqual(bands('BTMAP_plus', db).map(b => [b.cellId, b.pci, b.earfcn]), [[1, 99, 1800], [11, 12, 6400]]);
    assert.match(String((db.prepare("SELECT title FROM tower_history WHERE towerId='BTMAP_plus' ORDER BY rowid DESC LIMIT 1").get() as {title: string}).title), /Komórka z logu: LTE 1800 · eNB 24102 · CID 1/);
  } finally { server.close(); db.close(); }
});

test('the cells of a route come with their comparison', async () => {
  const {db, add} = setup();
  add('UKE_plus', 'UKE', 'Plus', 'BT24102', 52.001, 21, [{tech: 'LTE', band: '1800'}]);
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`, json = {'Content-Type': 'application/json'};
  try {
    const cookie = (await fetch(base + '/auth/register', {method: 'POST', headers: json, body: JSON.stringify({email: 'k@example.com', nick: 'Kierowca', password: 'long-password-123'})})).headers.get('set-cookie')!.split(';')[0];
    const points = Array.from({length: 10}, (_, i) => [1_790_000_000_000 + i * 5000, 52 + i * 0.001, 21, 'LTE', -90 + (i === 4 ? 9 : 0), '1800', i === 9 ? lte(24102, 1, 88) : lte(24102, 1), null, null, '26001']);
    await fetch(base + '/tracks', {method: 'POST', headers: {...json, cookie}, body: JSON.stringify({trips: [{points}]})});
    const id = ((await (await fetch(base + '/tracks', {headers: {cookie}})).json()) as any).items[0].id;
    const r = (await (await fetch(`${base}/tracks/${id}/stations`, {headers: {cookie}})).json()) as any;
    assert.deepEqual([r.cells[lte(24102, 1)].check.status, r.cells[lte(24102, 1)].n, r.cells[lte(24102, 1)].lat, r.cells[lte(24102, 1)].check.station.id], ['new', 9, 52.004, 'UKE_plus']);
    assert.equal(r.cells[lte(24102, 1, 88)].check.doubt, true);
  } finally { server.close(); db.close(); }
});
