import { COUNTRIES, countryAt, POLISH_MNC_OPERATORS } from './countries.ts';
import { bandOfChannel } from './radioBands.ts';

/**
 * Reads cell lists and logs of other apps in the browser: the file itself is never sent anywhere.
 *
 *  - NetMonster (.ntm): `4G;MCC;MNC;CI;TAC;eNB;PCI;Lat;Lon;Location;EARFCN`, unknown = 2147483647
 *    (netmonster.app, "NetMonster cell format");
 *  - CLF 3: `MCCMNC;CID;LAC;RNC;LAT;LON;POS-RAT;DESC;SYS[;LABEL;AZI;…]`, numbers decimal or 0x hex;
 *  - CLF 4: `MCCMNC;CID;LAC;TYPE;LAT;LON;POS-RAT;DESC;SYS;LABEL;AZI;HEIGHT;HBW;VBW;TILT;LOC` (G-MoN);
 *  - Netmonitor (.csv): `L;MCC;MNC;TAC;ECI;PCI;EARFCN;Lat;Lon;Accuracy;Description;Azimuth`;
 *  - CellMapper (.csv): `latitude,longitude,altitude,MCC,MNC,LAC,CID,signal,type,subtype,ARFCN,PSC`;
 *  - any CSV whose first line names its columns, as BTMap and BTMap Mobile write.
 *
 * CLF has no PCI and no channel, and nothing is made up for it: those cells are compared by number only.
 */
export type FileRat = 'NR' | 'LTE' | 'WCDMA' | 'GSM';
export type LogFormat = 'NetMonster' | 'CLF 3' | 'CLF 4' | 'Netmonitor' | 'CellMapper' | 'BTMap' | 'CSV';

export interface FileCell {
  /** "RAT:cell id:PCI:channel", as in the routes (server/tracks.ts); 3G and 4G with the RNC or eNB inside. */
  key: string;
  rat: FileRat;
  plmn: string | null;
  tac: number | null;
  /** MHz, from the channel when the file gives it. */
  band: string | null;
  /** Where the file puts the cell: its strongest reading, or the only one. */
  lat: number | null; lng: number | null;
  dbm: number | null;
  /** Rows of the file about this cell. */
  n: number;
  azimuth: number | null;
  label: string;
}
/** [time, lat, lng, RAT, dBm, band, key, RSRQ, SNR, PLMN], as a route of the app. */
export type FilePoint = [number, number, number, string | null, number | null, string | null, string | null, number | null, number | null, string | null];
export interface LogFile { format: LogFormat; cells: FileCell[]; /** Present when the file is a drive with times. */ track: FilePoint[] | null; rows: number; skipped: number }

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILE_CELLS = 20_000;
/** Points drawn on the map; a longer drive is thinned, its cells are not. */
const MAX_POINTS = 20_000;

/** Why a file was not read: `clf2` holds no positions, `empty` has no cell in it. */
export class LogFileError extends Error {
  reason: 'clf2' | 'unknown' | 'empty' | 'toomany';
  count?: number;
  constructor(reason: LogFileError['reason'], count?: number) { super(reason); this.reason = reason; this.count = count; }
}

/** UTF-8, or the Windows encoding older Polish exports use. */
export function decodeLogText(bytes: ArrayBuffer | Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1250').decode(bytes); }
}

const UNKNOWN = 2_147_483_647;
/** A whole number, decimal or 0x hexadecimal; null when blank, negative or marked unknown. */
const whole = (raw: string | undefined): number | null => {
  const s = (raw ?? '').trim();
  if (!/^(\d+(\.0+)?|0x[0-9a-f]+)$/i.test(s)) return null;
  const v = Number(s);
  return Number.isSafeInteger(v) && v !== UNKNOWN ? v : null;
};
const decimal = (raw: string | undefined): number | null => {
  const s = (raw ?? '').trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};
const within = (v: number | null, min: number, max: number) => (v !== null && v >= min && v <= max ? v : null);

const RAT_WORDS: Record<string, FileRat> = {
  '5G': 'NR', NR: 'NR', N: 'NR', NRSA: 'NR', '5GSA': 'NR', NRNSA: 'NR', '5GNSA': 'NR',
  '4G': 'LTE', LTE: 'LTE', L: 'LTE', LTEA: 'LTE', LTECA: 'LTE', '4GPLUS': 'LTE',
  '3G': 'WCDMA', UMTS: 'WCDMA', WCDMA: 'WCDMA', W: 'WCDMA', HSPA: 'WCDMA', HSDPA: 'WCDMA', HSUPA: 'WCDMA', HSPAP: 'WCDMA',
  '2G': 'GSM', GSM: 'GSM', G: 'GSM', EDGE: 'GSM', GPRS: 'GSM',
};
const ratOf = (raw: string | undefined): FileRat | null => RAT_WORDS[(raw ?? '').toUpperCase().replace('+', 'PLUS').replace(/[^A-Z0-9]/g, '')] ?? null;

const PLAY = '26006';
/** The cell's whole number from what the file gives: whole already, or station and cell apart. */
function cellNumber(rat: FileRat, cid: number | null, node: number | null, plmn: string | null): number | null {
  if (!cid && !(node && cid === 0)) return null;
  if (rat === 'LTE') {
    const id = cid <= 255 ? (node ? node * 256 + cid : null) : cid;
    return within(id, 256, 2 ** 28 - 1);
  }
  if (rat === 'NR') {
    // NetMonster files give the whole NCI. 1 is written for 5G NSA, whose cells have no number.
    const id = cid > 16_383 ? cid : node ? node * (plmn === PLAY && cid < 256 ? 256 : 4096) + cid : null;
    return within(id, 256, 2 ** 36 - 1);
  }
  if (rat === 'WCDMA') return within(cid <= 65_535 && node ? node * 65_536 + cid : cid, 1, 2 ** 28 - 1);
  return within(cid, 1, 65_535);
}
const MAX_PCI: Record<FileRat, number> = { NR: 1007, LTE: 503, WCDMA: 511, GSM: 63 };

interface Row {
  rat: FileRat | null; plmn: string | null; cid: number | null; node: number | null; tac: number | null; pci: number | null; channel: number | null;
  lat: number | null; lng: number | null; dbm?: number | null; band?: string | null; azimuth?: number | null; label?: string;
  time?: number | null; rsrq?: number | null; snr?: number | null; operator?: string | null;
}
const network = (mcc: string | undefined, mnc: string | undefined) => {
  const a = whole(mcc), b = whole(mnc);
  return a !== null && a >= 200 && a <= 799 && b !== null && b <= 999 ? `${a}${String(b).padStart(2, '0')}` : null;
};
const joinedNetwork = (v: string | undefined) => (/^[2-7]\d{4,5}$/.test((v ?? '').trim()) ? v!.trim() : null);

/** The network of an operator's name in the country of the place, for files that name it only. */
function networkNamed(name: string | null | undefined, lat: number | null, lng: number | null): string | null {
  if (!name || lat === null || lng === null) return null;
  const country = countryAt(lat, lng);
  if (!country) return null;
  const mnc = country.code === 'PL'
    ? Object.entries(POLISH_MNC_OPERATORS).find(([, n]) => n === name)?.[0]
    : COUNTRIES[country.code].operators.find(o => o.name === name)?.mnc?.[0];
  return mnc === undefined ? null : `${country.mcc}${String(mnc).padStart(2, '0')}`;
}

function ntmRow(f: string[]): Row {
  const last = f.length > 10 ? f[f.length - 1] : undefined;
  return {
    rat: ratOf(f[0]), plmn: network(f[1], f[2]), cid: whole(f[3]), tac: whole(f[4]), node: f[0].toUpperCase() === '2G' ? null : whole(f[5]), pci: whole(f[6]),
    lat: decimal(f[7]), lng: decimal(f[8]), label: f.slice(9, f.length > 10 ? -1 : undefined).join(';'), channel: whole(last),
  };
}
const netmonitorRow = (f: string[]): Row => ({
  rat: ratOf(f[0]), plmn: network(f[1], f[2]), tac: whole(f[3]), cid: whole(f[4]), node: null, pci: whole(f[5]), channel: whole(f[6]),
  lat: decimal(f[7]), lng: decimal(f[8]), label: f[10], azimuth: decimal(f[11]),
});
const cellmapperRow = (f: string[]): Row => ({
  lat: decimal(f[0]), lng: decimal(f[1]), plmn: network(f[3], f[4]), tac: whole(f[5]), cid: whole(f[6]), node: null, dbm: decimal(f[7]),
  rat: ratOf(f[8]) ?? ratOf(f[9]), channel: whole(f[10]), pci: whole(f[11]),
});

const CLF_SYSTEM: Record<string, FileRat> = { 1: 'GSM', 3: 'WCDMA', 4: 'LTE', 5: 'NR' };
const CLF_WORDS: Array<[FileRat, RegExp]> = [
  ['NR', /(^|[^\p{L}\p{N}])(5G|NR|N(1|3|7|8|20|28|38|41|78))(?![\p{L}\p{N}])/iu], ['LTE', /(^|[^\p{L}\p{N}])(LTE|4G|L(700|800|900|1800|2100|2600))/iu],
  ['WCDMA', /(^|[^\p{L}\p{N}])(UMTS|WCDMA|3G|U(900|2100))/iu], ['GSM', /(^|[^\p{L}\p{N}])(GSM|DCS|2G|[GE](900|1800))/iu],
];
function clfRow(f: string[]): Row {
  const version4 = f.length >= 14;
  const cid = whole(f[1]), rnc = version4 ? null : whole(f[3]), text = f[7] ?? '';
  // The technology is written only in version 4; before it the description or the numbers tell it.
  const named = CLF_WORDS.filter(([, words]) => words.test(text)).map(([rat]) => rat);
  const rat = CLF_SYSTEM[(f[8] ?? '').trim()]
    ?? (rnc ? 'WCDMA' : named.length === 1 && !(named[0] === 'GSM' && (cid ?? 0) > 65_535) ? named[0]
      : cid === null ? null : cid >= 2 ** 28 ? 'NR' : cid > 65_535 ? 'LTE' : 'GSM');
  const azimuth = decimal(f[10]);
  return {
    rat, plmn: joinedNetwork(f[0]), cid, tac: whole(f[2]), node: rat === 'WCDMA' ? rnc : null, pci: null, channel: null, lat: decimal(f[4]), lng: decimal(f[5]),
    label: text, azimuth: azimuth !== null && azimuth >= 0 && azimuth < 720 && azimuth !== 360 ? azimuth % 360 : null,
  };
}

/** Column names of CSV files, letters and digits only. */
const COLUMNS = {
  rat: ['rat', 'tech', 'technology', 'radio', 'type', 'networktype', 'system'], plmn: ['plmn', 'mccmnc'], mcc: ['mcc'], mnc: ['mnc', 'net'], operator: ['operator', 'network', 'carrier'],
  whole: ['eci', 'nci', 'cgi', 'longcid', 'ucid', 'ci', 'cellid', 'cid', 'cell'], local: ['localcellid', 'lcid', 'clid', 'cid', 'cell'], node: ['node', 'nodeid', 'enb', 'enbid', 'enodeb', 'enodebid', 'gnb', 'gnbid', 'gnodeb', 'rnc'],
  tac: ['tac', 'lac', 'lactac', 'taclac', 'area'], pci: ['pci', 'psc', 'pcipsc', 'pscorpci', 'bsic', 'unit', 'code', 'physicalid'], channel: ['channel', 'arfcn', 'earfcn', 'uarfcn', 'nrarfcn'],
  lat: ['lat', 'latitude', 'bestlat'], lng: ['lng', 'lon', 'long', 'longitude', 'bestlng', 'bestlon'], dbm: ['signaldbm', 'bestdbm', 'dbm', 'rsrp', 'signal', 'reception'], rsrq: ['rsrqdb', 'rsrq'], snr: ['snrdb', 'snr', 'sinr'],
  time: ['time', 'timestamp', 'datetime', 'measuredat', 'date'], band: ['bandmhz', 'band'], azimuth: ['azimuth', 'azi', 'direction'], label: ['label', 'description', 'desc', 'location', 'address', 'name', 'site'],
} as const;
type Column = keyof typeof COLUMNS;

function fieldsOf(line: string, separator: string): string[] {
  if (!line.includes('"')) return line.split(separator);
  const fields: string[] = [];
  let field = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) { if (c !== '"') field += c; else if (line[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === separator) { fields.push(field); field = ''; } else field += c;
  }
  return [...fields, field];
}
function headerOf(line: string): { separator: string; at: Partial<Record<Column, number>>; names: string[] } | null {
  const separator = [';', ',', '\t'].map(s => ({ s, n: line.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
  const names = fieldsOf(line, separator).map(n => n.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const at: Partial<Record<Column, number>> = {};
  for (const [column, known] of Object.entries(COLUMNS) as Array<[Column, readonly string[]]>) {
    const name = known.find(k => names.includes(k) && !(column === 'local' && at.whole === names.indexOf(k)));
    if (name) at[column] = names.indexOf(name);
  }
  return Object.keys(at).length >= 4 && (at.whole !== undefined || at.pci !== undefined) ? { separator, at, names } : null;
}
const timeOf = (raw: string | undefined): number | null => {
  const s = (raw ?? '').trim();
  const t = /^\d{10}$/.test(s) ? Number(s) * 1000 : /^\d{13}$/.test(s) ? Number(s) : s ? Date.parse(s) : NaN;
  return Number.isFinite(t) && t > 946_684_800_000 ? t : null;
};
function csvRow(f: string[], at: Partial<Record<Column, number>>): Row {
  const v = (c: Column) => (at[c] === undefined ? undefined : f[at[c]!]);
  const cid = whole(v('whole')), local = whole(v('local')), node = whole(v('node'));
  const lat = decimal(v('lat')), lng = decimal(v('lng'));
  const useLocal = local !== null && node !== null && (cid === null || cid === local);
  return {
    rat: ratOf(v('rat')), plmn: joinedNetwork(v('plmn')) ?? network(v('mcc'), v('mnc')), operator: v('operator')?.trim(), cid: useLocal ? local : cid, node: cid !== null && !useLocal && cid > 255 ? null : node,
    tac: whole(v('tac')), pci: whole(v('pci')), channel: whole(v('channel')), lat, lng, dbm: decimal(v('dbm')), rsrq: decimal(v('rsrq')), snr: decimal(v('snr')),
    time: timeOf(v('time')), band: v('band'), azimuth: decimal(v('azimuth')), label: v('label'),
  };
}

const TECH: Record<FileRat, string> = { NR: '5G', LTE: 'LTE', WCDMA: 'UMTS', GSM: 'GSM' };

/** Reads the text of a file. Throws [LogFileError] when there is nothing to show. */
export function parseLogFile(text: string): LogFile {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).filter(l => l.trim() && !/^\s*(\/\/|#)/.test(l));
  if (!lines.length) throw new LogFileError('empty');
  const sample = lines.slice(0, 20);
  const like = (pattern: RegExp) => sample.filter(l => pattern.test(l)).length * 2 > sample.length;

  let format: LogFormat, read: (line: string) => Row, from = 0;
  if (like(/^(2G|3G|4G|5G|CD\d?|GSM|UMTS|LTE|NR);\d{3};\d{1,3};/i)) { format = 'NetMonster'; read = l => ntmRow(l.split(';')); }
  else if (like(/^[GWLNC];\d{3};\d{1,3};/)) { format = 'Netmonitor'; read = l => netmonitorRow(l.split(';')); }
  else if (like(/^\d{5,6};(0x[0-9a-f]+|-?\d+);[^;]*;[^;]*;[^;]*;[^;]*;/i)) { format = sample.some(l => l.split(';').length >= 14) ? 'CLF 4' : 'CLF 3'; read = l => clfRow(l.split(';')); }
  else if (like(/^[0-9A-F]{9,20}\d{5}\t/i)) throw new LogFileError('clf2');
  else if (like(/^-?\d+\.\d+,-?\d+\.\d+,[^,]*,\d{3},\d{1,3},/)) { format = 'CellMapper'; read = l => cellmapperRow(l.split(',')); }
  else {
    const header = headerOf(lines[0]);
    if (!header) throw new LogFileError('unknown');
    const own = (...names: string[]) => names.every(n => header.names.includes(n));
    format = own('cellid', 'signaldbm', 'stationmatch') || own('firstseen', 'ci', 'bestdbm') ? 'BTMap' : own('altitude', 'subtype') ? 'CellMapper' : 'CSV';
    from = 1;
    read = l => csvRow(fieldsOf(l, header.separator), header.at);
  }

  const cells = new Map<string, FileCell>();
  const points: FilePoint[] = [];
  let skipped = 0;
  for (const line of lines.slice(from)) {
    const r = read(line);
    const zero = r.lat === 0 && r.lng === 0;
    const lat = zero ? null : within(r.lat, -90, 90), lng = zero ? null : within(r.lng, -180, 180);
    const placed = lat !== null && lng !== null;
    const dbm = within(r.dbm ?? null, -150, -20);
    const plmn = r.plmn ?? networkNamed(r.operator, lat, lng);
    const cid = r.rat && cellNumber(r.rat, r.cid, r.node, plmn), pci = r.rat && within(r.pci, 0, MAX_PCI[r.rat]), channel = within(r.channel, 0, 3_279_165);
    // A cell needs its number, or at least its PCI and channel.
    const known = !!r.rat && (!!cid || (pci !== null && channel !== null));
    const mhz = r.rat && bandOfChannel(TECH[r.rat], channel)?.mhz;
    const band = mhz ? String(mhz) : r.band?.match(/(?<!\d)([4-9]\d0|1[58]00|2[136]00|3[5-7]00)(?!\d)/)?.[0] ?? null;
    const key = known ? `${r.rat}:${cid ?? ''}:${pci ?? ''}:${channel ?? ''}` : null;
    if (r.time && placed) points.push([r.time, lat, lng, r.rat, dbm === null ? null : Math.round(dbm), band, key, r.rsrq ?? null, r.snr ?? null, plmn]);
    if (!known || !key) { if (!(r.time && placed)) skipped++; continue; }
    const seen = cells.get(`${plmn}|${key}`);
    const tac = within(r.tac, 1, 16_777_214), azimuth = within(r.azimuth ?? null, 0, 359);
    if (!seen) {
      cells.set(`${plmn}|${key}`, { key, rat: r.rat!, plmn, tac: tac === 65_535 ? null : tac, band, lat: placed ? lat : null, lng: placed ? lng : null, dbm, n: 1, azimuth, label: (r.label ?? '').trim().slice(0, 160) });
      continue;
    }
    seen.n++;
    seen.tac ??= tac; seen.azimuth ??= azimuth;
    if (placed && (seen.lat === null || (dbm !== null && dbm > (seen.dbm ?? -999)))) { seen.lat = lat; seen.lng = lng; }
    if (dbm !== null && dbm > (seen.dbm ?? -999)) seen.dbm = dbm;
  }
  if (!cells.size) throw new LogFileError('empty');
  if (cells.size > MAX_FILE_CELLS) throw new LogFileError('toomany', cells.size);
  points.sort((a, b) => a[0] - b[0]);
  const step = Math.ceil(points.length / MAX_POINTS);
  // One row per cell with a time is a list, not a drive.
  const drive = points.length >= 2 && points.length > cells.size;
  return { format, cells: [...cells.values()], track: drive ? points.filter((_, i) => i % step === 0) : null, rows: lines.length - from, skipped };
}
