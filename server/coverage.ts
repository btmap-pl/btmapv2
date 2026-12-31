import type { DatabaseSync } from 'node:sqlite';
import { deflateSync } from 'node:zlib';
import { SIGNAL_LEVELS, SIGNAL_OFFSET, TECH_LEVELS, type CoverageStyle } from '../shared/coverage.ts';
import { COUNTRIES, countryByMcc, networksOf, operatorByMnc, type Country, type CountryCode } from '../shared/countries.ts';

/**
 * Crowdsourced coverage: the mobile app sends anonymous measurements (position, network, band,
 * RSRP), stored only as counts in a ~100 m grid — never individual points or devices. Coverage is
 * served as PNG map tiles shaped like the operators' own coverage maps (soft blobs in the
 * operator's colour), used by both btmap.pl and the app.
 */

/** Grid step in degrees: ~111 m north–south, ~108 m east–west at 52°N. */
export const GRID_LAT = 0.001;
export const GRID_LNG = 0.0016;

/** Networks with a coverage layer, per country, with their map colours. */
const COVERAGE_COUNTRIES: Country[] = [COUNTRIES.PL, COUNTRIES.RO, COUNTRIES.UA];
const COVERAGE_COLORS: Record<string, string> = { Plus: '#13a04c', 'T-Mobile': '#e20074', Orange: '#ff7900', Play: '#8c6ec8' };
export const COVERAGE_NETWORKS: Array<{ operator: string; country: CountryCode; color: string }> = COVERAGE_COUNTRIES.flatMap(c =>
  networksOf(c).map(op => ({ operator: op.name, country: c.code, color: COVERAGE_COLORS[op.name] ?? op.color })),
);
export const COVERAGE_OPERATORS = COVERAGE_NETWORKS.map(n => n.operator);
const hexRgb = (hex: string): [number, number, number] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const OPERATOR_COLORS: Record<string, [number, number, number]> = Object.fromEntries(COVERAGE_NETWORKS.map(n => [n.operator, hexRgb(n.color)]));
const TECHS = new Set(['LTE', '5G', 'UMTS', 'GSM']);
const BANDS = new Set(['700', '800', '900', '1500', '1800', '1900', '2100', '2300', '2600', '3500', '3600', '3700']);

export function ensureCoverageSchema(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS coverage (
    operator TEXT NOT NULL, tech TEXT NOT NULL, band TEXT NOT NULL,
    gy INTEGER NOT NULL, gx INTEGER NOT NULL,
    samples INTEGER NOT NULL, rsrp_sum INTEGER NOT NULL, rsrp_best INTEGER NOT NULL, updated TEXT NOT NULL,
    PRIMARY KEY (operator, tech, band, gy, gx)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS coverage_grid ON coverage(operator, gy, gx);
  CREATE TABLE IF NOT EXISTS coverage_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  // How many of the samples were taken with LTE bands aggregated (4G+); sent by the app since beta 23.
  const columns = db.prepare('PRAGMA table_info(coverage)').all() as Array<{ name: string }>;
  if (!columns.some(c => c.name === 'ca')) db.exec('ALTER TABLE coverage ADD COLUMN ca INTEGER NOT NULL DEFAULT 0');
}

export interface CoverageSample { lat: number; lng: number; mcc: string; mnc: string; tech: string; band: string; rsrp: number; /** LTE bands were aggregated. */ ca?: boolean }

/** Validates and stores up to 500 measurements; returns how many were accepted. */
/** Why a measurement was not taken: no covered network, a place outside its country (jammed GPS), a bad value. */
export type CoverageRefusal = 'network' | 'place' | 'signal' | 'band';

export function addCoverage(db: DatabaseSync, body: unknown): number {
  const list = (body as { samples?: unknown })?.samples;
  if (!Array.isArray(list)) throw new Error('Brak pomiarów.');
  if (list.length > 500) throw new Error('Za dużo pomiarów w jednym zapytaniu (maks. 500).');
  const upsert = db.prepare(`INSERT INTO coverage(operator,tech,band,gy,gx,samples,rsrp_sum,rsrp_best,updated,ca)
    VALUES(?,?,?,?,?,1,?,?,?,?)
    ON CONFLICT(operator,tech,band,gy,gx) DO UPDATE SET
      samples = samples + 1, rsrp_sum = rsrp_sum + excluded.rsrp_sum,
      rsrp_best = MAX(rsrp_best, excluded.rsrp_best), updated = excluded.updated, ca = ca + excluded.ca`);
  const now = new Date().toISOString();
  let accepted = 0;
  const refused = new Map<CoverageRefusal, number>();
  const refuse = (why: CoverageRefusal) => refused.set(why, (refused.get(why) ?? 0) + 1);
  db.exec('BEGIN');
  try {
    for (const raw of list) {
      const s = raw as Partial<CoverageSample>;
      const lat = Number(s.lat), lng = Number(s.lng), rsrp = Math.round(Number(s.rsrp));
      // A covered country's network, measured in or near that country (roaming phones report the
      // visited network); RSRP / RSCP / RSSI in a physically possible range.
      const country = countryByMcc(Number(s.mcc));
      if (!country || !COVERAGE_COUNTRIES.includes(country)) { refuse('network'); continue; }
      const b = country.bounds;
      if (!(lat >= b.south - 0.5 && lat <= b.north + 0.5 && lng >= b.west - 0.5 && lng <= b.east + 0.5)) { refuse('place'); continue; }
      if (!(rsrp >= -150 && rsrp <= -30)) { refuse('signal'); continue; }
      const operator = operatorByMnc(country, Number(s.mnc));
      if (!COVERAGE_OPERATORS.includes(operator)) { refuse('network'); continue; }
      const tech = String(s.tech).toUpperCase() === 'NR' ? '5G' : String(s.tech).toUpperCase();
      const band = String(s.band);
      if (!operator || !TECHS.has(tech) || !BANDS.has(band)) { refuse('band'); continue; }
      upsert.run(operator, tech, band, Math.floor(lat / GRID_LAT), Math.floor(lng / GRID_LNG), rsrp, rsrp, now, tech === 'LTE' && s.ca === true ? 1 : 0);
      accepted++;
    }
    // Only new measurements make the tiles worth drawing again.
    if (accepted) db.prepare("INSERT INTO coverage_meta(key,value) VALUES('version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(Date.now()));
    // A count per day and reason, nothing about who or where: shows when phones send something the map cannot take.
    const count = db.prepare("INSERT INTO coverage_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=CAST(CAST(value AS INTEGER)+CAST(excluded.value AS INTEGER) AS TEXT)");
    for (const [why, n] of refused) count.run(`refused:${now.slice(0, 10)}:${why}`, String(n));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return accepted;
}

/** Changes whenever measurements are added; used to invalidate cached tiles. */
export function coverageVersion(db: DatabaseSync): string {
  return (db.prepare("SELECT value FROM coverage_meta WHERE key='version'").get() as { value?: string } | undefined)?.value ?? '0';
}

/** Operators, technologies and bands that have data, for the filters. */
export function coverageMeta(db: DatabaseSync) {
  const rows = db.prepare('SELECT operator, tech, band, COUNT(*) AS cells, SUM(ca > 0) AS aggregated FROM coverage GROUP BY operator, tech, band ORDER BY operator, tech, CAST(band AS INTEGER)').all() as Array<{ operator: string; tech: string; band: string; cells: number; aggregated: number }>;
  const version = coverageVersion(db);
  return { version, operators: COVERAGE_OPERATORS, networks: COVERAGE_NETWORKS, layers: rows, legend: { signal: SIGNAL_LEVELS.map(({ id, label, color }) => ({ id, label, color })), tech: TECH_LEVELS } };
}

// ---- Statistics ----------------------------------------------------------------------------

export type CoverageQuality = 'good' | 'fair' | 'poor';

/** Signal class of one measurement: RSRP for LTE/5G, RSCP for UMTS, RSSI for GSM. */
export function coverageQuality(tech: string, dbm: number): CoverageQuality {
  const [good, fair] = tech === 'GSM' ? [-75, -90] : tech === 'UMTS' ? [-85, -100] : [-95, -110];
  return dbm >= good ? 'good' : dbm >= fair ? 'fair' : 'poor';
}

/** Area of one grid square in km², narrower towards the north. */
function cellKm2(gy: number): number {
  const lat = (gy + 0.5) * GRID_LAT;
  return GRID_LAT * 111.32 * GRID_LNG * 111.32 * Math.cos((lat * Math.PI) / 180);
}

export interface CoverageStatsShare { cells: number; km2: number; percent: number }
export interface CoverageStatsOperator extends CoverageStatsShare {
  operator: string;
  /** Average of the strongest band per square, in dBm (mixes RSRP/RSCP/RSSI where 2G/3G only). */
  avgDbm: number | null;
  /** Share of the operator's covered squares by the best signal class there. */
  quality: Record<CoverageQuality, number>;
  techs: Array<CoverageStatsShare & { tech: string }>;
  /** Per band: share of the operator's covered area where the band was measured. */
  bands: Array<CoverageStatsShare & { tech: string; band: string; avgDbm: number }>;
}
export interface CoverageStats {
  version: string;
  country: CountryCode;
  /** Every square where any network was measured: the base for the operators' percentages. */
  measured: { cells: number; km2: number; samples: number };
  operators: CoverageStatsOperator[];
}

const statsCache = new Map<string, CoverageStats>();

/**
 * Coverage per operator from the crowdsourced grid. Percentages are of the area BTMap users
 * actually measured (any network), so they compare operators on the same ground; they are not
 * a share of the country.
 */
export function coverageStats(db: DatabaseSync, rawCountry: string = 'PL'): CoverageStats {
  const country: CountryCode = rawCountry === 'RO' || rawCountry === 'UA' ? rawCountry : 'PL';
  const version = coverageVersion(db);
  const cacheKey = `${country}:${version}`;
  const cached = statsCache.get(cacheKey);
  if (cached) return cached;
  const names = COVERAGE_NETWORKS.filter(n => n.country === country).map(n => n.operator);
  const rows = (db.prepare(`SELECT operator, tech, band, gy, gx, samples, rsrp_sum FROM coverage WHERE operator IN (${names.map(() => '?').join(',')})`).all(...names)) as Array<{
    operator: string; tech: string; band: string; gy: number; gx: number; samples: number; rsrp_sum: number;
  }>;
  const measured = new Map<string, number>(); // square → km²
  let samples = 0;
  type Square = { km2: number; best: number; quality: CoverageQuality };
  const rank: Record<CoverageQuality, number> = { good: 2, fair: 1, poor: 0 };
  const ops = new Map<string, {
    squares: Map<string, Square>;
    techs: Map<string, Set<string>>;
    bands: Map<string, { tech: string; band: string; squares: Set<string>; km2: number; dbm: number }>;
  }>();
  for (const r of rows) {
    const key = `${r.gy}:${r.gx}`;
    const km2 = cellKm2(r.gy);
    measured.set(key, km2);
    samples += r.samples;
    const avg = r.rsrp_sum / r.samples;
    const quality = coverageQuality(r.tech, avg);
    let op = ops.get(r.operator);
    if (!op) ops.set(r.operator, (op = { squares: new Map(), techs: new Map(), bands: new Map() }));
    const sq = op.squares.get(key);
    if (!sq) op.squares.set(key, { km2, best: avg, quality });
    else {
      if (avg > sq.best) sq.best = avg;
      if (rank[quality] > rank[sq.quality]) sq.quality = quality;
    }
    if (!op.techs.has(r.tech)) op.techs.set(r.tech, new Set());
    op.techs.get(r.tech)!.add(key);
    const bandKey = `${r.tech} ${r.band}`;
    let band = op.bands.get(bandKey);
    if (!band) op.bands.set(bandKey, (band = { tech: r.tech, band: r.band, squares: new Set(), km2: 0, dbm: 0 }));
    if (!band.squares.has(key)) { band.squares.add(key); band.km2 += km2; band.dbm += avg; }
  }
  const measuredKm2 = [...measured.values()].reduce((a, b) => a + b, 0);
  const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
  const pct = (part: number, whole: number) => (whole > 0 ? round((part / whole) * 100) : 0);
  const techOrder = ['5G', 'LTE', 'UMTS', 'GSM'];
  const operators: CoverageStatsOperator[] = names.filter(name => ops.has(name)).map(name => {
    const op = ops.get(name)!;
    const squares = [...op.squares.values()];
    const km2 = squares.reduce((a, s) => a + s.km2, 0);
    const byQuality = (q: CoverageQuality) => pct(squares.filter(s => s.quality === q).reduce((a, s) => a + s.km2, 0), km2);
    const areaOf = (keys: Set<string>) => [...keys].reduce((a, k) => a + (measured.get(k) ?? 0), 0);
    return {
      operator: name,
      cells: squares.length,
      km2: round(km2, 2),
      percent: pct(km2, measuredKm2),
      avgDbm: squares.length ? Math.round(squares.reduce((a, s) => a + s.best, 0) / squares.length) : null,
      quality: { good: byQuality('good'), fair: byQuality('fair'), poor: byQuality('poor') },
      techs: [...op.techs].sort((a, b) => techOrder.indexOf(a[0]) - techOrder.indexOf(b[0]))
        .map(([tech, keys]) => ({ tech, cells: keys.size, km2: round(areaOf(keys), 2), percent: pct(areaOf(keys), km2) })),
      bands: [...op.bands.values()]
        .map(b => ({ tech: b.tech, band: b.band, cells: b.squares.size, km2: round(b.km2, 2), percent: pct(b.km2, km2), avgDbm: Math.round(b.dbm / b.squares.size) }))
        .sort((a, b) => b.percent - a.percent || techOrder.indexOf(a.tech) - techOrder.indexOf(b.tech)),
    };
  });
  const result: CoverageStats = { version, country, measured: { cells: measured.size, km2: round(measuredKm2, 2), samples }, operators };
  if (statsCache.size > 6) statsCache.clear();
  statsCache.set(cacheKey, result);
  return result;
}

// ---- Tiles ---------------------------------------------------------------------------------

const TILE = 256;

function lngToX(lng: number, z: number) { return ((lng + 180) / 360) * TILE * 2 ** z; }
function latToY(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z;
}
function xToLng(x: number, z: number) { return (x / (TILE * 2 ** z)) * 360 - 180; }
function yToLat(y: number, z: number) {
  const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z);
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf: Buffer) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(rgba: Uint8ClampedArray, w: number, h: number) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
const EMPTY_TILE = png(new Uint8ClampedArray(TILE * TILE * 4), TILE, TILE);

export interface CoverageFilter { operator: string; tech?: string; band?: string; style?: CoverageStyle }

interface CoverageRow { gy: number; gx: number; tech: string; samples: number; rsrp_sum: number; ca: number }

/** Step of SIGNAL_LEVELS or TECH_LEVELS a measurement belongs to; of several in a square the highest counts. */
function levelOf(row: CoverageRow, style: CoverageStyle): number {
  if (style === 'tech') return TECH_LEVELS.findIndex(l => l.id === (row.tech === 'LTE' && row.ca > 0 ? 'LTE+' : row.tech));
  const dbm = row.rsrp_sum / row.samples + (SIGNAL_OFFSET[row.tech] ?? 0);
  return SIGNAL_LEVELS.findLastIndex(l => dbm >= l.min);
}

/**
 * One 256 px coverage tile. Each covered grid cell becomes a disc slightly larger than the cell,
 * so neighbouring cells merge into soft blobs; the result is one flat colour per operator, like the
 * operators' own maps. With a [style] the same blobs are divided into the colours of its steps.
 * Measurement counts are kept server-side only.
 */
export function coverageTile(db: DatabaseSync, z: number, x: number, y: number, f: CoverageFilter): Buffer {
  if (!COVERAGE_OPERATORS.includes(f.operator)) throw new Error('Nieznany operator.');
  if (z < 5 || z > 18) return EMPTY_TILE;
  const north = yToLat(y * TILE, z), south = yToLat((y + 1) * TILE, z);
  const west = xToLng(x * TILE, z), east = xToLng((x + 1) * TILE, z);
  // Blobs are drawn on a canvas larger than the tile and then cropped, so a blob crossing the
  // edge is blurred with its neighbours on both tiles and neighbouring tiles join seamlessly.
  const cellPx = Math.max(1, lngToX(GRID_LNG, z) - lngToX(0, z));
  const cellPxLat = Math.max(1, latToY(north - GRID_LAT, z) - latToY(north, z));
  const blurR = Math.max(2, Math.min(10, Math.round(cellPx * 0.8)));
  const pad = Math.min(512, Math.ceil(Math.hypot(cellPx, cellPxLat) * 0.75 + 2 * blurR + 2));
  const size = TILE + 2 * pad;
  const marginCells = Math.ceil(pad / Math.min(cellPx, cellPxLat)) + 1;
  const mLat = GRID_LAT * marginCells, mLng = GRID_LNG * marginCells;
  const params: Array<string | number> = [f.operator,
    Math.floor((south - mLat) / GRID_LAT), Math.floor((north + mLat) / GRID_LAT),
    Math.floor((west - mLng) / GRID_LNG), Math.floor((east + mLng) / GRID_LNG)];
  let extra = '';
  if (f.tech) { extra += ' AND tech = ?'; params.push(f.tech === 'NR' ? '5G' : f.tech); }
  if (f.band) { extra += ' AND band = ?'; params.push(f.band); }
  const rows = db.prepare(`SELECT gy, gx, tech, samples, rsrp_sum, ca FROM coverage WHERE operator = ? AND gy BETWEEN ? AND ? AND gx BETWEEN ? AND ?${extra}`).all(...params) as unknown as CoverageRow[];
  if (!rows.length) return EMPTY_TILE;
  const style = f.style ?? 'network';
  const cells = new Map<string, { gy: number; gx: number; level: number }>();
  for (const row of rows) {
    const level = style === 'network' ? 0 : levelOf(row, style);
    const cell = cells.get(`${row.gy}:${row.gx}`);
    if (!cell) cells.set(`${row.gy}:${row.gx}`, { gy: row.gy, gx: row.gx, level });
    else if (level > cell.level) cell.level = level;
  }

  const mask = new Float32Array(size * size);
  // One more mask per step, telling which one has the most weight around a pixel.
  const steps = new Map<number, Float32Array>();
  if (style !== 'network') for (const c of cells.values()) if (!steps.has(c.level)) steps.set(c.level, new Float32Array(size * size));
  const ox = x * TILE - pad, oy = y * TILE - pad;
  for (const c of cells.values()) {
    const step = steps.size > 1 ? steps.get(c.level) : undefined;
    const lat0 = c.gy * GRID_LAT, lng0 = c.gx * GRID_LNG;
    const px0 = lngToX(lng0, z) - ox, px1 = lngToX(lng0 + GRID_LNG, z) - ox;
    const py0 = latToY(lat0 + GRID_LAT, z) - oy, py1 = latToY(lat0, z) - oy;
    const cx = (px0 + px1) / 2, cy = (py0 + py1) / 2;
    // Disc radius: a bit more than half the cell diagonal, at least ~1.5 px when zoomed out.
    const r = Math.max(1.5, Math.hypot(px1 - px0, py1 - py0) * 0.75);
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(size - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(size - 1, Math.ceil(cy + r));
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
      const a = Math.min(1, Math.max(0, r - d + 0.5)); // anti-aliased edge
      const i = py * size + px;
      if (a > mask[i]) mask[i] = a;
      // Nearer the middle of a square its own step outweighs the neighbour's.
      if (step) step[i] += a * (1.05 - Math.min(1, d / r));
    }
  }
  // Soften into blobs: blur the mask and re-threshold it, so nearby cells merge and edges curve,
  // like the operators' coverage maps. Blur radius follows the cell size in pixels.
  boxBlur(mask, size, blurR); boxBlur(mask, size, blurR);
  const levels = [...steps.keys()];
  const colors = style === 'network' ? [OPERATOR_COLORS[f.operator]] : levels.map(l => hexRgb((style === 'tech' ? TECH_LEVELS : SIGNAL_LEVELS)[l].color));
  const masks = [...steps.values()];
  const stepBlur = Math.max(1, Math.round(blurR / 2));
  if (masks.length > 1) for (const m of masks) { boxBlur(m, size, stepBlur); boxBlur(m, size, stepBlur); }
  const out = new Uint8ClampedArray(TILE * TILE * 4);
  for (let ty = 0; ty < TILE; ty++) for (let tx = 0; tx < TILE; tx++) {
    const v = mask[(ty + pad) * size + tx + pad];
    // Smooth step around 0.18–0.32: blob edge, anti-aliased.
    const a = v <= 0.18 ? 0 : v >= 0.32 ? 1 : (v - 0.18) / 0.14;
    if (!a) continue;
    const i = ty * TILE + tx;
    let first = 0, second = -1;
    if (masks.length > 1) {
      const at = (ty + pad) * size + tx + pad;
      for (let k = 1; k < masks.length; k++) {
        if (masks[k][at] > masks[first][at]) { second = first; first = k; } else if (second < 0 || masks[k][at] > masks[second][at]) second = k;
      }
      const w1 = masks[first][at], w2 = masks[second][at];
      // Only a thin line between two steps is mixed: a wide one would show a colour that is in no legend.
      const share = w1 + w2 > 0 ? Math.max(0, 0.5 - ((w1 - w2) / (w1 + w2)) * 4) : 0;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = colors[first][c] * (1 - share) + colors[second][c] * share;
    } else for (let c = 0; c < 3; c++) out[i * 4 + c] = colors[0][c];
    out[i * 4 + 3] = Math.round(a * (style === 'network' ? 150 : 200));
  }
  return png(out, TILE, TILE);
}

/** Separable box blur in place (horizontal then vertical) of a square [n]×[n] mask. */
function boxBlur(m: Float32Array, n: number, r: number) {
  const tmp = new Float32Array(m.length);
  const w = r * 2 + 1;
  const clamp = (v: number) => Math.min(n - 1, Math.max(0, v));
  for (let y = 0; y < n; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += m[y * n + clamp(x)];
    for (let x = 0; x < n; x++) {
      tmp[y * n + x] = acc / w;
      acc += m[y * n + clamp(x + r + 1)] - m[y * n + clamp(x - r)];
    }
  }
  for (let x = 0; x < n; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[clamp(y) * n + x];
    for (let y = 0; y < n; y++) {
      m[y * n + x] = acc / w;
      acc += tmp[clamp(y + r + 1) * n + x] - tmp[clamp(y - r) * n + x];
    }
  }
}

/** Small in-memory tile cache, cleared whenever new measurements arrive. */
export function createTileCache(max = 2000) {
  const cache = new Map<string, Buffer>();
  let version = '';
  return {
    get(key: string, currentVersion: string, make: () => Buffer) {
      if (currentVersion !== version) { cache.clear(); version = currentVersion; }
      const hit = cache.get(key);
      if (hit) return hit;
      const tile = make();
      if (cache.size >= max) cache.delete(cache.keys().next().value as string);
      cache.set(key, tile);
      return tile;
    },
  };
}
