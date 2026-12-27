/**
 * Estimates where a station stands and where its sectors point, from the places its cells were heard at.
 *
 * Place: for every spot on a grid the measurements are explained with a simple model, and how well that
 * works gives the spot a probability. The model knows that
 *  - timing advance is the distance from the mast (in steps of 78 m): a ring around each measurement;
 *  - the signal of a cell falls with the logarithm of the distance and is stronger to one side;
 *  - where the phone used another station of the same network, this one was probably weaker.
 * The answer is a circle, never a bare point; one straight road may leave two, one on each side.
 *
 * Sectors: once the place is known well, the directions in which each cell served the phone tell where
 * its antenna points. Masts nearly always have sectors about 120 degrees apart.
 *
 * Checked on 80-90 stations with a known place and known azimuths, from routes driven past them. Signal
 * alone: half of the places within 330 m. With distances (simulated: 78 m steps, 80 m of noise, one in ten
 * off by up to a kilometre): four of them give 120 m, six 100 m, a whole drive 60 m; 9 of 10 stations are
 * inside the circle. Sectors: half within 20 degrees, 8 of 10 within 45.
 */
export interface Heard {
  lat: number; lng: number; dbm: number;
  /** Number of the cell in the station. */
  cell: string;
  /** Cells of one station with the same PCI are the bands of one sector. */
  pci?: number | null;
  /** Distance by timing advance, metres, when the phone gave one. */
  taM?: number | null;
}
/** A place where the phone used another station of the same network, and how strongly it heard it. */
export interface Elsewhere { lat: number; lng: number; dbm: number }
export interface Place {
  lat: number; lng: number;
  /** The station, if it is at this place, is this near about 8 times in 10. */
  radiusM: number;
}
export interface Sector { cells: string[]; azimuth: number; /** The real direction is this near, in degrees, about 7 times in 10. */ within: number }
export interface Estimate extends Place {
  /** The mirror place: from one straight road both sides of it look the same. */
  other?: Place;
  /** Measurements the estimate rests on, after thinning, and how many of them came with a distance. */
  used: number; withDistance: number;
  /** Directions of the sectors; empty while the place is not known well enough to tell. */
  sectors: Sector[];
}
/** Measurements closer together than this (per cell) say the same thing: a parked phone is one place. */
const THIN_M = 40;
/** More places than this only take longer. */
const MAX_PLACES = 400, MAX_ELSEWHERE = 200;
/** How far real signals stray from the model, in dB: buildings, trees, the way the phone is held. */
const SIGMA = 8;
/** Neighbouring measurements share their obstacles, so together they prove less than their number suggests. */
const INDEPENDENT = 0.2;
/** Usual RSRP 500 m from a mast, measured in a car on 105 cells with a known place, and its spread between cells. */
const LEVEL = -95, LEVEL_SD = 7;
/** Path loss exponent and what the model allows it to stray by. */
const SLOPE = 3, SLOPE_SD = 0.5;
/** Antenna's front to side difference, dB. */
const PATTERN_SD = 6;
/** Error of one distance; [TA_WORST] caps a stale reading, [BIAS_SD] is the constant a phone and a network may add. */
const TA_SD = 90, TA_WORST = 9, BIAS_SD = 80;
/** A few distances far apart each count in full, many along one road share their errors. */
const taWeight = (n: number) => Math.min(0.8, Math.max(0.3, 10 / n));
/** Where another station served: a phone stays with its cell until the other one is this much stronger, dB. */
const STAYS = 4, ELSE_SD = 9, ELSE_WEIGHT = 0.3, NEAR_M = 4000;
/** Shape of a sector antenna: width of the beam in degrees and how weak its back is, dB. */
const BEAM = 70, BACK = 15, SOFT = 4, SERVE_WEIGHT = 0.15;
/** Sectors stand about 120 degrees apart, give or take this. */
const GAP_SD = 20;
const MIN_PLACES = 8, MIN_WITH_DISTANCE = 3, MIN_SPREAD_M = 150;
/** A circle wider than this helps nobody. */
const TOO_WIDE_M = 4000;
/** Directions are only told from a place known this well: from a wrong one they come out wrong as well. */
const SECTORS_WITHIN_M = 300, SECTORS_TURN = 40;
const SHARE = 0.8;
const rad = Math.PI / 180, M = 111_195, N = 44;

interface Spot { cell: string; pci: number | null; x: number; y: number; v: number; ta: number }
interface At { x: number; y: number; p: number }
interface Patch { x: number; y: number; radius: number; mass: number }

/** Probability that a normal variable is above [z]. */
function above(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = 0.3989423 * Math.exp((-z * z) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? tail : 1 - tail;
}

/** How badly the best model of one cell explains its measurements with the mast at (sx, sy); that model goes to [fit]. */
function misfit(cell: Spot[], sx: number, sy: number, fit: Float64Array): number {
  // Unknowns: level, slope, and the antenna's direction as two components, each with its usual spread.
  let a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0, a8 = 0, a9 = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, yy = 0;
  for (const s of cell) {
    const dx = s.x - sx, dy = s.y - sy, d = Math.max(40, Math.sqrt(dx * dx + dy * dy));
    const u = -10 * Math.log10(d / 500), ex = dx / d, ey = dy / d, v = s.v - SLOPE * u - LEVEL;
    a0 += 1; a1 += u; a2 += ex; a3 += ey; a4 += u * u; a5 += u * ex; a6 += u * ey; a7 += ex * ex; a8 += ex * ey; a9 += ey * ey;
    b0 += v; b1 += v * u; b2 += v * ex; b3 += v * ey; yy += v * v;
  }
  const w = INDEPENDENT / (SIGMA * SIGMA);
  const m = [
    [a0 * w + 1 / LEVEL_SD ** 2, a1 * w, a2 * w, a3 * w, b0 * w],
    [a1 * w, a4 * w + 1 / SLOPE_SD ** 2, a5 * w, a6 * w, b1 * w],
    [a2 * w, a5 * w, a7 * w + 1 / PATTERN_SD ** 2, a8 * w, b2 * w],
    [a3 * w, a6 * w, a8 * w, a9 * w + 1 / PATTERN_SD ** 2, b3 * w],
  ];
  // Gaussian elimination; what is left of yy is the misfit, and the pivots tell how loosely it fits.
  let rest = yy * w, logDet = 0;
  for (let k = 0; k < 4; k++) {
    const p = m[k][k];
    logDet += Math.log(p);
    rest -= (m[k][4] * m[k][4]) / p;
    for (let r = k + 1; r < 4; r++) { const f = m[r][k] / p; for (let q = k; q < 5; q++) m[r][q] -= f * m[k][q]; }
  }
  for (let k = 3; k >= 0; k--) { let s = m[k][4]; for (let q = k + 1; q < 4; q++) s -= m[k][q] * fit[q]; fit[k] = s / m[k][k]; }
  return rest + logDet;
}

/** Null when there is too little to go by: few places, all of them close together, or a circle too wide to help. */
export function estimateStation(heard: Heard[], elsewhere: Elsewhere[] = []): Estimate | null {
  if (!heard.length) return null;
  const lat0 = heard.reduce((a, h) => a + h.lat, 0) / heard.length, lng0 = heard.reduce((a, h) => a + h.lng, 0) / heard.length;
  const kx = M * Math.cos(lat0 * rad);
  const squares = new Map<string, { cell: string; pci: number | null; x: number; y: number; v: number; n: number; ta: number[] }>();
  for (const h of heard) {
    const x = (h.lng - lng0) * kx, y = (h.lat - lat0) * M, key = `${h.cell}|${Math.round(x / THIN_M)}|${Math.round(y / THIN_M)}`;
    let s = squares.get(key);
    if (s) { s.x += x; s.y += y; s.v += h.dbm; s.n++; } else squares.set(key, (s = { cell: h.cell, pci: h.pci ?? null, x, y, v: h.dbm, n: 1, ta: [] }));
    if (h.taM != null) s.ta.push(h.taM);
  }
  const all: Spot[] = [...squares.values()].map(s => ({ cell: s.cell, pci: s.pci, x: s.x / s.n, y: s.y / s.n, v: s.v / s.n, ta: s.ta.length ? s.ta.sort((a, b) => a - b)[s.ta.length >> 1] : -1 }));
  const every = Math.max(1, all.length / MAX_PLACES);
  const spots = every > 1 ? Array.from({ length: MAX_PLACES }, (_, k) => all[Math.floor(k * every)]) : all;
  const xs = spots.map(s => s.x), ys = spots.map(s => s.y);
  let west = Math.min(...xs), east = Math.max(...xs), south = Math.min(...ys), north = Math.max(...ys);
  const places = (l: Array<{ x: number; y: number }>) => new Set(l.map(s => `${Math.round(s.x / 40)}|${Math.round(s.y / 40)}`)).size;
  const ranged = spots.filter(s => s.ta >= 0);
  if ((places(spots) < MIN_PLACES && places(ranged) < MIN_WITH_DISTANCE) || Math.hypot(east - west, north - south) < MIN_SPREAD_M) return null;
  const cells = [...new Set(spots.map(s => s.cell))].map(id => spots.filter(s => s.cell === id));
  const others = thin(elsewhere.map(e => ({ x: (e.lng - lng0) * kx, y: (e.lat - lat0) * M, v: e.dbm })), spots);
  const margin = Math.max(Math.min(8000, Math.max(3000, Math.hypot(east - west, north - south) * 0.6)), ...spots.map(s => Math.min(20_000, s.ta + 500)));
  west -= margin; east += margin; south -= margin; north += margin;

  const fits = cells.map(() => new Float64Array(4));
  const cost = (x: number, y: number): number => {
    let s = 0;
    cells.forEach((c, i) => { s += misfit(c, x, y, fits[i]); });
    if (ranged.length) s += ring(ranged, x, y);
    for (const o of others) {
      const dx = o.x - x, dy = o.y - y, d = Math.max(40, Math.sqrt(dx * dx + dy * dy)), u = -10 * Math.log10(d / 500);
      let strongest = -Infinity;
      for (const f of fits) strongest = Math.max(strongest, LEVEL + f[0] + (SLOPE + f[1]) * u + (f[2] * dx + f[3] * dy) / d);
      const z = (strongest - o.v - STAYS) / ELSE_SD;
      if (z > -2.5) s -= 2 * ELSE_WEIGHT * Math.log(Math.max(1e-4, above(z)));
    }
    return s;
  };
  let found: Patch[] = [], at: At[] = [];
  // Coarse first, then closer around what is likely.
  for (let pass = 0; pass < 4; pass++) {
    const dx = (east - west) / N, dy = (north - south) / N, step = Math.hypot(dx, dy) / 2;
    at = [];
    let low = Infinity;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = west + (i + 0.5) * dx, y = south + (j + 0.5) * dy, p = cost(x, y);
      at.push({ x, y, p });
      if (p < low) low = p;
    }
    for (const a of at) a.p = Math.exp(-(a.p - low) / 2);
    const one = summarise(at, step);
    found = split(at, step) ?? [one];
    const reach = one.radius * 1.6 + 2 * step;
    if (reach * 2 > (east - west) * 0.8 && reach * 2 > (north - south) * 0.8) break;
    west = Math.max(west, one.x - reach); east = Math.min(east, one.x + reach); south = Math.max(south, one.y - reach); north = Math.min(north, one.y + reach);
  }
  if (found[0].radius > TOO_WIDE_M) return null;
  const place = (s: Patch): Place => ({ lat: lat0 + s.y / M, lng: lng0 + s.x / kx, radiusM: Math.round(Math.max(100, s.radius) / 10) * 10 });
  return { ...place(found[0]), ...(found[1] ? { other: place(found[1]) } : {}), used: spots.length, withDistance: ranged.length, sectors: !found[1] && found[0].radius <= SECTORS_WITHIN_M && ranged.length >= MIN_WITH_DISTANCE ? directions(cells, at) : [] };
}

/** One place per 150 m where another station served, within reach of the measurements. */
function thin(points: Array<{ x: number; y: number; v: number }>, spots: Spot[]) {
  const squares = new Map<string, { x: number; y: number; v: number; n: number }>();
  for (const p of points) {
    const key = `${Math.round(p.x / 150)}|${Math.round(p.y / 150)}`, s = squares.get(key);
    if (s) { s.x += p.x; s.y += p.y; s.v += p.v; s.n++; } else squares.set(key, { ...p, n: 1 });
  }
  const near = [...squares.values()].map(s => ({ x: s.x / s.n, y: s.y / s.n, v: s.v / s.n })).filter(p => spots.some(s => Math.hypot(s.x - p.x, s.y - p.y) < NEAR_M));
  const every = near.length / MAX_ELSEWHERE;
  return every > 1 ? Array.from({ length: MAX_ELSEWHERE }, (_, k) => near[Math.floor(k * every)]) : near;
}

/** Timing advance: a ring around each place. Phones and networks add a constant of up to a step or two, so it is looked for as well. */
function ring(spots: Spot[], x: number, y: number): number {
  const weight = taWeight(spots.length);
  let best = Infinity;
  for (let bias = -80; bias <= 240; bias += 80) {
    let s = (bias / BIAS_SD) ** 2;
    for (const p of spots) {
      const dx = p.x - x, dy = p.y - y, off = (Math.sqrt(dx * dx + dy * dy) + bias - p.ta) / TA_SD;
      // A reading far off (a stale one, a reflection) is wrong, not more wrong the further it is.
      s += Math.min(TA_WORST, off * off) * weight;
    }
    if (s < best) best = s;
  }
  return best;
}

const BINS = 72, DEG = 360 / BINS;
const apart = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
/** Antenna's gain by the angle from its front. */
const GAIN = Float64Array.from({ length: BINS }, (_, i) => -Math.min(12 * (apart(i * DEG, 0) / BEAM) ** 2, BACK));
const strength = (i: number) => Math.exp(GAIN[(i + BINS) % BINS] / SOFT);
/** Chance (its logarithm) that a sector serves in a direction, against its neighbours at 120 degrees. */
const SERVE = Float64Array.from({ length: BINS }, (_, i) => Math.log(strength(i) / (strength(i) + strength(i + BINS / 3) + strength(i - BINS / 3))));
/** How usual an angle between two cells of a mast is. */
const GAP = Float64Array.from({ length: BINS }, (_, i) => 0.15 + Math.max(...[0, 120, 240].map(g => Math.exp(-0.5 * (apart(i * DEG, g) / GAP_SD) ** 2))));

/**
 * Azimuths of the sectors heard, averaged over the likely places of the mast. Cells with the same PCI are
 * one sector; so are two that come out in one direction. A direction that stays vague is left out.
 */
function directions(cells: Spot[][], at: At[]): Sector[] {
  const groups = new Map<string, Spot[][]>();
  for (const c of cells) { const k = c[0].pci == null ? `c${c[0].cell}` : `p${c[0].pci}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(c); }
  const list = [...groups.values()];
  const top = at.filter(a => a.p > 0.02).sort((a, b) => b.p - a.p);
  const stride = Math.max(1, top.length / 60), likely = top.length > 60 ? Array.from({ length: 60 }, (_, k) => top[Math.floor(k * stride)]) : top;
  const sum = list.map(() => new Float64Array(BINS));
  let mass = 0;
  for (const a of likely) {
    const own = list.map(group => {
      const log = new Float64Array(BINS);
      for (const cell of group) {
        const n = cell.length, bin = new Int16Array(n), res = new Float64Array(n), wt = new Float64Array(n);
        let sw = 0;
        for (let i = 0; i < n; i++) {
          const dx = cell[i].x - a.x, dy = cell[i].y - a.y, d = Math.max(40, Math.hypot(dx, dy));
          bin[i] = Math.round(((Math.atan2(dx, dy) / rad + 360) % 360) / DEG) % BINS;
          res[i] = cell[i].v + SLOPE * 10 * Math.log10(d / 500);
          wt[i] = d / (d + 200); sw += wt[i];
        }
        const w = INDEPENDENT / (SIGMA * SIGMA);
        for (let k = 0; k < BINS; k++) {
          let s = 0, r1 = 0, r2 = 0;
          for (let i = 0; i < n; i++) { const j = (bin[i] - k + BINS) % BINS, r = res[i] - GAIN[j]; s += SERVE[j] * wt[i]; r1 += r * wt[i]; r2 += r * r * wt[i]; }
          log[k] += SERVE_WEIGHT * s - 0.5 * w * (r2 - (r1 * r1) / sw);
        }
      }
      const high = Math.max(...log), p = log.map(v => Math.exp(v - high)), t = p.reduce((x, y) => x + y);
      return p.map(v => v / t);
    });
    const told = own.map(p => Float64Array.from({ length: BINS }, (_, k) => { let s = 0; for (let j = 0; j < BINS; j++) s += p[j] * GAP[(k - j + BINS) % BINS]; return s; }));
    own.forEach((p, i) => {
      const q = p.map((v, k) => told.reduce((t, m, j) => (j === i ? t : t * m[k]), v)), t = q.reduce((x, y) => x + y);
      for (let k = 0; k < BINS; k++) sum[i][k] += (a.p * q[k]) / t;
    });
    mass += a.p;
  }
  const found = list.map((group, i) => {
    let c = 0, s = 0;
    for (let k = 0; k < BINS; k++) { c += sum[i][k] * Math.cos(k * DEG * rad); s += sum[i][k] * Math.sin(k * DEG * rad); }
    const mean = (Math.atan2(s, c) / rad + 360) % 360;
    let within = DEG, acc = 0;
    for (const e of Array.from(sum[i], (p, k) => ({ p, d: apart(k * DEG, mean) })).sort((x, y) => x.d - y.d)) { acc += e.p; if (acc >= 0.7 * mass) { within = Math.max(DEG, e.d); break; } }
    return { cells: group.map(g => g[0].cell), azimuth: mean, within };
  }).filter(f => f.within <= SECTORS_TURN).sort((x, y) => x.within - y.within);
  const sectors: Sector[] = [];
  for (const f of found) {
    const same = sectors.find(s => apart(s.azimuth, f.azimuth) < SECTORS_TURN);
    // Measured against known azimuths, the angle has to be half as wide again to hold what it says.
    if (same) same.cells.push(...f.cells); else sectors.push({ ...f, azimuth: (Math.round(f.azimuth / 5) * 5) % 360, within: Math.max(20, Math.round((f.within * 1.5) / 5) * 5) });
  }
  return sectors.sort((x, y) => x.azimuth - y.azimuth);
}

/** Mean of the likely places and the distance from it that holds [SHARE] of the probability. */
function summarise(at: At[], step: number): Patch {
  let mass = 0, x = 0, y = 0;
  for (const a of at) { mass += a.p; x += a.p * a.x; y += a.p * a.y; }
  x /= mass; y /= mass;
  let acc = 0;
  for (const a of at.map(a => ({ p: a.p, d: Math.hypot(a.x - x, a.y - y) })).sort((a, b) => a.d - b.d)) { acc += a.p; if (acc >= SHARE * mass) return { x, y, radius: Math.max(step, a.d), mass }; }
  return { x, y, radius: step, mass };
}

/** The two places the probability gathers at, more likely first; null when it is one patch. */
function split(at: At[], step: number): Patch[] | null {
  const likely = at.filter(a => a.p > 0.01);
  let a = likely.reduce((m, c) => (c.p > m.p ? c : m)) as { x: number; y: number };
  let b = likely.reduce((m, c) => (c.p * Math.hypot(c.x - a.x, c.y - a.y) > m.p * Math.hypot(m.x - a.x, m.y - a.y) ? c : m)) as { x: number; y: number };
  let parts: Patch[] = [];
  for (let k = 0; k < 8; k++) {
    const near = likely.filter(c => Math.hypot(c.x - a.x, c.y - a.y) <= Math.hypot(c.x - b.x, c.y - b.y)), far = likely.filter(c => !near.includes(c));
    if (!near.length || !far.length) return null;
    parts = [summarise(near, step), summarise(far, step)];
    [a, b] = parts;
  }
  const [p, q] = parts.sort((m, n) => n.mass - m.mass);
  // Two places only when there is clear ground between them.
  return q.mass >= 0.2 * (p.mass + q.mass) && Math.hypot(p.x - q.x, p.y - q.y) > 1.3 * (p.radius + q.radius) ? [p, q] : null;
}
