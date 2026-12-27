import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateStation, type Heard } from '../shared/locate.ts';

const M = 111_195, LAT = 52, LNG = 21, KX = M * Math.cos((LAT * Math.PI) / 180);
const at = (x: number, y: number) => ({ lat: LAT + y / M, lng: LNG + x / KX });
const away = (p: { lat: number; lng: number }, x: number, y: number) => Math.hypot((p.lng - LNG) * KX - x, (p.lat - LAT) * M - y);
/** A mast at (0, 0) heard along a line, 3 dB of repeatable noise. */
function drive(from: [number, number], to: [number, number], step: number, distance = false): Heard[] {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]), list: Heard[] = [];
  for (let s = 0; s <= length; s += step) {
    const x = from[0] + ((to[0] - from[0]) * s) / length, y = from[1] + ((to[1] - from[1]) * s) / length, d = Math.hypot(x, y);
    list.push({ ...at(x, y), dbm: Math.round(-95 - 30 * Math.log10(Math.max(40, d) / 500) + 3 * Math.sin(s)), cell: '1', taM: distance ? Math.round(d / 78.12) * 78.12 : null });
  }
  return list;
}

test('a station heard from two roads is found near its place, inside the circle', () => {
  const e = estimateStation([...drive([-1500, 400], [1500, 400], 60), ...drive([600, -1500], [600, 1500], 60)])!;
  assert.ok(away(e, 0, 0) < 400, `${Math.round(away(e, 0, 0))} m`);
  assert.ok(away(e, 0, 0) <= e.radiusM);
  assert.equal(e.withDistance, 0);
});

test('timing advance narrows it down', () => {
  const roads = (d: boolean) => [...drive([-1500, 400], [1500, 400], 60, d), ...drive([600, -1500], [600, 1500], 60, d)];
  const without = estimateStation(roads(false))!, exact = estimateStation(roads(true))!;
  assert.ok(away(exact, 0, 0) < 120, `${Math.round(away(exact, 0, 0))} m`);
  assert.ok(exact.radiusM < without.radiusM);
});

test('one straight road leaves two places, one on each side', () => {
  const e = estimateStation(drive([-1500, 700], [1500, 700], 60, true))!;
  assert.ok(e.other);
  const near = [e, e.other!].map(p => away(p, 0, 0)).sort((a, b) => a - b), mirror = [e, e.other!].map(p => away(p, 0, 1400)).sort((a, b) => a - b);
  assert.ok(near[0] < 200 && mirror[0] < 200, `${near.map(Math.round)} / ${mirror.map(Math.round)}`);
});

test('no estimate from a parked phone, a few places or a faint far signal', () => {
  assert.equal(estimateStation([]), null);
  assert.equal(estimateStation(Array.from({ length: 200 }, () => ({ ...at(500, 0), dbm: -90, cell: '1' }))), null);
  assert.equal(estimateStation(drive([400, 0], [800, 0], 100)), null);
});

/** Three sectors at 30, 150 and 270 degrees: every place is served by the one that points to it best, on two bands. */
function sectored(from: [number, number], to: [number, number], step: number, distance = true): Heard[] {
  return drive(from, to, step, distance).map((h, i) => {
    const bearing = ((Math.atan2((h.lng - LNG) * KX, (h.lat - LAT) * M) * 180) / Math.PI + 360) % 360;
    const off = [30, 150, 270].map(a => { const d = Math.abs(a - bearing) % 360; return Math.min(d, 360 - d); });
    const sector = off.indexOf(Math.min(...off));
    return { ...h, dbm: Math.round(h.dbm - 12 * (off[sector] / 70) ** 2), cell: String(sector + 1 + (i % 4 ? 0 : 10)), pci: 100 + sector };
  });
}

test('sectors come out of the directions their cells served in', () => {
  const e = estimateStation([...sectored([-1500, 400], [1500, 400], 50), ...sectored([600, -1500], [600, 1500], 50), ...sectored([-1200, -700], [1200, -700], 50)])!;
  assert.ok(away(e, 0, 0) < 150, `${Math.round(away(e, 0, 0))} m`);
  assert.equal(e.sectors.length, 3, JSON.stringify(e.sectors));
  e.sectors.forEach((s, i) => {
    assert.ok(Math.abs(s.azimuth - [30, 150, 270][i]) <= 25, JSON.stringify(e.sectors));
    // Both bands of a sector share its PCI and so its direction.
    assert.deepEqual([...s.cells].sort(), [`${i + 1}`, `${i + 11}`].sort());
  });
});

test('no sector directions without distances or with two possible places', () => {
  assert.deepEqual(estimateStation([...sectored([-1500, 400], [1500, 400], 50, false), ...sectored([600, -1500], [600, 1500], 50, false)])!.sectors, []);
  const road = estimateStation(drive([-1500, 700], [1500, 700], 60, true))!;
  assert.ok(road.other);
  assert.deepEqual(road.sectors, []);
});

test('a few distances from different places are enough', () => {
  const d = (x: number, y: number): Heard => ({ ...at(x, y), dbm: -95, cell: '1', taM: Math.floor(Math.hypot(x, y) / 78.12) * 78.12 });
  const four = [d(-900, 300), d(700, 500), d(300, -1000), d(-200, 1200)];
  const e = estimateStation(four)!;
  assert.ok(away(e, 0, 0) < 200 && away(e, 0, 0) <= e.radiusM, `${Math.round(away(e, 0, 0))} m, ${e.radiusM}`);
  // One of them a kilometre off: still inside the circle.
  const wrong = estimateStation([...four, { ...d(1000, -300), taM: 2100 }, d(-700, -600)])!;
  assert.ok(away(wrong, 0, 0) <= wrong.radiusM, `${Math.round(away(wrong, 0, 0))} m, ${wrong.radiusM}`);
  assert.equal(estimateStation(four.slice(0, 2)), null);
});

test('places where another station served keep the estimate away from them', () => {
  const road = drive([-1500, 700], [1500, 700], 60);
  const free = estimateStation(road)!;
  // The network used other stations all over the far side of the road.
  const other = Array.from({ length: 60 }, (_, i) => ({ ...at(-1500 + (i % 12) * 270, 1100 + Math.floor(i / 12) * 300), dbm: -85 }));
  const told = estimateStation(road, other)!;
  assert.equal(told.other, undefined);
  assert.ok(away(told, 0, 0) < away(told, 0, 1400), JSON.stringify([free, told]));
});
