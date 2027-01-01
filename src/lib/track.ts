import { COUNTRIES, countryByMcc, operatorByMnc } from '../../shared/countries.ts';

type SimReading = [rat: string | null, dbm: number | null, band: string | null, cell: string | null, rsrq: number | null, snr: number | null, plmn: string | null];
type OtherReading = [...reading: SimReading, distance?: number | null, area?: number | null];
/** A point of a route, as stored by the server (server/tracks.ts); then the phone's other SIMs, the distance from the mast by timing advance and the TAC or LAC. */
export type TrackPoint = [time: number, lat: number, lng: number, ...reading: SimReading, others?: OtherReading[] | null, distance?: number | null, area?: number | null];

/** A cell's station: from the UKE registry in Poland, from BTMap elsewhere (server/trackStations.ts). */
export interface CellStation { kind: 'exact' | 'likely'; id: string; stationId: string | null; address: string; lat: number; lng: number; source: 'UKE' | 'BTMAP'; /** The other N! operator, when the mast is registered as its station. */ host?: string }
export interface TrackStations { country: string | null; operators: string[]; operator: string | null; networkUnknown: boolean; stations: Record<string, CellStation>; /** Each cell compared with the database. */ cells?: Record<string, AskedCell & { check: CellCheck }> }

/** A cell compared with the BTMap database (server/cellCheck.ts). */
export type CellStatus = 'new' | 'missing' | 'pci' | 'changed' | 'known' | 'none';
export interface CellDiff { field: 'cellId' | 'pci' | 'earfcn' | 'band' | 'tac'; old: string; new: string }
export interface CellCheck { status: CellStatus; station?: CellStation; diffs?: CellDiff[]; waiting?: true; doubt?: true }
/** What the server is asked about: the cell and where it was heard best. */
export interface AskedCell { key: string; plmn: string | null; operator?: string | null; tac: number | null; band: string | null; lat: number | null; lng: number | null; dbm: number | null; n: number; azimuth?: number | null }
/** A cell without its number cannot be sent, nor one already there, already sent, or misread once. */
export const canSend = (check: CellCheck | undefined, cell: AskedCell) => !!check && ['new', 'missing', 'pci', 'changed'].includes(check.status) && !check.waiting && !check.doubt && !(check.status === 'missing' && cell.lat === null);

/** The route as the SIM of [plmn] saw it. */
export function trackOfNetwork(track: TrackPoint[], plmn: string | null): TrackPoint[] {
  if (!plmn || track.every(p => p[9] === plmn)) return track;
  return track.map(p => p[9] === plmn ? p : [p[0], p[1], p[2], ...(p[10]?.find(o => o[6] === plmn)?.slice(0, 7) ?? [null, null, null, null, null, null, plmn])] as TrackPoint);
}
export interface TrackSummary { id: string; startedAt: number; endedAt: number; points: number; meters: number; avgDbm: number | null; cells: number; rats: string[]; plmns: string[] }
export interface TrackDetails extends TrackSummary { track: TrackPoint[] }

export type Quality = 'good' | 'fair' | 'poor' | 'none';
/** The same signal steps as the coverage statistics (server/coverage.ts). */
export const SIGNAL_STEPS: Record<string, [number, number]> = { GSM: [-75, -90], WCDMA: [-85, -100], LTE: [-95, -110], NR: [-95, -110] };
export function signalQuality(rat: string | null, dbm: number | null): Quality {
  if (dbm == null) return 'none';
  const [good, fair] = SIGNAL_STEPS[rat ?? 'LTE'] ?? SIGNAL_STEPS.LTE;
  return dbm >= good ? 'good' : dbm >= fair ? 'fair' : 'poor';
}
export const QUALITY_COLOR: Record<Quality, string> = { good: '#22c55e', fair: '#eab308', poor: '#ef4444', none: '#7c828c' };
export const RAT_NAME: Record<string, string> = { NR: '5G', LTE: 'LTE', WCDMA: 'UMTS', GSM: 'GSM' };

export function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180, dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Two points this far apart are not joined: GPS was lost, or a private place was cut out between them. */
const BREAK_M = 1000, BREAK_MS = 180_000;
export const isBreak = (a: TrackPoint, b: TrackPoint) => b[0] - a[0] > BREAK_MS || metres(a[1], a[2], b[1], b[2]) > BREAK_M;

export function operatorOf(plmn: string | null | undefined): string | null {
  if (!plmn) return null;
  const country = countryByMcc(Number(plmn.slice(0, 3)));
  const name = country && operatorByMnc(country, Number(plmn.slice(3)));
  return name && name !== 'Inne' ? name : plmn;
}

export interface TrackCell { key: string; rat: string; band: string | null; node: string; pci: string; channel: string; meters: number; avgDbm: number | null }

/** "LTE:6165249:12:1300" as the network names it: eNB:CID, PCI and channel. */
export function describe(key: string) {
  const [rat, cid, pci, channel] = key.split(':');
  const id = Number(cid);
  let node = '';
  if (cid && rat === 'LTE') node = `eNB ${Math.floor(id / 256)}:${id % 256}`;
  else if (cid && rat === 'WCDMA' && id > 65535) node = `RNC ${Math.floor(id / 65536)}:${id % 65536}`;
  else if (cid) node = `${rat === 'NR' ? 'NCI' : 'CI'} ${cid}`;
  return { rat, node, pci, channel };
}

/** Distance travelled on each cell and per signal quality; the length of a step counts for the point it leads to. */
export function analyse(track: TrackPoint[]) {
  const cells = new Map<string, { band: string | null; meters: number; sum: number; n: number }>();
  const quality: Record<Quality, number> = { good: 0, fair: 0, poor: 0, none: 0 };
  const distance: number[] = [0];
  let changes = 0, min: number | null = null, max: number | null = null, sum = 0, n = 0;
  track.forEach((p, i) => {
    const prev = track[i - 1];
    const step = prev ? metres(prev[1], prev[2], p[1], p[2]) : 0;
    if (prev) distance.push(distance[i - 1] + step);
    const joined = prev && !isBreak(prev, p) ? step : 0;
    quality[signalQuality(p[3], p[4])] += joined;
    if (prev?.[6] && p[6] && prev[6] !== p[6]) changes++;
    if (p[4] != null) { min = min == null ? p[4] : Math.min(min, p[4]); max = max == null ? p[4] : Math.max(max, p[4]); sum += p[4]; n++; }
    if (p[6]) {
      const c = cells.get(p[6]) ?? { band: p[5], meters: 0, sum: 0, n: 0 };
      c.meters += joined;
      if (p[4] != null) { c.sum += p[4]; c.n++; }
      cells.set(p[6], c);
    }
  });
  const list: TrackCell[] = [...cells].map(([key, c]) => ({ key, ...describe(key), band: c.band, meters: c.meters, avgDbm: c.n ? Math.round(c.sum / c.n) : null }))
    .sort((a, b) => b.meters - a.meters);
  return { cells: list, quality, distance, changes, min, max, avg: n ? Math.round(sum / n) : null };
}

/** The route as CSV (UTF-8 with BOM, semicolons), one row per point. */
export function trackCsv(track: TrackPoint[], stations: Record<string, CellStation> = {}, operator: string | null = null): string {
  const head = ['time', 'lat', 'lng', 'tech', 'signal_dbm', 'rsrq_db', 'snr_db', 'band_mhz', 'operator', 'cell_id', 'pci', 'channel', 'station', 'station_address', 'station_match'];
  const text = (v: string) => `"${v.replace(/^[=+@-]/, "'").replaceAll('"', '""')}"`;
  const rows = track.map(p => {
    const [, cid = '', pci = '', channel = ''] = (p[6] ?? '').split(':');
    const station = p[6] ? stations[p[6]] : undefined;
    return [new Date(p[0]).toISOString(), p[1], p[2], p[3] ? RAT_NAME[p[3]] : '', p[4] ?? '', p[7] ?? '', p[8] ?? '', p[5] ?? '', operatorOf(p[9]) ?? operator ?? '', cid, pci, channel, station ? text(station.stationId ?? '') : '', station ? text(station.address) : '', station?.kind ?? ''].join(';');
  });
  return '\ufeff' + [head.join(';'), ...rows].join('\r\n');
}

/** Map colour of an operator of any covered country. */
export const operatorColour = (name: string | null) => Object.values(COUNTRIES).flatMap(c => c.operators).find(o => o.name === name)?.color ?? '#7c828c';

/** Whether the cell's number names its station (4G and 5G), so its place can be estimated. */
export const namesStation = (key: string) => /^(LTE|NR):[1-9]/.test(key);
