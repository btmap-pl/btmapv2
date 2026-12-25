import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/database.ts';
import {matchTrackStations, sharedMast} from '../server/trackStations.ts';
import {trackOfNetwork, type TrackPoint} from '../server/tracks.ts';
import {parseCellSearch} from '../shared/cellSearch.ts';

const lte = (enb: number, sector = 1, pci = 10, ch = 1300) => `LTE:${enb * 256 + sector}:${pci}:${ch}`;
/** Points north along one meridian, ~111 m apart, strongest at [peak]. */
const drive = (lat: number, lng: number, n: number, peak: number, cell: string, plmn: string | null, band = '1800'): TrackPoint[] =>
  Array.from({length: n}, (_, i) => [1_790_000_000_000 + i * 5000, lat + i * 0.001, lng, 'LTE', -70 - Math.abs(i - peak) * 2, band, cell, null, null, plmn]);
function setup() {
  const db = openDatabase(':memory:');
  const add = (id: string, source: string, operator: string, stationId: string, lat: number, lng: number, bands: unknown[], country = 'PL') =>
    db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status,country) VALUES(?,?,?,'',?,?,?,?,'APPROVED',?)")
      .run(id, stationId, `Adres ${id}`, lat, lng, JSON.stringify([{name: operator, stationIds: [stationId], bands}]), source, country);
  return {db, add};
}
const b = (...mhz: string[]) => mhz.map(band => ({tech: 'LTE', band}));

test('Plus cells are matched by the eNB in the UKE station number', () => {
  const {db, add} = setup();
  add('dobra', 'UKE', 'Plus', 'BT24102', 52.0, 21.03, b('1800'));
  add('blizsza', 'UKE', 'Plus', 'BT24103', 52.005, 21.0, b('1800'));
  add('inna', 'UKE', 'Play', 'BT24102', 52.005, 21.0, b('1800'));
  const r = matchTrackStations(db, drive(52.0, 21.0, 10, 5, lte(24102), '26001'));
  assert.equal(r.operator, 'Plus'); assert.equal(r.networkUnknown, false);
  assert.deepEqual([r.stations[lte(24102)].id, r.stations[lte(24102)].kind, r.stations[lte(24102)].source], ['dobra', 'exact', 'UKE']);
  // A route saved without its network: the numbers tell that it was Plus.
  const old = matchTrackStations(db, drive(52.0, 21.0, 10, 5, lte(24102), null));
  assert.deepEqual([old.operator, old.networkUnknown, old.operators], ['Plus', true, ['Plus', 'T-Mobile', 'Orange', 'Play']]);
});

test('other networks are matched by place and bands, and say how sure it is', () => {
  const {db, add} = setup();
  add('maszt', 'UKE', 'Play', 'WAR1010', 52.005, 21.003, b('800', '1800'));
  add('bez-pasma', 'UKE', 'Play', 'WAR1011', 52.005, 21.0, b('800'));
  add('daleka', 'UKE', 'Play', 'WAR1012', 52.05, 21.0, b('1800'));
  const cell = lte(777), track = drive(52.0, 21.0, 10, 5, cell, '26006');
  assert.deepEqual([matchTrackStations(db, track).stations[cell].id, matchTrackStations(db, track).stations[cell].kind], ['maszt', 'likely']);
  // A second station about as near: still shown, but as a guess.
  add('rywal', 'UKE', 'Play', 'WAR1013', 52.005, 20.9965, b('1800'));
  assert.deepEqual([matchTrackStations(db, track).stations[cell].id, matchTrackStations(db, track).stations[cell].kind], ['maszt', 'guess']);
  // A community link settles it.
  db.prepare("INSERT INTO node_links(operator,tech,nodeId,stationId,towerId,addedBy,createdAt) VALUES('Play','LTE',777,'WAR1013','x','t','2026')").run();
  assert.deepEqual([matchTrackStations(db, track).stations[cell].id, matchTrackStations(db, track).stations[cell].kind], ['rywal', 'exact']);
  // Another operator never gets Play's stations.
  assert.deepEqual(matchTrackStations(db, drive(52.0, 21.0, 10, 5, cell, '26003')).stations, {});
});

test('abroad cells are matched to stations added to BTMap', () => {
  const {db, add} = setup();
  add('ua', 'BTMAP', 'lifecell', 'BT_UA_802038', 50.456, 30.52, [{tech: 'LTE', band: '2600 (b7)', nodeId: 802038}], 'UA');
  add('obca', 'BTMAP', 'Kyivstar', 'K1', 50.455, 30.52, [{tech: 'LTE', band: '2600 (b7)', nodeId: 5}], 'UA');
  const known = lte(802038, 13), unknown = lte(999);
  const r = matchTrackStations(db, [...drive(50.45, 30.52, 10, 5, known, '25506', '2600'), ...drive(50.46, 30.52, 10, 2, unknown, '25506', '2600')]);
  assert.equal(r.country, 'UA'); assert.equal(r.operator, 'lifecell');
  assert.deepEqual([r.stations[known].id, r.stations[known].kind], ['ua', 'exact']);
  // The database is incomplete there, so the nearest station is never more than a guess.
  assert.equal(r.stations[unknown].kind, 'guess');
  assert.equal(parseCellSearch('255 06 eNB 802038')?.operator, 'lifecell');
});

test('a route of two SIMs is split by network', () => {
  const [p] = drive(52, 21, 1, 0, lte(1), '26001');
  p.push([['NR', -88, '3500', 'NR:5:6:7', -11, 9, '26006']]);
  assert.deepEqual(trackOfNetwork([p], '26006')[0].slice(3), ['NR', -88, '3500', 'NR:5:6:7', -11, 9, '26006']);
  assert.equal(trackOfNetwork([p], '26001')[0][4], -70);
  assert.deepEqual(trackOfNetwork([p], '26003')[0].slice(3), [null, null, null, null, null, null, '26003']);
});

test('Orange and T-Mobile share masts: the first digit of the eNB says whose, the rest is the N! number', () => {
  assert.deepEqual(sharedMast('Orange', 'LTE', 281993), {host: 'Orange', number: 81993});
  assert.deepEqual(sharedMast('T-Mobile', 'LTE', 114089), {host: 'T-Mobile', number: 14089});
  assert.equal(sharedMast('Plus', 'LTE', 281993), null); assert.equal(sharedMast('Orange', 'LTE', 24102), null);
  const {db, add} = setup();
  add('numer', 'UKE', 'Orange', '81993', 52.0, 21.06, b('1800'));
  add('blizsza', 'UKE', 'Orange', '4371', 52.005, 21.0, b('1800'));
  add('tm', 'UKE', 'T-Mobile', '68124', 52.005, 21.004, b('1800'));
  const route = (enb: number, plmn: string) => matchTrackStations(db, drive(52.0, 21.0, 10, 5, lte(enb), plmn)).stations[lte(enb)];
  // By the number, although another station is nearer; the T-Mobile SIM is on the same mast.
  assert.deepEqual([route(281993, '26003').id, route(281993, '26003').kind, route(281993, '26003').host], ['numer', 'exact', undefined]);
  assert.deepEqual([route(281993, '26002').id, route(281993, '26002').kind, route(281993, '26002').host], ['numer', 'exact', 'Orange']);
  // An odd first digit: a mast of T-Mobile, also for Orange.
  assert.deepEqual([route(114089, '26003').id, route(114089, '26003').host], ['tm', 'T-Mobile']);
  assert.equal(route(114089, '26002').host, undefined);
  // No station with that number: the nearest, but never one whose N! number is another eNB's.
  add('cudza', 'UKE', 'Orange', '80001', 52.005, 21.001, b('1800'));
  assert.equal(route(280573, '26003').id, 'blizsza');
});

test('other routes show where a cell is strongest, and one mast is not given to several eNBs', () => {
  const {db, add} = setup();
  add('a', 'UKE', 'Play', 'WAR1', 52.0, 21.0, b('1800'));
  add('b', 'UKE', 'Play', 'WAR2', 52.03, 21.0, b('1800'));
  const far = drive(52.0, 21.0, 5, 4, lte(500), '26006').map(p => { p[4] = -110; return p; });
  assert.equal(matchTrackStations(db, far).stations[lte(500)].id, 'a');
  const near = drive(52.025, 21.0, 10, 5, lte(500), '26006');
  assert.equal(matchTrackStations(db, far, undefined, [near]).stations[lte(500)].id, 'b');
  // Another network's cell with the same number does not count.
  assert.equal(matchTrackStations(db, far, undefined, [near.map(p => { const q = [...p] as TrackPoint; q[9] = '26001'; return q; })]).stations[lte(500)].id, 'a');
  const two = matchTrackStations(db, [...drive(52.0, 21.0, 5, 0, lte(500), '26006'), ...drive(52.006, 21.0, 5, 0, lte(700), '26006')]);
  assert.deepEqual([two.stations[lte(500)].id, two.stations[lte(700)].id], ['a', 'b']);
});

test('an old route without its network takes it from later routes on the same cells', () => {
  const {db, add} = setup();
  add('numer', 'UKE', 'Orange', '81993', 52.0, 21.01, b('1800'));
  const old = drive(52.0, 21.0, 10, 5, lte(281993), null);
  // Orange and T-Mobile have the same numbers: without a hint neither is claimed.
  assert.equal(matchTrackStations(db, old).operator, null);
  const r = matchTrackStations(db, old, undefined, [drive(52.0, 21.0, 10, 5, lte(281993), '26003')]);
  assert.deepEqual([r.operator, r.networkUnknown, r.stations[lte(281993)].id], ['Orange', true, 'numer']);
});
