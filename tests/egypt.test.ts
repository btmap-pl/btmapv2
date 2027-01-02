import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/database.ts';
import { addCoverage, coverageStats, ensureCoverageSchema } from '../server/coverage.ts';
import { getTelecomStats } from '../server/stats.ts';
import { COUNTRIES, countryAt, countryByMcc, operatorByMnc } from '../shared/countries.ts';
import { operatorColor, operatorName } from '../shared/operators.ts';
import { bandPlanFor, findBandAllocation, getAvailableBandsForOperator, validateCell, validateStationSubmission } from '../shared/cellValidation.ts';
import { parseCellSearch } from '../shared/cellSearch.ts';
import { bandOfChannel, channelMhz, namedBand } from '../shared/radioBands.ts';

test('Egypt ends at its borders', () => {
  const inside: Array<[string, number, number]> = [['Cairo', 30.04, 31.24], ['Alexandria', 31.2, 29.92], ['Sharm el-Sheikh', 27.91, 34.33], ['Dahab', 28.5, 34.52], ['Taba', 29.49, 34.89], ['Aswan', 24.09, 32.9], ['Abu Simbel', 22.34, 31.62], ['Siwa', 29.2, 25.52], ['Sallum', 31.55, 25.16], ['Hurghada', 27.25, 33.81]];
  for (const [name, lat, lng] of inside) assert.equal(countryAt(lat, lng)?.code, 'EG', name);
  const outside: Array<[string, number, number]> = [['Eilat', 29.56, 34.95], ['Aqaba', 29.53, 35], ['Gaza', 31.5, 34.45], ['Nitzana', 30.88, 34.42], ['Jaghbub', 29.74, 24.52], ['Haql', 29.28, 34.94], ['Duba', 27.35, 35.69], ['Wadi Halfa', 21.8, 31.35]];
  for (const [name, lat, lng] of outside) assert.equal(countryAt(lat, lng), null, name);
});

test('its four networks are told apart by their codes', () => {
  const egypt = countryByMcc(602)!;
  assert.deepEqual([1, 2, 3, 4, 9].map(mnc => operatorByMnc(egypt, mnc)), ['Orange EG', 'Vodafone EG', 'Etisalat EG', 'WE', 'Inne']);
  assert.equal(operatorName('Orange EG'), 'Orange EG', 'not the Polish Orange');
  assert.equal(new Set(COUNTRIES.EG.operators.map(o => operatorColor(o.name))).size, 5);
  const found = parseCellSearch('602 04 123456')!;
  assert.deepEqual([found.mnc, found.operator, found.nodeId], ['04', 'WE', 123456]);
  assert.equal(parseCellSearch('60202-54321')?.operator, 'Vodafone EG');
  assert.equal(parseCellSearch('26006 24102')?.operator, 'Play');
});

test('bands heard in Egypt can be added', () => {
  const cell = (tech: string, band: string, earfcn: number) => Object.values(validateCell({ tech, band, pci: 7, earfcn, nodeId: 5001, cellId: 1 } as never, 'WE', COUNTRIES.EG).errors);
  for (const [tech, channel] of [['LTE', 9300], ['LTE', 3500], ['LTE', 1300], ['LTE', 300], ['LTE', 40340], ['5G', 504990], ['UMTS', 10600]] as const) {
    assert.deepEqual(cell(tech, bandOfChannel(tech, channel)!.label, channel), [], `${tech} ${channel}`);
  }
  assert.match(cell('LTE', '800 (b20)', 6300).join(), /nie ma go w planie/);
  assert.deepEqual(getAvailableBandsForOperator('Etisalat EG', 'LTE', COUNTRIES.EG).map(b => b.label), ['700 (b28)', '900 (b8)', '1800 (b3)', '2100 (b1)', '2600 TDD (b41)']);
  assert.equal(channelMhz('LTE', 40620), 2593);
});

test('a phone may call 5G on 2600 either n38 or n41, in every country that has it', () => {
  for (const code of ['PL', 'RO', 'EG'] as const) for (const band of ['2600 (n38)', '2600 (n41)']) assert.ok(findBandAllocation('5G', band, bandPlanFor('', COUNTRIES[code])), `${code} ${band}`);
});

test('a station in Cairo is accepted, and only with a network of Egypt', () => {
  const station = { stationId: 'BT_EG_123', address: 'القاهرة، شارع التحرير', lat: 30.04, lng: 31.24, cells: [] };
  assert.deepEqual(validateStationSubmission({ ...station, operator: 'Vodafone EG' } as never).stationErrors, {});
  assert.match(String(validateStationSubmission({ ...station, operator: 'Vodafone UA' } as never).stationErrors.operator), /nie działa w kraju: Egipt/);
});

test('Egypt has coverage and statistics of its own', () => {
  const db = openDatabase(':memory:');
  ensureCoverageSchema(db);
  const sample = { lat: 30.04, lng: 31.24, mcc: 602, mnc: 3, tech: 'LTE', band: '1800', rsrp: -90 };
  assert.equal(addCoverage(db, { samples: [sample, { ...sample, lat: 52.23, lng: 21.01 }] }), 1, 'an Egyptian network is not heard in Warsaw');
  const egypt = coverageStats(db, 'EG');
  assert.deepEqual(egypt.operators.map(o => o.operator), ['Etisalat EG']);
  assert.equal(egypt.measured.cells, 1);
  assert.equal(coverageStats(db, 'PL').measured.cells, 0);
  db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status,country) VALUES('e','BT_EG_1','Cairo','',30.04,31.24,?,'BTMAP','APPROVED','EG')").run(JSON.stringify([{ name: 'WE', stationIds: ['BT_EG_1'], bands: [{ tech: 'LTE', band: '2600 TDD (b41)' }] }]));
  const stats = getTelecomStats(db, undefined, 'EG');
  assert.deepEqual([stats.country, stats.summary.totalTowers], ['EG', 1]);
  assert.equal(getTelecomStats(db, 'BTMAP', 'constructor').country, 'PL', 'anything else means Poland');
});

test('a band is described by the code in its label', () => {
  assert.deepEqual(['2600 TDD (b41)', '2600 TDD (n41)', '2600 (b7)', '1500 (b32)', '3500 (n78 C-Band)', 'B3', '2600', ''].map(b => { const n = namedBand(b); return n && `${n.code} ${n.duplex}`; }),
    ['b41 TDD', 'n41 TDD', 'b7 FDD', 'b32 SDL', 'n78 TDD', 'b3 FDD', null, null]);
});
