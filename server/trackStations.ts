import type { DatabaseSync } from 'node:sqlite';
import { countryAt, countryByMcc, networksOf, operatorByMnc, type Country } from '../shared/countries.ts';
import type { TrackPoint } from './tracks.ts';

/**
 * Which station each cell of a route belongs to: a station of the UKE registry in Poland, one of
 * the BTMap database elsewhere. UKE publishes no eNB numbers, so there are three levels:
 *  - exact: the number says it. Plus names its stations after the eNB (BT24102), other networks
 *    need a link or a BTMap station with that eNB;
 *  - likely: the station nearest to where the signal was strongest, with every band that was seen,
 *    at least twice as near as the next one. Checked on Plus, where the truth is known: 12 of 13;
 *  - guess: the same, but another station is nearly as near (right in about 4 of 10 cases).
 */
export type MatchKind = 'exact' | 'likely' | 'guess';
export interface CellStation { kind: MatchKind; id: string; stationId: string | null; address: string; lat: number; lng: number; source: 'UKE' | 'BTMAP' }
export interface TrackStations {
  country: string | null;
  /** Networks to choose from, and the one the cells were matched with. */
  operators: string[]; operator: string | null;
  /** The route was recorded without its network; the operator comes from cell numbers or the user. */
  networkUnknown: boolean;
  stations: Record<string, CellStation>;
}

const EXACT_KM = 35, NEAR_KM = 12, GUESS_ABROAD_KM = 4, CLEAR = 2;
const rad = Math.PI / 180;
const km = (aLat: number, aLng: number, bLat: number, bLng: number) =>
  6371 * Math.hypot((bLng - aLng) * rad * Math.cos(((aLat + bLat) / 2) * rad), (bLat - aLat) * rad);

type Row = { id: string; stationId: string | null; address: string | null; lat: number; lng: number; operators: string; source: 'UKE' | 'BTMAP' };
type Op = { name?: string; stationIds?: string[]; bands?: Array<{ tech?: string; band?: unknown; nodeId?: unknown }> };
/** One eNB / gNB (or a single cell without a number), with where it was heard best. */
interface Node { keys: string[]; tech: 'LTE' | '5G' | 'UMTS' | 'GSM'; ids: number[]; bands: Set<string>; lat: number; lng: number }

const TECH: Record<string, Node['tech']> = { LTE: 'LTE', NR: '5G', WCDMA: 'UMTS', GSM: 'GSM' };
/** "1800 (b3)" and "1800" are one band; the C-band is listed as 3500 or 3600. */
const band = (v: unknown) => { const mhz = Number(String(v ?? '').match(/\d{3,4}/)?.[0]); return mhz >= 3300 && mhz <= 3800 ? 'C' : mhz ? String(mhz) : ''; };
const parse = (raw: string): Op[] => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

function nodesOf(track: TrackPoint[]): Node[] {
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

function matcher(db: DatabaseSync, country: Country, operator: string, track: TrackPoint[]) {
  const rows = around(db, country, operator, track);
  const byId = new Map(rows.map(r => [r.id, r]));
  const byStation = new Map<string, Row[]>(), byNode = new Map<string, Row[]>();
  const add = (map: Map<string, Row[]>, key: string, row: Row) => { const list = map.get(key); if (list) { if (!list.includes(row)) list.push(row); } else map.set(key, [row]); };
  const parsed = new Map<Row, Op | undefined>();
  const opOf = (r: Row) => { if (!parsed.has(r)) parsed.set(r, parse(r.operators).find(o => o?.name === operator)); return parsed.get(r); };
  for (const r of rows) {
    if (r.source === 'BTMAP') {
      for (const b of opOf(r)?.bands ?? []) if (b?.nodeId) add(byNode, `${b.tech === 'NR' ? '5G' : b.tech}|${Number(b.nodeId)}`, r);
    } else {
      // Read without parsing: a long route has thousands of registry stations around it.
      if (r.stationId) add(byStation, r.stationId, r);
      for (const m of r.operators.matchAll(/"stationIds":\[([^\]]*)\]/g)) for (const id of m[1].matchAll(/"([^"]+)"/g)) add(byStation, id[1], r);
    }
  }
  const links = new Map((db.prepare('SELECT tech,nodeId,stationId,towerId FROM node_links WHERE operator=?').all(operator) as Array<{ tech: string; nodeId: number; stationId: string | null; towerId: string }>)
    .map(l => [`${l.tech}|${l.nodeId}`, l]));
  const nearest = (list: Array<Row | undefined>, n: Node, max: number) => list.filter((r): r is Row => !!r)
    .map(r => ({ r, d: km(n.lat, n.lng, r.lat, r.lng) })).filter(c => c.d <= max)
    // In Poland the registry entry is preferred over a community station at the same place.
    .sort((a, b) => (country.registry ? Number(b.r.source === 'UKE') - Number(a.r.source === 'UKE') : 0) || a.d - b.d);
  const exact = (n: Node): Row | null => {
    for (const id of n.ids) {
      const link = links.get(`${n.tech}|${id}`);
      const found = nearest([
        ...(operator === 'Plus' && n.tech === 'LTE' ? byStation.get(`BT${id}`) ?? [] : []),
        ...(link ? [byId.get(link.towerId), ...(link.stationId ? byStation.get(link.stationId) ?? [] : [])] : []),
        ...(byNode.get(`${n.tech}|${id}`) ?? []),
      ], n, EXACT_KM)[0];
      if (found) return found.r;
    }
    return null;
  };
  const byPlace = (n: Node): { r: Row; kind: MatchKind } | null => {
    const near = rows.filter(r => r.source === (country.registry ? 'UKE' : 'BTMAP')).map(r => ({ r, d: km(n.lat, n.lng, r.lat, r.lng) }))
      .filter(c => c.d <= (country.registry ? NEAR_KM : GUESS_ABROAD_KM)).sort((a, b) => a.d - b.d);
    const fits = (r: Row) => {
      const bands = (opOf(r)?.bands ?? []).filter(b => (b?.tech === 'NR' ? '5G' : b?.tech) === n.tech).map(b => band(b.band));
      return [...n.bands].every(b => bands.includes(b)) && (bands.length > 0 || !country.registry);
    };
    const best: typeof near = [];
    for (const c of near) if (fits(c.r) && !best.some(b => km(b.r.lat, b.r.lng, c.r.lat, c.r.lng) < 0.05) && best.push(c) === 2) break;
    if (!best.length) return null;
    // A community database is not complete abroad, so the nearest station there is only a guess.
    const clear = !!country.registry && (best.length === 1 || best[1].d >= CLEAR * Math.max(best[0].d, 0.05));
    return { r: best[0].r, kind: clear ? 'likely' : 'guess' };
  };
  return { exact, byPlace };
}

/** Matches the cells of a route (of one network) to stations. [chosen] is the user's operator, if any. */
export function matchTrackStations(db: DatabaseSync, track: TrackPoint[], chosen?: string): TrackStations {
  const middle = track[Math.floor(track.length / 2)];
  const recorded = trackOperators(track);
  const plmn = track.find(p => p[9])?.[9];
  const country = countryAt(middle[1], middle[2]) ?? (plmn ? countryByMcc(Number(plmn.slice(0, 3))) : null);
  const result: TrackStations = { country: country?.code ?? null, operators: [], operator: null, networkUnknown: !recorded.length, stations: {} };
  if (!country) return result;
  const nodes = nodesOf(track);
  const networks = networksOf(country).map(n => n.name).filter((n, i, all) => all.indexOf(n) === i);
  result.operators = recorded.length ? recorded : networks;
  let operator = chosen && result.operators.includes(chosen) ? chosen : recorded[0] ?? null;
  if (!operator) {
    // Routes recorded before the app kept the network: the one whose stations have these numbers.
    const numbered = nodes.filter(n => n.ids.length);
    const votes = networks.map(name => { const m = matcher(db, country, name, track); return { name, hits: numbered.filter(n => m.exact(n)).length }; }).sort((a, b) => b.hits - a.hits);
    if (votes[0]?.hits && votes[0].hits * 2 >= numbered.length) operator = votes[0].name;
  }
  result.operator = operator;
  if (!operator || !networks.includes(operator)) return result;
  const match = matcher(db, country, operator, track);
  for (const n of nodes) {
    const sure = match.exact(n);
    const found = sure ? { r: sure, kind: 'exact' as const } : match.byPlace(n);
    if (!found) continue;
    const { id, stationId, address, lat, lng, source } = found.r;
    for (const key of n.keys) result.stations[key] = { kind: found.kind, id, stationId, address: address ?? '', lat, lng, source };
  }
  return result;
}
