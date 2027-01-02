import type { DatabaseSync } from 'node:sqlite';
import { inflateSync } from 'node:zlib';
import { COUNTRIES, countryAt, countryByMcc, operatorByMnc, type CountryCode } from '../shared/countries.ts';
import { NEAR, type HeardAt, type RouteCell, type RouteStation, type RouteStations } from '../shared/routeStations.ts';
import { bandOfChannel } from '../shared/radioBands.ts';
import { stationNumber } from './cellNumbers.ts';
import { eachSim, type TrackPoint } from './tracks.ts';

/**
 * Stations the user's own phone used on their routes and BTMap does not have yet. They are given to
 * the owner of the routes only, whose browser estimates where each one stands (shared/locate.ts).
 *
 * Only 4G stations, whose number (eNB) is certain, and only where no registry lists the stations with
 * their coordinates: in Poland UKE does, so there is nothing to estimate.
 */
/** Fewer readings than this never give a place. */
export const MIN_READINGS = 3;
/** The newest routes are read up to this many points, and of the stations on them those heard most often are given. */
const LIMITS = { stations: 200, points: 150_000 };
/** Squares the readings are averaged in, degrees: about 30 m and 150 m. */
const FINE = 0.0003, COARSE = 0.0015;

export const networkOf = (plmn: string) => {
  const country = countryByMcc(Number(plmn.slice(0, 3))), operator = country && operatorByMnc(country, Number(plmn.slice(3)));
  return country && operator && !country.registry ? { country, operator } : null;
};
const mostFrequent = <T>(counts: Map<T, number>): T | null => [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const count = <T>(counts: Map<T, number>, value: T) => { counts.set(value, (counts.get(value) ?? 0) + 1); };

/** "operator|eNB" of the 4G stations a list of operators or a submission names. */
function numbersOf(operator: unknown, stationIds: unknown[], cells: unknown): string[] {
  const nodes = (Array.isArray(cells) ? cells : []).filter(c => String(c?.tech).toUpperCase() === 'LTE' && Number(c?.nodeId)).map(c => Number(c.nodeId));
  // BTMap names a station after its eNB (BT_UA_73310), also when it has no cells yet.
  for (const id of stationIds) { const n = String(id ?? '').match(/^BT_[A-Z]{2}_(\d+)$/)?.[1]; if (n) nodes.push(Number(n)); }
  return nodes.map(n => `${operator}|${n}`);
}
/** Stations there is no need to add: in BTMap, linked to a station there, or sent by this user (null: by anybody) and waiting. */
export function knownStations(db: DatabaseSync, userId: string | null): Set<string> {
  const known = new Set<string>(), parse = (v: unknown) => { try { return JSON.parse(String(v || 'null')); } catch { return null; } };
  for (const row of db.prepare("SELECT stationId, operators FROM towers WHERE status='APPROVED' AND source<>'UKE'").all() as Array<{ stationId: string | null; operators: string }>) {
    for (const op of parse(row.operators) ?? []) for (const key of numbersOf(op?.name, [row.stationId, ...(op?.stationIds ?? [])], op?.bands)) known.add(key);
  }
  for (const l of db.prepare("SELECT operator, nodeId FROM node_links WHERE tech='LTE'").all() as Array<{ operator: string; nodeId: number }>) known.add(`${l.operator}|${l.nodeId}`);
  for (const q of db.prepare(`SELECT data FROM queue WHERE type='NEW_STATION' AND status='PENDING' ${userId === null ? '' : 'AND userId=?'}`).all(...(userId === null ? [] : [userId])) as Array<{ data: string }>) {
    const d = parse(q.data);
    for (const key of numbersOf(d?.operator, [d?.stationId], d?.cells)) known.add(key);
  }
  return known;
}

interface Found { plmn: string; node: number; operator: string; country: CountryCode; routes: number }
interface Gathered { tacs: Map<number, number>; cells: Map<number, { radio: Map<string, number>; band: string | null; dbm: number }>; squares: Map<string, { lat: number; lng: number; dbm: number; n: number; ta: number[]; cell: number; pci: number | null }> }

/** [only] asks for one station ("25503|73310"), also when BTMap has it. */
export function routeStations(db: DatabaseSync, userId: string, only?: string, limits = LIMITS): RouteStations {
  const empty: RouteStations = { items: [], others: {} };
  const rows = db.prepare(`SELECT plmn, node, COUNT(*) AS routes, SUM(points) AS readings FROM track_nodes WHERE userId=? AND node LIKE 'LTE:%'
    GROUP BY plmn, node HAVING readings>=? ORDER BY readings DESC`).all(userId, MIN_READINGS) as Array<{ plmn: string; node: string; routes: number }>;
  let wanted = rows.flatMap((r): Found[] => {
    const network = networkOf(r.plmn), node = Number(r.node.slice(4));
    return network && (!only || only === `${r.plmn}|${node}`) ? [{ plmn: r.plmn, node, operator: network.operator, country: network.country.code as CountryCode, routes: r.routes }] : [];
  });
  // Nearly every route is Polish: nothing more to read then.
  if (!wanted.length) return empty;
  if (!only) { const known = knownStations(db, userId); wanted = wanted.filter(w => !known.has(`${w.operator}|${w.node}`)); }
  if (!wanted.length) return empty;

  const byKey = new Map<string, Gathered>(wanted.map(w => [`${w.plmn}|${w.node}`, { tacs: new Map(), cells: new Map(), squares: new Map() }]));
  const networks = new Set(wanted.map(w => w.plmn)), others = new Map<string, { plmn: string; node: number; lat: number; lng: number; dbm: number; n: number }>();
  const tracks = db.prepare(`SELECT points, data FROM tracks WHERE userId=? AND id IN (SELECT trackId FROM track_nodes WHERE userId=? AND plmn IN (${[...networks].map(() => '?').join(',')})) ORDER BY startedAt DESC`);
  let left = limits.points;
  for (const row of tracks.iterate(userId, userId, ...networks) as Iterable<{ points: number; data: Uint8Array }>) {
    if ((left -= row.points) < 0) break;
    for (const point of JSON.parse(inflateSync(row.data).toString('utf8')) as TrackPoint[]) for (const p of eachSim(point)) {
      const plmn = p[9], at = plmn && networks.has(plmn) && p[3] === 'LTE' && p[4] !== null ? stationNumber(p[6], plmn) : null;
      if (!at || !plmn) continue;
      const node = Number(at.node.slice(4)), dbm = p[4]!, station = byKey.get(`${plmn}|${node}`);
      const wide = `${plmn}|${node}|${Math.round(p[1] / COARSE)}|${Math.round(p[2] / COARSE)}`, o = others.get(wide);
      if (o) { o.lat += p[1]; o.lng += p[2]; o.dbm += dbm; o.n++; } else others.set(wide, { plmn, node, lat: p[1], lng: p[2], dbm, n: 1 });
      if (!station) continue;
      const [, , pci, channel] = p[6]!.split(':');
      let cell = station.cells.get(at.local);
      if (!cell) station.cells.set(at.local, (cell = { radio: new Map(), band: null, dbm }));
      cell.dbm = Math.max(cell.dbm, dbm); cell.band ??= p[5];
      // Phones mix numbers up while they change cells: the pair read most often counts.
      if (pci || channel) count(cell.radio, `${pci}:${channel}`);
      if (p[12]) count(station.tacs, p[12]);
      const fine = `${at.local}|${Math.round(p[1] / FINE)}|${Math.round(p[2] / FINE)}`, s = station.squares.get(fine) ?? { lat: 0, lng: 0, dbm: 0, n: 0, ta: [], cell: at.local, pci: null };
      s.lat += p[1]; s.lng += p[2]; s.dbm += dbm; s.n++; if (p[11] != null) s.ta.push(p[11]);
      station.squares.set(fine, s);
    }
  }

  const round = (v: number) => Number(v.toFixed(5));
  const items = wanted.flatMap((w): RouteStation[] => {
    const g = byKey.get(`${w.plmn}|${w.node}`)!;
    if (!g.squares.size) return [];
    const cells = [...g.cells].map(([cell, c]): RouteCell => {
      const [pci, earfcn] = (mostFrequent(c.radio) ?? ':').split(':').map(v => (v === '' ? null : Number(v)));
      return { cell, pci, earfcn, band: bandOfChannel('LTE', earfcn)?.label ?? c.band, dbm: c.dbm };
    }).sort((a, b) => a.cell - b.cell);
    const pciOf = new Map(cells.map(c => [c.cell, c.pci]));
    const points = [...g.squares.values()].map((s): HeardAt => [round(s.lat / s.n), round(s.lng / s.n), Math.round(s.dbm / s.n), s.cell, s.ta.length ? s.ta.sort((a, b) => a - b)[s.ta.length >> 1] : null, pciOf.get(s.cell) ?? null]);
    // A foreign network heard from Poland, by the border, is still a foreign station; its place is checked in the browser.
    return [{ ...w, tac: mostFrequent(g.tacs), cells, points }];
  }).slice(0, limits.stations);
  const boxes = items.map(i => ({ plmn: i.plmn, south: Math.min(...i.points.map(p => p[0])), north: Math.max(...i.points.map(p => p[0])), west: Math.min(...i.points.map(p => p[1])), east: Math.max(...i.points.map(p => p[1])) }));
  const near: RouteStations['others'] = {};
  for (const o of others.values()) {
    const lat = o.lat / o.n, lng = o.lng / o.n;
    if (boxes.some(b => b.plmn === o.plmn && lat > b.south - NEAR && lat < b.north + NEAR && lng > b.west - NEAR && lng < b.east + NEAR)) (near[o.plmn] ??= []).push([round(lat), round(lng), Math.round(o.dbm / o.n), o.node]);
  }
  return { items, others: near };
}

/** New stations waiting for a decision, as the map shows stations: the user's own, or everybody's for the administration. */
export function waitingStations(db: DatabaseSync, user: { id: unknown; role?: unknown }, seesAll: boolean) {
  const rows = db.prepare(`SELECT id, data, userNick, userId, createdAt FROM queue WHERE type='NEW_STATION' AND status='PENDING' ${seesAll ? '' : 'AND userId=?'} ORDER BY createdAt DESC LIMIT 500`)
    .all(...(seesAll ? [] : [String(user.id)])) as Array<{ id: string; data: string; userNick: string; userId: string | null; createdAt: string }>;
  return rows.flatMap(row => {
    const d = JSON.parse(row.data) as Record<string, any>, lat = Number(d.lat), lng = Number(d.lng);
    // A change of a station that is on the map already is not a second station.
    if (d.sourceTowerId || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    const country = countryAt(lat, lng) ?? COUNTRIES.PL;
    return [{
      id: `waiting:${row.id}`, source: 'SUBMISSION', stationId: d.stationId || undefined, address: d.address || '', province: d.province || '', lat, lng, country: country.code,
      mastType: d.mastType && d.mastType !== 'Nieznany' ? d.mastType : undefined, height: d.height || undefined, notes: d.notes || undefined, createdAt: row.createdAt,
      azimuths: Array.isArray(d.azimuths) ? d.azimuths : [], azimuthsSource: 'station',
      operators: [{ name: d.operator, stationIds: d.stationId ? [d.stationId] : [], bands: (Array.isArray(d.cells) ? d.cells : []).map((c: Record<string, unknown>) => ({ ...c, azimuth: c.azimuth === '' || c.azimuth == null ? undefined : Number(c.azimuth) })) }],
      waiting: { nick: row.userNick, mine: row.userId === String(user.id), photos: (Array.isArray(d.photos) ? d.photos : []).map((p: { url: string; caption?: string | null }) => ({ url: p.url, caption: p.caption ?? null })) },
    }];
  });
}
