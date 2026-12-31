import type { DatabaseSync } from 'node:sqlite';
import { countryAt, countryByMcc, networksOf, operatorByMnc, type Country } from '../shared/countries.ts';
import { eachSim, type TrackPoint } from './tracks.ts';

/**
 * Which station each cell of a route belongs to: a station of the UKE registry in Poland, one of
 * the BTMap database elsewhere. UKE publishes no eNB numbers, so there are two levels:
 *  - exact: the number says it (see [sharedMast] for Orange and T-Mobile). Plus names its stations
 *    after the eNB (BT24102), other networks need a link or a BTMap station with that eNB;
 *  - likely: the station nearest to where the signal was strongest, with every band that was seen,
 *    clearly nearer than the next one. On 113 cells of real routes with a known station 62 of 63 were
 *    right.
 * When another station is nearly as near (half of those were wrong), the cell gets no station.
 */
export type MatchKind = 'exact' | 'likely';
export interface CellStation {
  kind: MatchKind; id: string; stationId: string | null; address: string; lat: number; lng: number; source: 'UKE' | 'BTMAP';
  /** The other N! operator, when the mast is registered as its station. */
  host?: string;
}
export interface TrackStations {
  country: string | null;
  /** Networks to choose from, and the one the cells were matched with. */
  operators: string[]; operator: string | null;
  /** The route was recorded without its network; the operator comes from cell numbers or the user. */
  networkUnknown: boolean;
  stations: Record<string, CellStation>;
}

const EXACT_KM = 35, NEAR_KM = 12, CLEAR = 1.5;
const rad = Math.PI / 180;
const km = (aLat: number, aLng: number, bLat: number, bLng: number) =>
  6371 * Math.hypot((bLng - aLng) * rad * Math.cos(((aLat + bLat) / 2) * rad), (bLat - aLat) * rad);

type Row = { id: string; stationId: string | null; address: string | null; lat: number; lng: number; operators: string; source: 'UKE' | 'BTMAP' };
type Op = { name?: string; stationIds?: string[]; bands?: Array<{ tech?: string; band?: unknown; nodeId?: unknown }> };
/** One eNB / gNB (or a single cell without a number), with where it was heard best. */
interface Node { keys: string[]; tech: 'LTE' | '5G' | 'UMTS' | 'GSM'; ids: number[]; bands: Set<string>; lat: number; lng: number }

/**
 * Orange and T-Mobile share one radio network (NetWorkS!): both transmit from each mast under one
 * eNB, but UKE lists the mast only as a station of the operator that runs it. The eNB is a digit and
 * the five-digit NetWorkS! number of the mast. An odd digit means T-Mobile runs it, an even one
 * Orange (true for 12,900 of 12,910 eNBs in Poland, compared in December 2026). Orange's newer
 * stations carry the NetWorkS! number in UKE as well: eNB 281993 is Orange 81993.
 */
export function sharedMast(operator: string, tech: string, enb: number | undefined): { host: 'Orange' | 'T-Mobile'; number: number } | null {
  if ((operator !== 'Orange' && operator !== 'T-Mobile') || tech !== 'LTE' || !enb || enb < 100_000 || enb > 999_999) return null;
  return { host: Math.floor(enb / 100_000) % 2 ? 'T-Mobile' : 'Orange', number: enb % 100_000 };
}
/** Orange's own numbers end below this; higher ones are NetWorkS! numbers, which name exactly one eNB. */
const NETWORKS_FROM = 20_000;
const digits = (id: string | null) => (id && /^\d+$/.test(id) ? Number(id) : null);

const TECH: Record<string, Node['tech']> = { LTE: 'LTE', NR: '5G', WCDMA: 'UMTS', GSM: 'GSM' };
/** "1800 (b3)" and "1800" are one band; the C-band is listed as 3500 or 3600. */
const band = (v: unknown) => { const mhz = Number(String(v ?? '').match(/\d{3,4}/)?.[0]); return mhz >= 3300 && mhz <= 3800 ? 'C' : mhz ? String(mhz) : ''; };
const parse = (raw: string): Op[] => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

/** [history]: the same cells on the user's other routes, which often passed closer to the mast. */
function nodesOf(track: TrackPoint[], history: TrackPoint[] = []): Node[] {
  const groups = new Map<string, { keys: Set<string>; tech: Node['tech']; ids: number[]; bands: Set<string>; points: TrackPoint[] }>();
  for (const p of track) {
    if (!p[6]) continue;
    const [rat, cid] = p[6].split(':');
    const tech = TECH[rat];
    if (!tech) continue;
    const n = Number(cid);
    // gNB numbers are 22–32 bits long: every split used by the networks is tried.
    const ids = !cid || !n ? [] : tech === 'LTE' ? [Math.floor(n / 256)] : tech === '5G' ? [Math.floor(n / 4096), Math.floor(n / 256), Math.floor(n / 16384)] : [];
    const key = ids.length ? `${tech}|${ids.join('/')}` : p[6];
    const g = groups.get(key) ?? { keys: new Set<string>(), tech, ids, bands: new Set<string>(), points: [] };
    g.keys.add(p[6]); if (band(p[5])) g.bands.add(band(p[5])); g.points.push(p);
    groups.set(key, g);
  }
  for (const p of history) {
    // Only cells with a number: a PCI alone repeats from town to town.
    const [rat, cid] = p[6]!.split(':');
    const g = rat === 'LTE' && cid ? groups.get(`LTE|${Math.floor(Number(cid) / 256)}`) : undefined;
    if (g) { g.points.push(p); if (band(p[5])) g.bands.add(band(p[5])); }
  }
  return [...groups.values()].map(g => {
    const best = Math.max(...g.points.map(p => p[4] ?? -200));
    const strong = g.points.filter(p => (p[4] ?? -200) >= best - 4);
    return {
      keys: [...g.keys], tech: g.tech, ids: g.ids, bands: g.bands,
      lat: strong.reduce((s, p) => s + p[1], 0) / strong.length, lng: strong.reduce((s, p) => s + p[2], 0) / strong.length,
    };
  });
}

export function trackOperators(track: TrackPoint[]): string[] {
  return [...new Set(track.map(p => p[9]).filter((v): v is string => !!v))].map(plmn => {
    const country = countryByMcc(Number(plmn.slice(0, 3)));
    return country ? operatorByMnc(country, Number(plmn.slice(3))) : 'Inne';
  }).filter(name => name !== 'Inne');
}

/** Stations of [country] around the route, only those of [operator]. */
function around(db: DatabaseSync, country: Country, operator: string, track: TrackPoint[]): Row[] {
  let south = 90, north = -90, west = 180, east = -180;
  for (const p of track) { south = Math.min(south, p[1]); north = Math.max(north, p[1]); west = Math.min(west, p[2]); east = Math.max(east, p[2]); }
  const dLat = EXACT_KM / 111, dLng = dLat / Math.max(0.2, Math.cos(((south + north) / 2) * rad));
  return db.prepare(`SELECT id, stationId, address, lat, lng, operators, CASE WHEN source='UKE' THEN 'UKE' ELSE 'BTMAP' END AS source FROM towers
    WHERE status='APPROVED' AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? AND instr(operators, ?) > 0 ${country.registry ? '' : "AND source<>'UKE'"}`)
    .all(south - dLat, north + dLat, west - dLng, east + dLng, `"name":${JSON.stringify(operator)}`) as unknown as Row[];
}

/** The stations of one operator around the route, found by number. */
function stationIndex(db: DatabaseSync, country: Country, operator: string, track: TrackPoint[]) {
  const rows = around(db, country, operator, track);
  const byId = new Map(rows.map(r => [r.id, r]));
  const byStation = new Map<string, Row[]>(), byNode = new Map<string, Row[]>();
  const add = (map: Map<string, Row[]>, key: string, row: Row) => { const list = map.get(key); if (list) { if (!list.includes(row)) list.push(row); } else map.set(key, [row]); };
  const parsed = new Map<Row, Op | undefined>();
  const opOf = (r: Row) => { if (!parsed.has(r)) parsed.set(r, parse(r.operators).find(o => o?.name === operator)); return parsed.get(r); };
  const addStation = (id: string, r: Row) => { add(byStation, id, r); const n = digits(id); if (n !== null) add(byStation, `#${n}`, r); };
  for (const r of rows) {
    if (r.source === 'BTMAP') {
      for (const b of opOf(r)?.bands ?? []) if (b?.nodeId) add(byNode, `${b.tech === 'NR' ? '5G' : b.tech}|${Number(b.nodeId)}`, r);
    } else {
      // Read without parsing: a long route has thousands of registry stations around it.
      if (r.stationId) addStation(r.stationId, r);
      for (const m of r.operators.matchAll(/"stationIds":\[([^\]]*)\]/g)) for (const id of m[1].matchAll(/"([^"]+)"/g)) addStation(id[1], r);
    }
  }
  const links = new Map((db.prepare('SELECT tech,nodeId,stationId,towerId FROM node_links WHERE operator=?').all(operator) as Array<{ tech: string; nodeId: number; stationId: string | null; towerId: string }>)
    .map(l => [`${l.tech}|${l.nodeId}`, l]));
  /** Stations a community link or BTMap says have this number. */
  const known = (tech: string, id: number): Array<Row | undefined> => {
    const link = links.get(`${tech}|${id}`);
    return [...(link ? [byId.get(link.towerId), ...(link.stationId ? byStation.get(link.stationId) ?? [] : [])] : []), ...(byNode.get(`${tech}|${id}`) ?? [])];
  };
  return { rows, byStation, opOf, known };
}

type Found = { r: Row; host?: string };
function matcher(db: DatabaseSync, country: Country, operator: string, track: TrackPoint[]) {
  const indexes = new Map<string, ReturnType<typeof stationIndex>>();
  const index = (name: string) => { if (!indexes.has(name)) indexes.set(name, stationIndex(db, country, name, track)); return indexes.get(name)!; };
  const mastOf = (n: Node) => (country.code === 'PL' ? sharedMast(operator, n.tech, n.ids[0]) : null);
  const nearest = (list: Array<Row | undefined>, n: Node, max: number) => list.filter((r): r is Row => !!r)
    .map(r => ({ r, d: km(n.lat, n.lng, r.lat, r.lng) })).filter(c => c.d <= max)
    // In Poland the registry entry is preferred over a community station at the same place.
    .sort((a, b) => (country.registry ? Number(b.r.source === 'UKE') - Number(a.r.source === 'UKE') : 0) || a.d - b.d);
  const exact = (n: Node): Found | null => {
    const mast = mastOf(n);
    // One eNB serves both N! operators, so what is known about it for either holds for the other.
    for (const name of mast ? [mast.host, mast.host === 'Orange' ? 'T-Mobile' : 'Orange'] : [operator]) {
      const of = index(name);
      for (const id of n.ids) {
        const found = nearest([
          ...(name === 'Plus' && n.tech === 'LTE' ? of.byStation.get(`BT${id}`) ?? [] : []),
          ...(mast && name === mast.host ? (of.byStation.get(`#${mast.number}`) ?? []).filter(r => r.source === 'UKE') : []),
          ...of.known(n.tech, id),
        ], n, EXACT_KM)[0];
        if (found) return { r: found.r, host: name === operator ? undefined : name };
      }
    }
    return null;
  };
  /** The nearest free mast with the seen bands; [clear] when no other is nearly as near. */
  const byPlace = (n: Node, taken: (r: Row) => boolean): Found & { clear: boolean; d: number } | null => {
    // A community database is not complete, so abroad the nearest station says nothing.
    if (!country.registry) return null;
    const mast = mastOf(n), name = mast?.host ?? operator, of = index(name);
    const near = of.rows.filter(r => r.source === 'UKE'
      // A station with a NetWorkS! number belongs to that eNB, and this is another one.
      && !(mast?.host === 'Orange' && (digits(r.stationId) ?? 0) >= NETWORKS_FROM))
      .map(r => ({ r, d: km(n.lat, n.lng, r.lat, r.lng) }))
      .filter(c => c.d <= NEAR_KM).sort((a, b) => a.d - b.d);
    const fits = (r: Row) => {
      const bands = (of.opOf(r)?.bands ?? []).filter(b => (b?.tech === 'NR' ? '5G' : b?.tech) === n.tech).map(b => band(b.band));
      return [...n.bands].every(b => bands.includes(b)) && bands.length > 0;
    };
    const best: typeof near = [];
    for (const c of near) if (!taken(c.r) && fits(c.r) && !best.some(b => km(b.r.lat, b.r.lng, c.r.lat, c.r.lng) < 0.05) && best.push(c) === 2) break;
    if (!best.length) return null;
    const clear = best.length === 1 || best[1].d >= CLEAR * Math.max(best[0].d, 0.05);
    return { r: best[0].r, d: best[0].d, clear, host: name === operator ? undefined : name };
  };
  return { exact, byPlace };
}

/** Points of the user's other routes on the cells of this one, on the same network. */
function sameCells(track: TrackPoint[], others: Iterable<TrackPoint[]>): TrackPoint[] {
  const enb = (cell: string | null) => (cell?.startsWith('LTE:') ? Math.floor(Number(cell.split(':')[1]) / 256) || null : null);
  const network = new Map<number, string | null>();
  for (const p of track) { const id = enb(p[6]); if (id) network.set(id, p[9] ?? network.get(id) ?? null); }
  const found: TrackPoint[] = [];
  if (!network.size) return found;
  const take = (p: TrackPoint) => {
    const id = enb(p[6]);
    if (!id || !network.has(id)) return;
    const own = network.get(id);
    if (own ? p[9] === own : true) found.push(p);
  };
  for (const other of others) for (const p of other) eachSim(p).forEach(take);
  return found;
}

/**
 * Matches the cells of a route (of one network) to stations. [chosen] is the user's operator, if
 * any; [others] are the same user's other routes, to know better where each cell is strongest.
 * [byNumberOnly] leaves out the stations that only fit by place, which takes most of the time.
 */
export function matchTrackStations(db: DatabaseSync, track: TrackPoint[], chosen?: string, others: Iterable<TrackPoint[]> = [], byNumberOnly = false): TrackStations {
  const middle = track[Math.floor(track.length / 2)];
  const recorded = trackOperators(track);
  const plmn = track.find(p => p[9])?.[9];
  const country = countryAt(middle[1], middle[2]) ?? (plmn ? countryByMcc(Number(plmn.slice(0, 3))) : null);
  const result: TrackStations = { country: country?.code ?? null, operators: [], operator: null, networkUnknown: !recorded.length, stations: {} };
  if (!country) return result;
  const history = sameCells(track, others);
  const networks = networksOf(country).map(n => n.name).filter((n, i, all) => all.indexOf(n) === i);
  result.operators = recorded.length ? recorded : networks;
  let operator: string | null = chosen && result.operators.includes(chosen) ? chosen : recorded[0] ?? null;
  if (!operator) {
    // Routes recorded before the app kept the network: the one whose stations have these numbers.
    const numbered = nodesOf(track).filter(n => n.ids.length);
    const votes = networks.map(name => { const m = matcher(db, country, name, track); return { name, hits: numbered.filter(n => m.exact(n)).length }; }).sort((a, b) => b.hits - a.hits);
    if (votes[0]?.hits && votes[0].hits * 2 >= numbered.length) operator = votes[0].name;
    // Orange and T-Mobile have the same eNBs, so between them only a later route on these cells can tell.
    const lte = numbered.filter(n => n.tech === 'LTE');
    const shared = country.code === 'PL' && lte.length > 0 && lte.filter(n => sharedMast('Orange', 'LTE', n.ids[0])).length * 2 > lte.length;
    if (shared || !operator) operator = trackOperators(history).find(name => !shared || name === 'Orange' || name === 'T-Mobile') ?? null;
  }
  result.operator = operator;
  if (!operator || !networks.includes(operator)) return result;
  const match = matcher(db, country, operator, track);
  const put = (n: Node, { r, host, kind }: Found & { kind: MatchKind }) => {
    const { id, stationId, address, lat, lng, source } = r;
    for (const key of n.keys) result.stations[key] = { kind, id, stationId, address: address ?? '', lat, lng, source, ...(host ? { host } : {}) };
  };
  // A mast has one eNB, now and then two: once a cell is matched, the mast is no longer free for
  // the others. Numbers go first, then the nearest pairs.
  const owner = new Set<string>();
  const place = (r: Row): string => `${r.lat.toFixed(3)}|${r.lng.toFixed(3)}`;
  const waiting: Node[] = [];
  for (const n of nodesOf(track, history)) {
    const sure = match.exact(n);
    if (sure) { put(n, { ...sure, kind: 'exact' }); if (n.ids.length) owner.add(place(sure.r)); } else waiting.push(n);
  }
  if (byNumberOnly) return result;
  const numbered = waiting.filter(n => n.tech === 'LTE' && n.ids.length);
  for (const n of waiting) if (!numbered.includes(n)) { const found = match.byPlace(n, () => false); if (found?.clear) put(n, { ...found, kind: 'likely' }); }
  const best = new Map(numbered.map(n => [n, match.byPlace(n, r => owner.has(place(r)))]));
  while (best.size) {
    const [n, found] = [...best].reduce((a, b) => ((b[1]?.d ?? Infinity) < (a[1]?.d ?? Infinity) ? b : a));
    best.delete(n);
    if (!found) continue;
    if (found.clear) put(n, { ...found, kind: 'likely' });
    owner.add(place(found.r));
    for (const [other, f] of best) if (f && place(f.r) === place(found.r)) best.set(other, match.byPlace(other, r => owner.has(place(r))));
  }
  return result;
}

const PLAY = '26006';
/** How many cells one station number covers in the number [n] of a 4G or 5G cell. */
export const cellPart = (rat: string, n: number, plmn: string | null) => (rat === 'NR' && n >= 2 ** 24 && plmn !== PLAY ? 4096 : 256);
/**
 * The number of the station a cell belongs to, and of the cell in it; null for 2G and 3G, whose
 * numbers do not name the mast. 5G: cell parts of 8 bits up to 2^24 and always at Play, else 12.
 */
function stationNumber(cell: string | null, plmn: string | null): { node: string; local: number } | null {
  const [rat, cid] = (cell ?? '').split(':');
  const n = Number(cid);
  if (!n || (rat !== 'LTE' && rat !== 'NR')) return null;
  const size = cellPart(rat, n, plmn);
  return { node: `${rat}:${Math.floor(n / size)}`, local: n % size };
}

/** Where a cell of the station was heard: [lat, lng, dBm, cell, distance in metres or null, PCI or null]. */
export type HeardAt = [number, number, number, number, number | null, number | null];
/** Where the phone used other stations of the same network instead, one per ~150 m: [lat, lng, dBm]. */
export type ElsewhereAt = [number, number, number];
const ELSEWHERE_NEAR = 0.06, ELSEWHERE_STEP = 0.0015;

/** What the user's routes say about one station: all of its cells, and the places around where it was not the one in use. */
export function heardAt(routes: Iterable<TrackPoint[]>, cell: string, plmn: string | null): { points: HeardAt[]; elsewhere: ElsewhereAt[] } {
  const wanted = stationNumber(cell, plmn)?.node, rat = cell.split(':')[0];
  const points: HeardAt[] = [];
  if (!wanted) return { points, elsewhere: [] };
  const other = new Map<string, { lat: number; lng: number; dbm: number; n: number }>();
  for (const route of routes) for (const point of route) for (const p of eachSim(point)) {
    if (p[4] === null || (p[9] ?? null) !== plmn) continue;
    const at = stationNumber(p[6], plmn);
    if (!at) continue;
    if (at.node === wanted) { const pci = p[6]!.split(':')[2]; points.push([p[1], p[2], p[4], at.local, p[11] ?? null, pci ? Number(pci) : null]); continue; }
    if (!at.node.startsWith(`${rat}:`)) continue;
    const key = `${Math.round(p[1] / ELSEWHERE_STEP)}|${Math.round(p[2] / ELSEWHERE_STEP)}`, s = other.get(key);
    if (s) { s.lat += p[1]; s.lng += p[2]; s.dbm += p[4]; s.n++; } else other.set(key, { lat: p[1], lng: p[2], dbm: p[4], n: 1 });
  }
  const range = (i: 0 | 1) => points.reduce(([low, high], p) => [Math.min(low, p[i]), Math.max(high, p[i])], [Infinity, -Infinity]);
  const [south, north] = range(0), [west, east] = range(1);
  const round = (v: number, digits: number) => Number(v.toFixed(digits));
  const elsewhere = [...other.values()].map((s): ElsewhereAt => [round(s.lat / s.n, 5), round(s.lng / s.n, 5), Math.round(s.dbm / s.n)])
    .filter(([lat, lng]) => lat > south - ELSEWHERE_NEAR && lat < north + ELSEWHERE_NEAR && lng > west - ELSEWHERE_NEAR && lng < east + ELSEWHERE_NEAR);
  return { points, elsewhere };
}
