import { randomUUID } from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import type { DatabaseSync } from 'node:sqlite';
import { stationNumber } from './cellNumbers.ts';

/**
 * Routes a user chose to send from the app: where the phone was and the signal of its serving cell.
 * They are private: every query is bound to the owner's account, there is no public route endpoint,
 * and only totals (kilometres, routes) reach the ranking, for users who asked to be listed.
 */

/** What one SIM measured: RAT, dBm, band, "RAT:cell id:PCI:channel", RSRQ, SNR, PLMN. */
export type SimReading = [string | null, number | null, string | null, string | null, number | null, number | null, string | null];
/** Another SIM's reading, with its distance from the mast by timing advance (metres) and its TAC or LAC when the phone knew them. */
export type OtherReading = [...SimReading, (number | null)?, (number | null)?];
/** [time ms, lat, lng, reading of the data SIM…, readings of the other SIMs, distance of the data SIM from its mast, its TAC or LAC] */
export type TrackPoint = [number, number, number, ...SimReading, (OtherReading[] | null)?, (number | null)?, (number | null)?];

export const MAX_TRACK_POINTS = 20_000;
export const MAX_TRACKS_PER_USER = 3_000;
/** Routes sent in one request. */
export const MAX_TRACKS_PER_UPLOAD = 20;
const RATS = new Set(['NR', 'LTE', 'WCDMA', 'GSM']);

export function ensureTrackSchema(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS tracks (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, startedAt INTEGER NOT NULL, endedAt INTEGER NOT NULL,
    points INTEGER NOT NULL, meters INTEGER NOT NULL, avgDbm INTEGER, cells INTEGER NOT NULL, rats TEXT NOT NULL, plmns TEXT NOT NULL,
    data BLOB NOT NULL, createdAt TEXT NOT NULL,
    UNIQUE (userId, startedAt)
  );
  CREATE TABLE IF NOT EXISTS coverage_contributions (
    userId TEXT NOT NULL, month TEXT NOT NULL, samples INTEGER NOT NULL, PRIMARY KEY (userId, month)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS track_nodes (
    trackId TEXT NOT NULL, userId TEXT NOT NULL, plmn TEXT NOT NULL, node TEXT NOT NULL, points INTEGER NOT NULL, PRIMARY KEY (trackId, plmn, node)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS track_nodes_node ON track_nodes(node);
  CREATE TRIGGER IF NOT EXISTS tracks_deleted AFTER DELETE ON tracks BEGIN DELETE FROM track_nodes WHERE trackId=old.id; END;`);
  if (!(db.prepare('PRAGMA table_info(tracks)').all() as Array<{ name: string }>).some(c => c.name === 'indexed')) db.exec('ALTER TABLE tracks ADD COLUMN indexed INTEGER NOT NULL DEFAULT 0');
  indexTracks(db);
  // Being listed in the ranking is the user's own choice, off until they turn it on, and so is being
  // named at the stations their phone measured: that says where they were.
  const columns = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!columns.some(c => c.name === 'inRanking')) db.exec('ALTER TABLE users ADD COLUMN inRanking INTEGER NOT NULL DEFAULT 0');
  if (!columns.some(c => c.name === 'showHelp')) db.exec('ALTER TABLE users ADD COLUMN showHelp INTEGER NOT NULL DEFAULT 0');
  // So is showing moderators the stations of their routes that BTMap does not have yet.
  if (!columns.some(c => c.name === 'shareFound')) db.exec('ALTER TABLE users ADD COLUMN shareFound INTEGER NOT NULL DEFAULT 0');
}

/** Notes which stations (by number) each new route used, so a station's routes are found without reading them all. */
function indexTracks(db: DatabaseSync) {
  const insert = db.prepare('INSERT OR REPLACE INTO track_nodes(trackId,userId,plmn,node,points) VALUES(?,?,?,?,?)');
  const clear = db.prepare('DELETE FROM track_nodes WHERE trackId=?'), done = db.prepare('UPDATE tracks SET indexed=1 WHERE id=?');
  for (const { id } of db.prepare('SELECT id FROM tracks WHERE indexed=0').all() as Array<{ id: string }>) {
    const row = db.prepare('SELECT userId,data FROM tracks WHERE id=?').get(id) as { userId: string; data: Uint8Array };
    const nodes = new Map<string, { plmn: string; node: string; n: number }>();
    for (const point of JSON.parse(inflateSync(row.data).toString('utf8')) as TrackPoint[]) for (const p of eachSim(point)) {
      const at = p[9] ? stationNumber(p[6], p[9]) : null;
      if (!at) continue;
      const key = `${p[9]}|${at.node}`, seen = nodes.get(key);
      if (seen) seen.n++; else nodes.set(key, { plmn: p[9]!, node: at.node, n: 1 });
    }
    clear.run(id);
    for (const { plmn, node, n } of nodes.values()) insert.run(id, row.userId, plmn, node, n);
    done.run(id);
  }
}

function metres(a: TrackPoint, b: TrackPoint) {
  const rad = Math.PI / 180, dLat = (b[1] - a[1]) * rad, dLng = (b[2] - a[2]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const intIn = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : null);
const matching = (v: unknown, pattern: RegExp) => (typeof v === 'string' && pattern.test(v) ? v : null);

/** A point as the app sends it, or null when its place or time makes no sense. */
function cleanPoint(raw: unknown, now: number): TrackPoint | null {
  if (!Array.isArray(raw)) return null;
  const [t, lat, lng, ...rest] = raw;
  if (!(typeof t === 'number' && t > 1_577_836_800_000 && t < now + 86_400_000)) return null;
  if (!(typeof lat === 'number' && typeof lng === 'number' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return null;
  const others = (Array.isArray(rest[7]) ? rest[7].slice(0, 3) : []).filter(Array.isArray)
    .map((r): OtherReading => { const ta = distance(r[7]), tac = area(r[8]); return tac !== null ? [...cleanReading(r), ta, tac] : ta !== null ? [...cleanReading(r), ta] : cleanReading(r); }).filter(r => r.some(v => v !== null));
  const point: TrackPoint = [Math.round(t), Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5, ...cleanReading(rest)];
  const ta = distance(rest[8]), tac = area(rest[9]);
  if (others.length || ta !== null || tac !== null) point.push(others.length ? others : null);
  if (ta !== null || tac !== null) point.push(ta);
  if (tac !== null) point.push(tac);
  return point;
}

/** Metres from the mast; LTE measures up to 100 km. */
const distance = (v: unknown) => intIn(v, 0, 100_000);
/** TAC (up to 24 bits in 5G) or LAC; older versions of the app send none. */
const area = (v: unknown) => intIn(v, 1, 16_777_214);

function cleanReading([rat, dbm, band, cell, rsrq, snr, plmn]: unknown[]): SimReading {
  return [
    typeof rat === 'string' && RATS.has(rat) ? rat : null, intIn(dbm, -150, -20), matching(band, /^[\w .+-]{1,12}$/),
    matching(cell, /^[A-Z]{2,5}:\d{0,12}:\d{0,4}:\d{0,7}$/), intIn(rsrq, -50, 30), intIn(snr, -40, 60), matching(plmn, /^\d{5,6}$/),
  ];
}

/** The point as another SIM of the phone saw it. */
const seenBy = (p: TrackPoint, r: OtherReading): TrackPoint => [p[0], p[1], p[2], ...(r.slice(0, 7) as SimReading), ...(r[7] == null && r[8] == null ? [] : [null, r[7] ?? null, ...(r[8] == null ? [] : [r[8]])])] as TrackPoint;
/** One point for each SIM. */
export const eachSim = (p: TrackPoint): TrackPoint[] => [p, ...(p[10] ?? []).map(o => seenBy(p, o))];

/** The route as the SIM of [plmn] saw it: on a phone with two SIMs each point holds both readings. */
export function trackOfNetwork(track: TrackPoint[], plmn: string): TrackPoint[] {
  return track.map(p => {
    if (p[9] === plmn) return p;
    const other = p[10]?.find(o => o[6] === plmn);
    return seenBy(p, other ?? [null, null, null, null, null, null, plmn]);
  });
}

/** Stores the routes of one request; a route sent again replaces its earlier copy. Returns their start times. */
export function addTracks(db: DatabaseSync, userId: string, body: unknown): { stored: number[] } {
  const list = (body as { trips?: unknown })?.trips;
  if (!Array.isArray(list) || !list.length) throw new Error('Brak tras.');
  if (list.length > MAX_TRACKS_PER_UPLOAD) throw new Error(`Za dużo tras w jednym zapytaniu (maks. ${MAX_TRACKS_PER_UPLOAD}).`);
  const now = Date.now();
  const stored: number[] = [];
  const insert = db.prepare(`INSERT INTO tracks(id,userId,startedAt,endedAt,points,meters,avgDbm,cells,rats,plmns,data,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(userId,startedAt) DO UPDATE SET endedAt=excluded.endedAt, points=excluded.points, meters=excluded.meters, avgDbm=excluded.avgDbm,
      cells=excluded.cells, rats=excluded.rats, plmns=excluded.plmns, data=excluded.data, indexed=0`);
  let count = Number((db.prepare('SELECT COUNT(*) AS n FROM tracks WHERE userId=?').get(userId) as { n: number }).n);
  const exists = db.prepare('SELECT 1 FROM tracks WHERE userId=? AND startedAt=?');
  db.exec('BEGIN');
  try {
    for (const trip of list) {
      const raw = (trip as { points?: unknown })?.points;
      if (!Array.isArray(raw)) continue;
      if (raw.length > MAX_TRACK_POINTS) throw new Error(`Trasa ma za dużo punktów (maks. ${MAX_TRACK_POINTS}).`);
      const points = raw.map(p => cleanPoint(p, now)).filter((p): p is TrackPoint => p !== null).sort((a, b) => a[0] - b[0]);
      if (points.length < 2) continue;
      const startedAt = points[0][0];
      if (!exists.get(userId, startedAt)) {
        if (count >= MAX_TRACKS_PER_USER) throw new Error(`Na koncie jest już ${MAX_TRACKS_PER_USER} tras. Usuń starsze na btmap.pl.`);
        count++;
      }
      let length = 0;
      for (let i = 1; i < points.length; i++) length += metres(points[i - 1], points[i]);
      const signal = points.map(p => p[4]).filter((v): v is number => v !== null);
      insert.run(
        randomUUID(), userId, startedAt, points[points.length - 1][0], points.length, Math.round(length),
        signal.length ? Math.round(signal.reduce((a, b) => a + b, 0) / signal.length) : null,
        new Set(points.map(p => p[6]).filter(Boolean)).size,
        [...new Set(points.map(p => p[3]).filter(Boolean))].join(','), [...new Set(points.flatMap(p => [p[9], ...(p[10] ?? []).map(o => o[6])]).filter(Boolean))].join(','),
        deflateSync(JSON.stringify(points)), new Date().toISOString(),
      );
      stored.push(startedAt);
    }
    indexTracks(db);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { stored };
}

const SUMMARY = 'id,startedAt,endedAt,points,meters,avgDbm,cells,rats,plmns';
const summary = (r: Record<string, unknown>) => ({
  ...r, rats: String(r.rats || '').split(',').filter(Boolean), plmns: String(r.plmns || '').split(',').filter(Boolean),
});

export const listTracks = (db: DatabaseSync, userId: string) =>
  (db.prepare(`SELECT ${SUMMARY} FROM tracks WHERE userId=? ORDER BY startedAt DESC LIMIT ${MAX_TRACKS_PER_USER}`).all(userId) as Array<Record<string, unknown>>).map(summary);

export function getTrack(db: DatabaseSync, userId: string, id: string) {
  const row = db.prepare(`SELECT ${SUMMARY},data FROM tracks WHERE id=? AND userId=?`).get(id, userId) as (Record<string, unknown> & { data: Uint8Array }) | undefined;
  if (!row) return null;
  const { data, ...rest } = row;
  return { ...summary(rest), track: JSON.parse(inflateSync(data).toString('utf8')) as TrackPoint[] };
}

/** The owner's routes, newest first, up to about [maxPoints] points in all. */
export function* recentTracks(db: DatabaseSync, userId: string, maxPoints = 100_000): Generator<TrackPoint[]> {
  let left = maxPoints;
  for (const row of db.prepare('SELECT points,data FROM tracks WHERE userId=? ORDER BY startedAt DESC').iterate(userId) as Iterable<{ points: number; data: Uint8Array }>) {
    if ((left -= row.points) < 0) return;
    yield JSON.parse(inflateSync(row.data).toString('utf8')) as TrackPoint[];
  }
}

export const deleteTrack = (db: DatabaseSync, userId: string, id: string) => Number(db.prepare('DELETE FROM tracks WHERE id=? AND userId=?').run(id, userId).changes);
export const deleteAllTracks = (db: DatabaseSync, userId: string) => Number(db.prepare('DELETE FROM tracks WHERE userId=?').run(userId).changes);

/** Adds accepted coverage measurements to a listed user's monthly count: a number only, no places. */
export function countCoverage(db: DatabaseSync, userId: string, samples: number) {
  if (samples > 0) db.prepare(`INSERT INTO coverage_contributions(userId,month,samples) VALUES(?,?,?)
    ON CONFLICT(userId,month) DO UPDATE SET samples=samples+excluded.samples`).run(userId, new Date().toISOString().slice(0, 7), samples);
}

/**
 * Most active contributors. Routes and coverage list only users who turned the ranking on;
 * stations count approved ones, whose author is already shown publicly in the station's history.
 */
export function contributors(db: DatabaseSync, period: 'month' | 'all') {
  const month = new Date().toISOString().slice(0, 7);
  const since = period === 'month' ? `${month}-01T00:00:00.000Z` : '';
  const listed = "u.inRanking=1 AND COALESCE(u.role,'USER')<>'BLOCKED'";
  const rows = (sql: string, ...args: Array<string | number>) => db.prepare(sql).all(...args) as Array<Record<string, string | number>>;
  return {
    period, month,
    routes: rows(`SELECT u.nick, u.avatar, SUM(t.meters) AS meters, COUNT(*) AS routes, SUM(t.points) AS points FROM tracks t JOIN users u ON u.id=t.userId
      WHERE ${listed} AND t.startedAt>=? GROUP BY u.id ORDER BY meters DESC, u.nick LIMIT 20`, since ? Date.parse(since) : 0),
    coverage: rows(`SELECT u.nick, u.avatar, SUM(c.samples) AS samples FROM coverage_contributions c JOIN users u ON u.id=c.userId
      WHERE ${listed} AND c.month>=? GROUP BY u.id ORDER BY samples DESC, u.nick LIMIT 20`, period === 'month' ? month : ''),
    stations: rows(`SELECT u.nick, u.avatar, COUNT(*) AS stations FROM towers t JOIN users u ON u.nick=t.addedBy
      WHERE t.source='BTMAP' AND t.status='APPROVED' AND COALESCE(u.role,'USER')<>'BLOCKED' AND COALESCE(t.createdAt,'')>=?
      GROUP BY u.id ORDER BY stations DESC, u.nick LIMIT 20`, since),
  };
}
