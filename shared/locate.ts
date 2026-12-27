/**
 * Estimates where a station stands from the places its cells were heard at and how strongly.
 *
 * For every place on a grid the measurements are explained with a simple model: the signal of a cell
 * falls with the logarithm of the distance and is stronger to one side, where its antenna points. How
 * well that works gives each place a probability. The answer is a place with a radius, never a bare
 * point: a single straight road says little about which side of it the mast is on, and the radius
 * then shows that. With timing advance (the phone's distance from the mast) it narrows to a small
 * circle, or to one on each side of the road.
 *
 * On 37 stations with a known place, from routes driven past them: without timing advance half of the
 * estimates were within 600-700 m and 9 of 10 stations inside the circle; with it (simulated, 78 m
 * steps, one reading in ten wrong) within 100 m and 97% inside.
 */
export interface Heard { lat: number; lng: number; dbm: number; /** Cell of the station: sector and band. */ cell: string; /** Distance by timing advance, when the phone gave one. */ taM?: number | null }
export interface Place {
  lat: number; lng: number;
  /** The station, if it is at this place, is this near about 8 times in 10. */
  radiusM: number;
}
export interface Estimate extends Place {
  /** The mirror place: from one straight road both sides of it look the same. */
  other?: Place;
  /** Measurements the estimate rests on, after thinning, and how many of them came with a distance. */
  used: number; withDistance: number; cells: number;
}

/** Measurements closer together than this (per cell) say the same thing: a parked phone is one place. */
const THIN_M = 40;
/** More places than this only take longer. */
const MAX_PLACES = 400;
/** How far real signals stray from the model, in dB: buildings, trees, the way the phone is held. */
const SIGMA = 8;
/** Neighbouring measurements share their obstacles, so together they prove less than their number suggests. */
const INDEPENDENT = 0.35;
/** Usual RSRP 500 m from a mast, measured in a car on 105 cells with a known place, and its spread between cells. */
const LEVEL = -95, LEVEL_SD = 7;
/** Path loss exponent and what the model allows it to stray by. */
const SLOPE = 3, SLOPE_SD = 0.5;
/** Antenna's front to side difference, dB. */
const PATTERN_SD = 6;
/** Timing advance comes in 78 m steps, and the signal rarely takes the straight way; [TA_WORST] caps a stale reading. */
const TA_SD = 120, TA_WORST = 9;
const MIN_PLACES = 8, MIN_SPREAD_M = 150;
/** A circle wider than this helps nobody. */
const TOO_WIDE_M = 4000;
const SHARE = 0.8;

const rad = Math.PI / 180, M = 111_195;

interface Cell { x: Float64Array; y: Float64Array; v: Float64Array; ta: Float64Array; n: number }

/** Sum of squared errors, in units of SIGMA², of the best model of one cell with the station at (sx, sy). */
function misfit(c: Cell, sx: number, sy: number): number {
  // Unknowns: level (free), slope around SLOPE, and the antenna's direction as two components.
  // Normal equations of 4 unknowns, with the priors on the diagonal.
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], b = [0, 0, 0, 0];
  let yy = 0;
  for (let i = 0; i < c.n; i++) {
    const dx = c.x[i] - sx, dy = c.y[i] - sy, d = Math.max(40, Math.hypot(dx, dy));
    const u = -10 * Math.log10(d / 500), ex = dx / d, ey = dy / d, v = c.v[i] - SLOPE * u - LEVEL;
    A[0] += 1; A[1] += u; A[2] += ex; A[3] += ey;
    A[4] += u * u; A[5] += u * ex; A[6] += u * ey;
    A[7] += ex * ex; A[8] += ex * ey; A[9] += ey * ey;
    b[0] += v; b[1] += v * u; b[2] += v * ex; b[3] += v * ey; yy += v * v;
  }
  const w = INDEPENDENT / (SIGMA * SIGMA);
  const m = [
    [A[0] * w + 1 / LEVEL_SD ** 2, A[1] * w, A[2] * w, A[3] * w, b[0] * w],
    [A[1] * w, A[4] * w + 1 / SLOPE_SD ** 2, A[5] * w, A[6] * w, b[1] * w],
    [A[2] * w, A[5] * w, A[7] * w + 1 / PATTERN_SD ** 2, A[8] * w, b[2] * w],
    [A[3] * w, A[6] * w, A[8] * w, A[9] * w + 1 / PATTERN_SD ** 2, b[3] * w],
  ];
  // Gaussian elimination; what is left of yy is the misfit, and the pivots tell how loosely it fits.
  let rest = yy * w, logDet = 0;
  for (let k = 0; k < 4; k++) {
    const p = m[k][k];
    logDet += Math.log(p);
    rest -= (m[k][4] * m[k][4]) / p;
    for (let r = k + 1; r < 4; r++) { const f = m[r][k] / p; for (let q = k; q < 5; q++) m[r][q] -= f * m[k][q]; }
  }
  // Timing advance: a ring around each place. A reading far off (a stale one, a reflection) is only
  // counted as wrong, not as more wrong the further it is.
  let ring = 0;
  for (let i = 0; i < c.n; i++) if (c.ta[i] >= 0) ring += Math.min(TA_WORST, ((Math.hypot(c.x[i] - sx, c.y[i] - sy) - c.ta[i]) / TA_SD) ** 2);
  return rest + logDet + ring * INDEPENDENT;
}

/** Null when there is too little to go by: few places, or all of them close together. */
export function estimateStation(heard: Heard[]): Estimate | null {
  if (!heard.length) return null;
  const lat0 = heard.reduce((a, h) => a + h.lat, 0) / heard.length, lng0 = heard.reduce((a, h) => a + h.lng, 0) / heard.length;
  const kx = M * Math.cos(lat0 * rad);
  const squares = new Map<string, { cell: string; x: number; y: number; v: number; n: number; ta: number; tas: number }>();
  for (const h of heard) {
    const x = (h.lng - lng0) * kx, y = (h.lat - lat0) * M, key = `${h.cell}|${Math.round(x / THIN_M)}|${Math.round(y / THIN_M)}`;
    let s = squares.get(key);
    if (s) { s.x += x; s.y += y; s.v += h.dbm; s.n++; } else squares.set(key, (s = { cell: h.cell, x, y, v: h.dbm, n: 1, ta: 0, tas: 0 }));
    if (h.taM != null) { s.ta += h.taM; s.tas++; }
  }
  const all = [...squares.values()].map(s => ({ cell: s.cell, x: s.x / s.n, y: s.y / s.n, v: s.v / s.n, ta: s.tas ? s.ta / s.tas : -1 }));
  const every = Math.max(1, all.length / MAX_PLACES);
  const spots = every > 1 ? Array.from({ length: MAX_PLACES }, (_, k) => all[Math.floor(k * every)]) : all;
  const xs = spots.map(s => s.x), ys = spots.map(s => s.y);
  let west = Math.min(...xs), east = Math.max(...xs), south = Math.min(...ys), north = Math.max(...ys);
  if (new Set(spots.map(s => `${Math.round(s.x / THIN_M)}|${Math.round(s.y / THIN_M)}`)).size < MIN_PLACES || Math.hypot(east - west, north - south) < MIN_SPREAD_M) return null;
  const cells: Cell[] = [...new Set(spots.map(s => s.cell))].map(id => {
    const own = spots.filter(s => s.cell === id);
    return { x: Float64Array.from(own, s => s.x), y: Float64Array.from(own, s => s.y), v: Float64Array.from(own, s => s.v), ta: Float64Array.from(own, s => s.ta), n: own.length };
  });
  const margin = Math.max(Math.min(8000, Math.max(3000, Math.hypot(east - west, north - south) * 0.6)), ...spots.map(s => Math.min(20_000, s.ta + 500)));
  west -= margin; east += margin; south -= margin; north += margin;

  let found: Spot[] = [];
  // Coarse first, then closer around what is likely.
  for (let pass = 0; pass < 4; pass++) {
    const N = 44, dx = (east - west) / N, dy = (north - south) / N, step = Math.hypot(dx, dy) / 2;
    const at: Array<{ x: number; y: number; p: number }> = [];
    let low = Infinity;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = west + (i + 0.5) * dx, y = south + (j + 0.5) * dy;
      let s = 0;
      for (const c of cells) s += misfit(c, x, y);
      at.push({ x, y, p: s });
      if (s < low) low = s;
    }
    for (const a of at) a.p = Math.exp(-(a.p - low) / 2);
    const one = summarise(at, step);
    const two = split(at, step);
    found = two ?? [one];
    const reach = one.radius * 1.6 + 2 * step;
    if (reach * 2 > (east - west) * 0.8 && reach * 2 > (north - south) * 0.8) break;
    west = Math.max(west, one.x - reach); east = Math.min(east, one.x + reach); south = Math.max(south, one.y - reach); north = Math.min(north, one.y + reach);
  }
  if (found[0].radius > TOO_WIDE_M) return null;
  const place = (s: Spot): Place => ({ lat: lat0 + s.y / M, lng: lng0 + s.x / kx, radiusM: Math.round(Math.max(100, s.radius) / 10) * 10 });
  return {
    ...place(found[0]), ...(found[1] ? { other: place(found[1]) } : {}),
    used: spots.length, withDistance: spots.filter(s => s.ta >= 0).length, cells: cells.length,
  };
}

interface Spot { x: number; y: number; radius: number; mass: number }

/** Mean of the likely places and the distance from it that holds [SHARE] of the probability. */
function summarise(at: Array<{ x: number; y: number; p: number }>, step: number): Spot {
  let mass = 0, x = 0, y = 0;
  for (const a of at) { mass += a.p; x += a.p * a.x; y += a.p * a.y; }
  x /= mass; y /= mass;
  let acc = 0, radius = step;
  for (const a of at.map(a => ({ p: a.p, d: Math.hypot(a.x - x, a.y - y) })).sort((a, b) => a.d - b.d)) { acc += a.p; if (acc >= SHARE * mass) { radius = Math.max(step, a.d); break; } }
  return { x, y, radius, mass };
}

/** The two places the probability gathers at, more likely first; null when it is one patch. */
function split(at: Array<{ x: number; y: number; p: number }>, step: number): Spot[] | null {
  const likely = at.filter(a => a.p > 0.01);
  let a = likely.reduce((m, c) => (c.p > m.p ? c : m)) as { x: number; y: number };
  let b = likely.reduce((m, c) => (c.p * Math.hypot(c.x - a.x, c.y - a.y) > m.p * Math.hypot(m.x - a.x, m.y - a.y) ? c : m)) as { x: number; y: number };
  let parts: Spot[] = [];
  for (let k = 0; k < 8; k++) {
    const near = likely.filter(c => Math.hypot(c.x - a.x, c.y - a.y) <= Math.hypot(c.x - b.x, c.y - b.y));
    const far = likely.filter(c => !near.includes(c));
    if (!near.length || !far.length) return null;
    parts = [summarise(near, step), summarise(far, step)];
    [a, b] = parts;
  }
  const [p, q] = parts.sort((m, n) => n.mass - m.mass);
  // Two places only when there is clear ground between them.
  return q.mass >= 0.2 * (p.mass + q.mass) && Math.hypot(p.x - q.x, p.y - q.y) > 1.3 * (p.radius + q.radius) ? [p, q] : null;
}
