import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/database.ts';
import {matchTrackStations} from '../server/trackStations.ts';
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
