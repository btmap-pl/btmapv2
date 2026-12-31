import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeLogText, LogFileError, parseLogFile} from '../shared/logFiles.ts';
import {trackCsv, type TrackPoint} from '../src/lib/track.ts';

const keys = (text: string) => parseLogFile(text).cells.map(c => c.key);
const reason = (text: string) => { try { parseLogFile(text); return null; } catch (e) { return (e as LogFileError).reason; } };

test('NetMonster files are read as its documentation describes them', () => {
  const file = parseLogFile(`2G;230;04;8136;21800;60;25;50.087411;14.421265;Prague, pylon;60
3G;230;04;35796;21800;4011;211;50.087411;14.421265;Prague, pylon;10812
4G;230;04;13;21800;141311;270;50.087411;14.421265;Prague, pylon;6200
5G;230;04;212737;21800;;752;50.087411;14.421265;Prague, pylon;151600
4G;260;01;1;2147483647;24102;2147483647;0;0;-;2147483647
CD;1;2;3;4;5;6;50.0;14.0;Loc;7`);
  assert.equal(file.format, 'NetMonster');
  assert.deepEqual(file.cells.map(c => c.key), ['GSM:8136:25:60', `WCDMA:${4011 * 65536 + 35796}:211:10812`, `LTE:${141311 * 256 + 13}:270:6200`, 'NR:212737:752:151600', `LTE:${24102 * 256 + 1}::`]);
  assert.deepEqual([file.cells[2].plmn, file.cells[2].tac, file.cells[2].band, file.cells[2].lat, file.cells[2].label], ['23004', 21800, '800', 50.087411, 'Prague, pylon']);
  // Unknown values stay unknown, a place at 0, 0 is none.
  assert.deepEqual([file.cells[4].tac, file.cells[4].lat, file.cells[4].lng, file.cells[4].band], [null, null, null, null]);
  assert.deepEqual([file.rows, file.skipped, file.track], [6, 1, null]);
});

test('CLF 3 is read in decimal and in hexadecimal, CLF 4 with its technology and azimuth', () => {
  const dec = parseLogFile(`//cell list exchange format v3.0//\n26001;06170113;12345;00000;52.1;21.1;-1;BT24102 LTE1800;0\n26001;01234;00321;00345;52.1;21.1;-1;UMTS;0\n26001;04002;00432;00000;52.1;21.1;-1;opis;0`);
  assert.equal(dec.format, 'CLF 3');
  assert.deepEqual(dec.cells.map(c => c.key), ['LTE:6170113::', `WCDMA:${345 * 65536 + 1234}::`, 'GSM:4002::']);
  assert.deepEqual([dec.cells[0].plmn, dec.cells[0].tac], ['26001', 12345]);
  assert.deepEqual(keys('26001;0x5E2601;0x3039;0x0000;52.1;21.1;-1;opis;0'), ['LTE:6170113::']);
  const v4 = parseLogFile('26207;04002;00432;0;50.12345;-8.12345;-1;This is sector 3;3;4002_3;240;30.5;65;7;6;1599XY03\n26006;14510115;432;0;52.2;21.0;-1;gNB;5;L;400;-1;-1;-1;-1;X');
  assert.equal(v4.format, 'CLF 4');
  assert.deepEqual(v4.cells.map(c => [c.key, c.azimuth]), [['WCDMA:4002::', 240], ['NR:14510115::', 40]]);
});

test('CSV files of Netmonitor, CellMapper and BTMap', () => {
  const nm = parseLogFile('L;260;1;12345;6170113;45;1800;52.1;21.1;100;opis;120\nW;260;1;11;22610130;211;10663;52.1;21.1;100;opis;');
  assert.deepEqual([nm.format, nm.cells[0].key, nm.cells[0].azimuth, nm.cells[1].key], ['Netmonitor', 'LTE:6170113:45:1800', 120, 'WCDMA:22610130:211:10663']);
  const cm = 'latitude,longitude,altitude,MCC,MNC,LAC,CID,signal,type,subtype,ARFCN,PSC\n';
  const row = '52.123456,21.123456,100,260,01,12345,6170113,-85,LTE,LTE,1800,45';
  for (const text of [cm + row, row]) assert.deepEqual([parseLogFile(text).format, parseLogFile(text).cells[0].key, parseLogFile(text).cells[0].dbm], ['CellMapper', 'LTE:6170113:45:1800', -85]);
  // The app's log: "cid" is the cell within its station, "ci" the whole number.
  const app = parseLogFile(`first_seen,last_seen,sim,plmn,rat,band,node,cid,ci,tac,pci,channel,bandwidth_khz,best_dbm,samples,best_lat,best_lng
2026-12-30 10:00:00,2026-12-30 10:05:00,1,26001,LTE,B3,24102,1,6170113,12345,45,1800,20000,-88,12,52.100000,21.100000
2026-12-30 10:00:00,2026-12-30 10:05:00,1,26001,5G,n78,,,,,99,639072,,-90,2,52.100000,21.100000`);
  assert.deepEqual([app.format, app.cells.map(c => c.key), app.track], ['BTMap', ['LTE:6170113:45:1800', 'NR::99:639072'], null]);
  // Other column names, quotes and a decimal comma.
  assert.deepEqual(keys('tech;mcc;mnc;enb;lcid;pci;earfcn;lat;lon;name\nLTE;260;1;24102;1;45;1800;"52,1";"21,1";"a;b"'), ['LTE:6170113:45:1800']);
});

test('a route exported from BTMap opens as a route again', () => {
  const track = Array.from({length: 5}, (_, i): TrackPoint => [1_790_000_000_000 + i * 5000, 52 + i * 0.001, 21, 'LTE', -90 + i, '1800', 'LTE:6170113:45:1800', -10, 12, '26001']);
  const file = parseLogFile(trackCsv(track, {}, 'Plus'));
  assert.equal(file.format, 'BTMap');
  assert.deepEqual(file.track, track);
  assert.deepEqual([file.cells.length, file.cells[0].n, file.cells[0].dbm, file.cells[0].lat, file.cells[0].plmn], [1, 5, -86, 52.004, '26001']);
});

test('files that cannot be used say why', () => {
  assert.equal(reason(''), 'empty');
  assert.equal(reason('hello\nworld'), 'unknown');
  assert.equal(reason('5E26013039' + '26001\tBT24102 opis'), 'clf2');
  assert.equal(reason('4G;260;01;2147483647;1;2147483647;2147483647;52;21;-;2147483647'), 'empty');
  assert.equal(decodeLogText(new Uint8Array([0xb9])), 'ą');
  assert.equal(decodeLogText(new TextEncoder().encode('łódź')), 'łódź');
});
