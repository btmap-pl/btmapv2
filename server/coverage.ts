import type { DatabaseSync } from 'node:sqlite';
import { deflateSync } from 'node:zlib';
import { SIGNAL_LEVELS, SIGNAL_OFFSET, TECH_LEVELS, type CoverageStyle } from '../shared/coverage.ts';
import { COUNTRIES, countryByMcc, networksOf, operatorByMnc, type Country, type CountryCode } from '../shared/countries.ts';

/**
 * Crowdsourced coverage: the mobile app sends anonymous measurements (position, network, band,
 * RSRP), stored only as counts in a ~100 m grid — never individual points or devices. Users who
 * agreed to it in the app also let a square remember where in it, on average and to about 10 m,
 * they measured, so that the line follows the road. Coverage is served as PNG map tiles with lines
 * about as wide as a street, used by both btmap.pl and the app.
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
  // Samples whose place in the square was kept, and the sums of those places in tenths of the square.
  for (const name of ['ca', 'placed', 'place_x', 'place_y']) {
    if (!columns.some(c => c.name === name)) db.exec(`ALTER TABLE coverage ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`);
  }
}

export interface CoverageSample { lat: number; lng: number; mcc: string; mnc: string; tech: string; band: string; rsrp: number; /** LTE bands were aggregated. */ ca?: boolean; /** The user agreed to keep the place to about 10 m, and GPS was that good. */ exact?: boolean }

/** Validates and stores up to 500 measurements; returns how many were accepted. */
/** Why a measurement was not taken: no covered network, a place outside its country (jammed GPS), a bad value. */
export type CoverageRefusal = 'network' | 'place' | 'signal' | 'band';

export function addCoverage(db: DatabaseSync, body: unknown): number {
  const list = (body as { samples?: unknown })?.samples;
  if (!Array.isArray(list)) throw new Error('Brak pomiarów.');
  if (list.length > 500) throw new Error('Za dużo pomiarów w jednym zapytaniu (maks. 500).');
  const upsert = db.prepare(`INSERT INTO coverage(operator,tech,band,gy,gx,samples,rsrp_sum,rsrp_best,updated,ca,placed,place_x,place_y)
    VALUES(?,?,?,?,?,1,?,?,?,?,?,?,?)
    ON CONFLICT(operator,tech,band,gy,gx) DO UPDATE SET
      samples = samples + 1, rsrp_sum = rsrp_sum + excluded.rsrp_sum,
      rsrp_best = MAX(rsrp_best, excluded.rsrp_best), updated = excluded.updated, ca = ca + excluded.ca,
      placed = placed + excluded.placed, place_x = place_x + excluded.place_x, place_y = place_y + excluded.place_y`);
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
      const y = lat / GRID_LAT, x = lng / GRID_LNG, gy = Math.floor(y), gx = Math.floor(x), exact = s.exact === true;
      upsert.run(operator, tech, band, gy, gx, rsrp, rsrp, now, tech === 'LTE' && s.ca === true ? 1 : 0,
        exact ? 1 : 0, exact ? Math.floor((x - gx) * 10) : 0, exact ? Math.floor((y - gy) * 10) : 0);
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

interface CoverageRow { gy: number; gx: number; tech: string; samples: number; rsrp_sum: number; ca: number; placed: number; place_x: number; place_y: number }

/** Step of SIGNAL_LEVELS or TECH_LEVELS a measurement belongs to; of several in a square the highest counts. */
function levelOf(row: CoverageRow, style: CoverageStyle): number {
  if (style === 'tech') return TECH_LEVELS.findIndex(l => l.id === (row.tech === 'LTE' && row.ca > 0 ? 'LTE+' : row.tech));
  const dbm = row.rsrp_sum / row.samples + (SIGNAL_OFFSET[row.tech] ?? 0);
  return SIGNAL_LEVELS.findLastIndex(l => dbm >= l.min);
}

/** Width of the line in pixels per zoom level, about that of a street on the map; what is further out or in gets the nearest one. */
const LINE_WIDTH: Record<number, number> = { 11: 3, 12: 3.4, 13: 4, 14: 4.6, 15: 5.5, 16: 7, 17: 10, 18: 14 };
const lineWidth = (z: number) => LINE_WIDTH[Math.max(11, Math.min(18, z))];
/** Nearly solid: the colours have to read on roads that the map draws yellow and orange. */
export const LINE_ALPHA = 235;

interface Square { gy: number; gx: number; level: number; /** Where the line goes through it, in grid steps; then in pixels. */ x: number; y: number; /** Samples that say where that is. */ placed: number }

/**
 * The squares as a line that can be drawn: where it goes through each of them and which ones it joins.
 * A drive along a street leaves steps, or two rows when GPS wavers, so the line goes through the middle
 * of a square and its covered neighbours. That runs along the street far better than the squares do.
 * A square that knows where it was measured keeps that place.
 */
function squareLines(squares: Map<string, Square>) {
  const at = (gy: number, gx: number) => squares.get(`${gy}:${gx}`);
  const all = [...squares.values()];
  const around = all.map(s => {
    const near: Square[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const n = (a || b) && at(s.gy + a, s.gx + b); if (n) near.push(n); }
    return near;
  });
  const linked = new Map(all.map((s, i) => [s, around[i].filter(n =>
    // Squares that touch at a corner are joined only when there is no way around through a third one.
    n.gy === s.gy || n.gx === s.gx || (!at(s.gy, n.gx) && !at(n.gy, s.gx)))]));
  const mean = (of: Square[], k: 'x' | 'y') => of.reduce((sum, s) => sum + s[k], 0) / of.length;
  const smooth = (groups: Square[][]) => {
    const next = groups.map(g => [mean(g, 'x'), mean(g, 'y')]);
    all.forEach((s, i) => { if (!s.placed) [s.x, s.y] = next[i]; });
  };
  smooth(all.map((s, i) => [s, ...around[i]]));
  smooth(all.map(s => [s, s, ...linked.get(s)!]));
  // An area measured all over (not just along streets) is filled: every block of four squares in it.
  const blocks: Square[][] = [], cut: Array<[Square, Square]> = [];
  const full = new Set(all.filter((_, i) => around[i].length === 8));
  const away = (a: Square, b: Square) => Math.hypot(a.x - b.x, a.y - b.y);
  for (const s of all) {
    const block = [s, at(s.gy, s.gx + 1), at(s.gy + 1, s.gx + 1), at(s.gy + 1, s.gx)] as Square[];
    if (!block.every(Boolean)) continue;
    if (block.some(b => full.has(b))) { blocks.push(block); continue; }
    // A tight bend goes round through all four: the side much longer than the others is a short cut nobody drove.
    const sides = block.map((a, i) => ({ a, b: block[(i + 1) % 4] })).sort((p, q) => away(q.a, q.b) - away(p.a, p.b));
    if (away(sides[0].a, sides[0].b) > 1.25 * away(sides[1].a, sides[1].b)) cut.push([sides[0].a, sides[0].b]);
  }
  for (const [a, b] of cut) {
    linked.set(a, linked.get(a)!.filter(n => n !== b));
    linked.set(b, linked.get(b)!.filter(n => n !== a));
  }
  return { linked, blocks };
}

/**
 * One 256 px coverage tile: the measured squares drawn as lines about as wide as a street, in one flat
 * colour per operator. With a [style] each square gives its part of the line the colour of its step.
 * Measurement counts are kept server-side only.
 */
export function coverageTile(db: DatabaseSync, z: number, x: number, y: number, f: CoverageFilter): Buffer {
  if (!COVERAGE_OPERATORS.includes(f.operator)) throw new Error('Nieznany operator.');
  if (z < 5 || z > 18) return EMPTY_TILE;
  const north = yToLat(y * TILE, z), south = yToLat((y + 1) * TILE, z);
  const west = xToLng(x * TILE, z), east = xToLng((x + 1) * TILE, z);
  const r = lineWidth(z) / 2;
  // Squares around the tile as well: they bend the line inside it, and must do it the same way on both sides of an edge.
  const cellPx = Math.min(lngToX(GRID_LNG, z) - lngToX(0, z), latToY(north - GRID_LAT, z) - latToY(north, z));
  const margin = Math.ceil((r + 1) / cellPx) + 5;
  const mLat = GRID_LAT * margin, mLng = GRID_LNG * margin;
  const params: Array<string | number> = [f.operator,
    Math.floor((south - mLat) / GRID_LAT), Math.floor((north + mLat) / GRID_LAT),
    Math.floor((west - mLng) / GRID_LNG), Math.floor((east + mLng) / GRID_LNG)];
  let extra = '';
  if (f.tech) { extra += ' AND tech = ?'; params.push(f.tech === 'NR' ? '5G' : f.tech); }
  if (f.band) { extra += ' AND band = ?'; params.push(f.band); }
  const rows = db.prepare(`SELECT gy, gx, tech, samples, rsrp_sum, ca, placed, place_x, place_y FROM coverage WHERE operator = ? AND gy BETWEEN ? AND ? AND gx BETWEEN ? AND ?${extra}`).all(...params) as unknown as CoverageRow[];
  if (!rows.length) return EMPTY_TILE;
  const style = f.style ?? 'network';
  const squares = new Map<string, Square>();
  for (const row of rows) {
    const level = style === 'network' ? 0 : levelOf(row, style);
    const key = `${row.gy}:${row.gx}`;
    let square = squares.get(key);
    if (!square) squares.set(key, (square = { gy: row.gy, gx: row.gx, level, x: 0, y: 0, placed: 0 }));
    else if (level > square.level) square.level = level;
    square.placed += row.placed; square.x += row.place_x; square.y += row.place_y;
  }
  for (const s of squares.values()) {
    // The mean place (each was rounded down to a tenth), or the middle.
    s.x = s.gx + (s.placed ? s.x / s.placed / 10 + 0.05 : 0.5);
    s.y = s.gy + (s.placed ? s.y / s.placed / 10 + 0.05 : 0.5);
  }
  const { linked, blocks } = squareLines(squares);
  for (const s of squares.values()) {
    s.x = lngToX(s.x * GRID_LNG, z) - x * TILE;
    s.y = latToY(s.y * GRID_LAT, z) - y * TILE;
  }

  // How much of each pixel is covered, and by which step: the one whose line passes nearest.
  const cover = new Float32Array(TILE * TILE), nearest = new Float32Array(TILE * TILE).fill(Infinity), step = new Uint8Array(TILE * TILE);
  const line = (x0: number, y0: number, x1: number, y1: number, level: number, half: number) => {
    const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy;
    const left = Math.max(0, Math.floor(Math.min(x0, x1) - half - 1)), right = Math.min(TILE - 1, Math.ceil(Math.max(x0, x1) + half + 1));
    const top = Math.max(0, Math.floor(Math.min(y0, y1) - half - 1)), bottom = Math.min(TILE - 1, Math.ceil(Math.max(y0, y1) + half + 1));
    for (let py = top; py <= bottom; py++) for (let px = left; px <= right; px++) {
      const ax = px + 0.5 - x0, ay = py + 0.5 - y0;
      const k = len2 ? Math.max(0, Math.min(1, (ax * dx + ay * dy) / len2)) : 0;
      const d = Math.hypot(ax - k * dx, ay - k * dy), a = Math.min(1, half - d + 0.5);
      if (a <= 0) continue;
      const i = py * TILE + px;
      if (a > cover[i]) cover[i] = a;
      if (d < nearest[i]) { nearest[i] = d; step[i] = level; }
    }
  };
  for (const s of squares.values()) {
    // Each square draws its own part, up to half way to the next ones.
    const ends = linked.get(s)!.map(n => [(s.x + n.x) / 2, (s.y + n.y) / 2]);
    if (!ends.length) line(s.x, s.y, s.x, s.y, s.level, r * 1.4);
    else if (ends.length === 2) {
      // Through a square with a way in and a way out the line bends instead of breaking.
      const [[ax, ay], [bx, by]] = ends;
      const parts = Math.max(1, Math.min(16, Math.ceil(Math.hypot(bx - ax, by - ay) / 6)));
      let px = ax, py = ay;
      for (let i = 1; i <= parts; i++) {
        const k = i / parts, u = 1 - k;
        const qx = u * u * ax + 2 * u * k * s.x + k * k * bx, qy = u * u * ay + 2 * u * k * s.y + k * k * by;
        line(px, py, qx, qy, s.level, r);
        px = qx; py = qy;
      }
    } else for (const [ex, ey] of ends) line(s.x, s.y, ex, ey, s.level, r);
  }
  for (const b of blocks) {
    const xs = b.map(s => s.x), ys = b.map(s => s.y);
    for (let py = Math.max(0, Math.floor(Math.min(...ys))); py <= Math.min(TILE - 1, Math.ceil(Math.max(...ys))); py++) {
      for (let px = Math.max(0, Math.floor(Math.min(...xs))); px <= Math.min(TILE - 1, Math.ceil(Math.max(...xs))); px++) {
        const cx = px + 0.5, cy = py + 0.5;
        const sides = b.map((s, i) => { const n = b[(i + 1) % 4]; return (n.x - s.x) * (cy - s.y) - (n.y - s.y) * (cx - s.x); });
        if (!(sides.every(v => v >= 0) || sides.every(v => v <= 0))) continue;
        const i = py * TILE + px;
        cover[i] = 1; nearest[i] = -1;
        step[i] = b.reduce((best, s) => Math.hypot(s.x - cx, s.y - cy) < Math.hypot(best.x - cx, best.y - cy) ? s : best).level;
      }
    }
  }
  const colors = style === 'network' ? [OPERATOR_COLORS[f.operator]] : (style === 'tech' ? TECH_LEVELS : SIGNAL_LEVELS).map(l => hexRgb(l.color));
  const out = new Uint8ClampedArray(TILE * TILE * 4);
  for (let i = 0; i < cover.length; i++) {
    if (!cover[i]) continue;
    out.set(colors[step[i]], i * 4);
    out[i * 4 + 3] = Math.round(cover[i] * LINE_ALPHA);
  }
  return png(out, TILE, TILE);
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
