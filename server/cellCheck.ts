import type { DatabaseSync } from 'node:sqlite';
import { countryAt, countryByMcc, networksOf, operatorByMnc, type Country } from '../shared/countries.ts';
import { bandOfChannel } from '../shared/radioBands.ts';
import type { StampableCell } from '../shared/cellStamps.ts';
import { cellPart } from './cellNumbers.ts';
import { matchTrackStations, sharedMast, type CellStation } from './trackStations.ts';
import type { TrackPoint } from './tracks.ts';

/**
 * Compares cells from a route or a file with the cells of BTMap stations.
 *
 * A station is taken for the cell's own only when its number says so (eNB, gNB; see
 * trackStations.ts). A cell without such a station is "missing", also when a station probably fits:
 * that one is only a suggestion.
 */
export type CellStatus =
  /** On the station in BTMap, with the same values. */
  | 'known'
  /** The station is known by its number, and this cell is not on it. */
  | 'new'
  /** On the station, with another PCI. */
  | 'pci'
  /** On the station, with another channel, band or TAC, or without some of them. */
  | 'changed'
  /** No station has this number. */
  | 'missing'
  /** Nothing to compare: a cell without its number, or of a network BTMap does not cover. */
  | 'none';
export interface CellDiff { field: 'cellId' | 'pci' | 'earfcn' | 'band' | 'tac'; /** Empty when the database has no value. */ old: string; new: string }
export interface CellCheck {
  status: CellStatus;
  station?: CellStation;
  diffs?: CellDiff[];
  /** Already sent and not decided yet. */
  waiting?: true;
  /** Another reading of a cell that was read differently more often: phones mix numbers up when they change cells. */
  doubt?: true;
}

export interface AskedCell {
  /** "RAT:cell id:PCI:channel" */
  key: string;
  plmn: string | null;
  /** The network, when the source does not know its PLMN. */
  operator?: string | null;
  tac: number | null;
  /** MHz */
  band: string | null;
  lat: number | null; lng: number | null; dbm: number | null;
  /** Readings of this cell in its source. */
  n: number;
}

/** A cell as the station form stores it. */
export interface StoredCell { tech: string; band: string; nodeId?: number; cellId?: number; rnc?: number; pci?: number; earfcn?: number; tac?: number; lac?: number; azimuth?: number }

const KEY = /^(NR|LTE|WCDMA|GSM):(\d{0,12}):(\d{0,4}):(\d{0,7})$/;
const TECH: Record<string, string> = { NR: '5G', LTE: 'LTE', WCDMA: 'UMTS', GSM: 'GSM' };
const number = (v: unknown): number | null => (v === null || v === undefined || String(v).trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const finite = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

/** One cell of a request, or null when it makes no sense. */
export function cleanAsked(raw: unknown): AskedCell | null {
  const c = raw as Record<string, unknown> | null;
  if (!c || typeof c.key !== 'string' || !KEY.test(c.key)) return null;
  const lat = finite(c.lat, -90, 90), lng = finite(c.lng, -180, 180);
  return {
    key: c.key, plmn: typeof c.plmn === 'string' && /^\d{5,6}$/.test(c.plmn) ? c.plmn : null, operator: typeof c.operator === 'string' ? c.operator.trim().slice(0, 40) || null : null,
    tac: finite(c.tac, 1, 16_777_214), band: typeof c.band === 'string' && /^[\w .+()-]{1,20}$/.test(c.band) ? c.band : null,
    lat: lng === null ? null : lat, lng: lat === null ? null : lng, dbm: finite(c.dbm, -150, -20), n: Math.round(finite(c.n, 1, 1e6) ?? 1),
  };
}

const parts = (key: string) => {
  const [rat, cid, pci, channel] = key.split(':');
  return { rat, tech: TECH[rat] ?? rat, cid: Number(cid) || null, pci: pci === '' ? null : Number(pci), channel: channel === '' ? null : Number(channel) };
};
const MHZ = (v: unknown) => { const mhz = Number(String(v ?? '').match(/\d{3,4}/)?.[0]); return mhz >= 3300 && mhz <= 3800 ? 3500 : mhz || null; };
const techOf = (v: unknown) => { const t = String(v ?? '').toUpperCase(); return t === 'NR' ? '5G' : t; };

/** The network of a cell: from its PLMN, else the one named with it. */
function networkOf(c: AskedCell): { country: Country; operator: string } | null {
  const country = c.plmn ? countryByMcc(Number(c.plmn.slice(0, 3))) : c.lat === null || c.lng === null ? null : countryAt(c.lat, c.lng);
  if (!country) return null;
  const operator = c.plmn ? operatorByMnc(country, Number(c.plmn.slice(3))) : c.operator;
  return operator && networksOf(country).some(n => n.name === operator) ? { country, operator } : null;
}
/** Whose station it is: a mast of NetWorkS! is Orange's or T-Mobile's, whichever of them the phone used. */
export function stationOwner(c: AskedCell): { country: Country; operator: string; owner: string } | null {
  const network = networkOf(c), { tech, cid } = parts(c.key);
  if (!network) return null;
  return { ...network, owner: (network.country.code === 'PL' && cid ? sharedMast(network.operator, tech, Math.floor(cid / 256))?.host : null) ?? network.operator };
}
const identityOf = (c: AskedCell, country: string, owner: string) => { const { tech, cid } = parts(c.key); return `${country}|${owner}|${tech}|${cid}`; };

type StationRow = { id: string; stationId: string | null; address: string | null; lat: number; lng: number; operators: string };
type Entry = { row: StationRow; operator: string; band: StampableCell };
const rad = Math.PI / 180;
const km = (aLat: number, aLng: number, bLat: number, bLng: number) => 6371 * Math.hypot((bLng - aLng) * rad * Math.cos(((aLat + bLat) / 2) * rad), (bLat - aLat) * rad);
/** 5G cell parts in use: 8, 12 and 14 bits. */
const PARTS = [256, 4096, 16384];
const REACH_KM = 35;

/** Every BTMap station of the country's operators, by the numbers of its cells and by its id. */
function btmapCells(db: DatabaseSync, country: string, operators: string[]) {
  const byCell = new Map<string, Entry[]>(), byRow = new Map<string, Entry[]>();
  const put = (map: Map<string, Entry[]>, key: string, e: Entry) => { const list = map.get(key); if (list) list.push(e); else map.set(key, [e]); };
  const rows = db.prepare(`SELECT id, stationId, address, lat, lng, operators FROM towers WHERE status='APPROVED' AND source<>'UKE' AND country=?
    AND (${operators.map(() => 'instr(operators, ?) > 0').join(' OR ')})`).all(country, ...operators.map(o => `"name":${JSON.stringify(o)}`)) as unknown as StationRow[];
  for (const row of rows) {
    let list: Array<{ name?: string; bands?: StampableCell[] }> = [];
    try { list = JSON.parse(row.operators || '[]'); } catch { /* unreadable: no cells */ }
    for (const op of list) if (op?.name && operators.includes(op.name)) for (const band of op.bands ?? []) {
      const e = { row, operator: op.name, band }, tech = techOf(band.tech), node = number(band.nodeId), cell = number(band.cellId);
      put(byRow, row.id, e);
      if (cell === null) continue;
      if (tech === 'LTE' && node) put(byCell, `LTE|${node * 256 + cell}`, e);
      else if (tech === '5G' && node) { for (const part of PARTS) if (cell < part) put(byCell, `5G|${node * part + cell}`, e); }
      else if (tech === 'UMTS') { const rnc = number(band.rnc) ?? node; put(byCell, `UMTS|${rnc ? rnc * 65_536 + cell : cell}`, e); }
      else if (tech === 'GSM') put(byCell, `GSM|${cell}`, e);
    }
  }
  return { byCell, byRow };
}

/** What the source says differently from the database about one cell. */
function differences(c: AskedCell, band: StampableCell): CellDiff[] {
  const { tech, pci, channel } = parts(c.key);
  const diffs: CellDiff[] = [];
  const compare = (field: CellDiff['field'], next: number | null, old: unknown) => { const v = number(old); if (next !== null && next !== v) diffs.push({ field, old: v === null ? '' : String(v), new: String(next) }); };
  compare('pci', pci, tech === 'GSM' ? band.pci ?? band.bsic : band.pci);
  compare('earfcn', channel, band.earfcn);
  const label = bandLabel(c);
  if (label && MHZ(label) !== MHZ(band.band)) diffs.push({ field: 'band', old: String(band.band ?? ''), new: label });
  if (tech === 'LTE' || tech === '5G') compare('tac', c.tac, band.tac); else compare('tac', c.tac, band.lac);
  return diffs;
}
const bandLabel = (c: AskedCell) => { const { tech, channel } = parts(c.key); return bandOfChannel(tech, channel)?.label ?? c.band ?? ''; };

/** Stations of the cells by number: the matching of the routes, for a square of the map at a time. */
function stationsOf(db: DatabaseSync, cells: AskedCell[], operator: string): Map<AskedCell, CellStation> {
  const found = new Map<AskedCell, CellStation>(), squares = new Map<string, AskedCell[]>(), squareOf = new Map<string, string>();
  for (const c of cells) {
    if (c.lat === null || c.lng === null) continue;
    const { rat, cid } = parts(c.key), node = cid && rat === 'LTE' ? `LTE|${Math.floor(cid / 256)}` : c.key;
    // Cells of one station stay together.
    const square = squareOf.get(node) ?? `${Math.floor(c.lat / 2)}|${Math.floor(c.lng / 3)}`;
    squareOf.set(node, square);
    squares.set(square, [...(squares.get(square) ?? []), c]);
  }
  for (const list of squares.values()) {
    const track = list.map((c, i): TrackPoint => [i, c.lat!, c.lng!, c.key.split(':')[0], c.dbm ?? -100, MHZ(bandLabel(c)) ? String(MHZ(bandLabel(c))) : null, c.key, null, null, c.plmn]);
    const { stations } = matchTrackStations(db, track, operator, [], true);
    for (const c of list) if (stations[c.key]) found.set(c, stations[c.key]);
  }
  return found;
}

/**
 * The answers in the order of [asked]. [matched] are the stations of a route's cells by key, when
 * they are known already.
 */
export function checkCells(db: DatabaseSync, asked: AskedCell[], matched?: Record<string, CellStation>): CellCheck[] {
  const answers = new Map<AskedCell, CellCheck>();
  const waiting = new Set((db.prepare("SELECT json_extract(data,'$.identity') AS id FROM queue WHERE type='CELL' AND status='PENDING'").all() as Array<{ id: string }>).map(r => r.id));
  const groups = new Map<string, { country: Country; operator: string; cells: AskedCell[] }>();
  for (const c of asked) {
    const network = parts(c.key).cid ? networkOf(c) : null;
    if (!network) { answers.set(c, { status: 'none', ...(matched?.[c.key] ? { station: matched[c.key] } : {}) }); continue; }
    const id = `${network.country.code}|${network.operator}`;
    const g = groups.get(id) ?? { ...network, cells: [] };
    g.cells.push(c); groups.set(id, g);
  }
  // The reading of each cell to go by: the most frequent one, then the fullest.
  const best = new Map<string, AskedCell>();
  const same = (c: AskedCell) => { const { rat, cid } = parts(c.key); return `${c.plmn ?? c.operator}|${rat}|${cid}`; };
  const fuller = (c: AskedCell) => { const p = parts(c.key); return Number(p.pci !== null) + Number(p.channel !== null); };
  for (const { cells } of groups.values()) for (const c of cells) {
    const b = best.get(same(c));
    if (!b || c.n > b.n || (c.n === b.n && fuller(c) > fuller(b))) best.set(same(c), c);
  }
  for (const { country, operator, cells } of groups.values()) {
    const shared = country.code === 'PL' && (operator === 'Orange' || operator === 'T-Mobile');
    const { byCell, byRow } = btmapCells(db, country.code, shared ? ['Orange', 'T-Mobile'] : [operator]);
    const stations = matched ? new Map(cells.filter(c => matched[c.key]).map(c => [c, matched[c.key]])) : stationsOf(db, cells, operator);
    const near = (c: AskedCell, e: Entry) => c.lat === null || c.lng === null || km(c.lat, c.lng, e.row.lat, e.row.lng) <= REACH_KM;
    for (const c of cells) {
      const { tech, cid, pci, channel } = parts(c.key);
      const owner = stationOwner(c)!.owner, station = stations.get(c);
      const extra = { ...(waiting.has(identityOf(c, country.code, owner)) ? { waiting: true as const } : {}), ...(best.get(same(c))!.key !== c.key ? { doubt: true as const } : {}) };
      const distance = (e: Entry) => (c.lat === null || c.lng === null ? 0 : km(c.lat, c.lng, e.row.lat, e.row.lng));
      const entry = (byCell.get(`${tech}|${cid}`) ?? [])
        // 2G and short 3G numbers repeat from area to area.
        .filter(e => near(c, e) && !((tech === 'GSM' || tech === 'UMTS') && c.tac !== null && number(e.band.lac) !== null && number(e.band.lac) !== c.tac))
        .sort((a, b) => distance(a) - distance(b))[0];
      if (entry) {
        const { id, stationId, address, lat, lng } = entry.row;
        const diffs = differences(c, entry.band);
        answers.set(c, {
          status: diffs.some(d => d.field === 'pci' && d.old) ? 'pci' : diffs.length ? 'changed' : 'known',
          station: station?.kind === 'exact' ? station : { kind: 'exact', id, stationId, address: address ?? '', lat, lng, source: 'BTMAP' }, ...(diffs.length ? { diffs } : {}), ...extra,
        });
        continue;
      }
      if (station?.kind !== 'exact') { answers.set(c, { status: 'missing', ...(station ? { station } : {}), ...extra }); continue; }
      // On the station without its number, but with this PCI and channel: the number is what is missing.
      const blank = pci === null ? undefined : (byRow.get(btmapId(station.id)) ?? []).find(e => techOf(e.band.tech) === tech && number(e.band.cellId) === null
        && number(e.band.pci) === pci && (channel === null || number(e.band.earfcn) === channel));
      if (blank) answers.set(c, { status: 'changed', station, diffs: [{ field: 'cellId', old: '', new: String(storedCell(c, db, station).cellId ?? '') }, ...differences(c, blank.band)], ...extra });
      else answers.set(c, { status: 'new', station, ...extra });
    }
  }
  return asked.map(c => answers.get(c)!);
}

/** The BTMap record of a station, also of one from the registry (see publishStation in app.ts). */
export const btmapId = (id: string) => (id.startsWith('UKE_') ? `BTMAP_${id.slice(4)}` : id);

/** The cell as a station stores it, its number split into station and cell the way [station] has it. */
export function storedCell(c: AskedCell, db?: DatabaseSync, station?: { id: string }): StoredCell {
  const { rat, tech, cid, pci, channel } = parts(c.key);
  const cell: StoredCell = { tech, band: bandLabel(c), ...(pci !== null ? { pci } : {}), ...(channel !== null ? { earfcn: channel } : {}) };
  if (c.tac) cell[rat === 'LTE' || rat === 'NR' ? 'tac' : 'lac'] = c.tac;
  if (!cid) return cell;
  if (rat === 'WCDMA') return { ...cell, ...(cid > 65_535 ? { rnc: Math.floor(cid / 65_536), nodeId: Math.floor(cid / 65_536) } : {}), cellId: cid % 65_536 };
  if (rat === 'GSM') return { ...cell, cellId: cid };
  let part = cellPart(rat, cid, c.plmn);
  if (rat === 'NR' && db && station) {
    // gNB numbers have no fixed length, so the one the station is known by decides.
    const row = db.prepare('SELECT operators FROM towers WHERE id=?').get(btmapId(station.id)) as { operators?: string } | undefined;
    const numbers = new Set((db.prepare("SELECT nodeId FROM node_links WHERE tech='5G' AND towerId IN (?, ?)").all(station.id, btmapId(station.id)) as Array<{ nodeId: number }>).map(r => r.nodeId));
    try { for (const op of JSON.parse(row?.operators || '[]')) for (const b of op.bands ?? []) if (techOf(b.tech) === '5G' && b.nodeId) numbers.add(Number(b.nodeId)); } catch { /* no cells */ }
    part = [part, ...PARTS].find(p => numbers.has(Math.floor(cid / p))) ?? part;
  }
  return { ...cell, nodeId: Math.floor(cid / part), cellId: cid % part };
}

/** The station's cells with [cell] put in: over the same cell, over the one that lacks its number, over the band's empty row from the registry, or added. */
export function withCell(cells: StampableCell[], cell: StoredCell): StampableCell[] {
  const tech = techOf(cell.tech);
  const mine = (b: StampableCell) => techOf(b.tech) === tech;
  const blank = (b: StampableCell) => mine(b) && number(b.cellId) === null;
  const bare = (b: StampableCell) => blank(b) && number(b.nodeId) === null && number(b.pci) === null && number(b.earfcn) === null && MHZ(b.band) === MHZ(cell.band);
  const node = (b: StampableCell) => number(b.nodeId) ?? number(b.rnc);
  const order: Array<(b: StampableCell) => boolean> = [
    b => mine(b) && cell.cellId !== undefined && number(b.cellId) === cell.cellId && (cell.nodeId === undefined || node(b) === null || node(b) === cell.nodeId),
    b => blank(b) && cell.pci !== undefined && number(b.pci) === cell.pci && (cell.earfcn === undefined || number(b.earfcn) === cell.earfcn),
    b => bare(b) && cell.azimuth !== undefined && number(b.azimuth) === cell.azimuth,
    b => bare(b) && number(b.azimuth) === null,
  ];
  for (const fits of order) {
    const at = cells.findIndex(fits);
    if (at < 0) continue;
    // Only what the reading says is written; the rest of the row, such as its azimuth, stays.
    const { band, azimuth, ...values } = cell;
    const old = cells[at];
    return cells.map((b, i) => (i === at ? { ...old, ...values, band: band && MHZ(band) !== MHZ(old.band) ? band : old.band || band, ...(number(old.azimuth) === null && azimuth !== undefined ? { azimuth } : {}) } : b));
  }
  return [...cells, { ...cell }];
}

/** What the moderation queue keeps about one sent cell. */
export function cellSubmission(db: DatabaseSync, c: AskedCell, check: CellCheck, source: { kind: 'route' | 'file'; name: string }, azimuth: number | null) {
  const { country, operator, owner } = stationOwner(c)!;
  const station = check.station, sure = station?.kind === 'exact' ? station : undefined;
  // Where the user was is told only when the cell has no station yet, and to about 100 m.
  const round = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 1000);
  const lat = sure?.lat ?? round(c.lat), lng = sure?.lng ?? round(c.lng);
  return {
    identity: identityOf(c, country.code, owner), status: check.status, country: country.code, operator: owner, heardIn: operator,
    cell: { ...storedCell(c, db, sure), ...(azimuth !== null ? { azimuth } : {}) } as StoredCell,
    asked: { ...c, lat, lng },
    diffs: check.diffs ?? [],
    // A probable station is a hint for the moderator, never the target.
    towerId: sure?.id ?? null, stationId: sure?.stationId ?? null, address: sure?.address ?? '', likely: station && !sure ? station : null,
    lat, lng, source,
  };
}
export type CellSubmission = ReturnType<typeof cellSubmission>;

/** The cells of a route as one network's SIM saw them, each at its strongest reading. */
export function askedOfTrack(track: TrackPoint[], operator: string | null): AskedCell[] {
  const cells = new Map<string, AskedCell>();
  for (const p of track) {
    if (!p[6]) continue;
    const c = cells.get(p[6]);
    if (!c) { cells.set(p[6], { key: p[6], plmn: p[9], operator, tac: p[12] ?? null, band: p[5], lat: p[1], lng: p[2], dbm: p[4], n: 1 }); continue; }
    c.n++;
    if ((p[4] ?? -999) > (c.dbm ?? -999)) { c.dbm = p[4]; c.lat = p[1]; c.lng = p[2]; c.tac = p[12] ?? c.tac; }
  }
  return [...cells.values()];
}
