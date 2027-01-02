/**
 * Channel number → band, as BTMap labels it: "1800 (b3)", "3500 (n78)", "900" for GSM.
 * Covers the bands used in Europe and Egypt (3GPP TS 36.101, 38.104, 25.101, 45.005).
 */
export interface RadioBand { code: string; mhz: number; label: string }

const LTE: Array<[band: number, mhz: number, first: number, last: number]> = [
  [1, 2100, 0, 599], [3, 1800, 1200, 1949], [7, 2600, 2750, 3449], [8, 900, 3450, 3799],
  [20, 800, 6150, 6449], [28, 700, 9210, 9659], [32, 1500, 9920, 10359], [38, 2600, 37750, 38249],
  [40, 2300, 38650, 39649], [41, 2600, 39650, 41589], [42, 3500, 41590, 43589], [43, 3700, 43590, 45589],
];

// Downlink MHz ranges, first match wins where bands overlap.
const NR: Array<[band: number, mhz: number, low: number, high: number]> = [
  [20, 800, 791, 821], [28, 700, 758, 803], [8, 900, 925, 960], [75, 1500, 1432, 1517],
  [3, 1800, 1805, 1880], [1, 2100, 2110, 2170], [40, 2300, 2300, 2400], [7, 2600, 2620, 2690],
  [41, 2600, 2496, 2690], [38, 2600, 2570, 2620], [78, 3500, 3300, 3800], [258, 26000, 24250, 27500],
];

const UMTS: Array<[band: number, mhz: number, first: number, last: number]> = [
  [1, 2100, 10562, 10838], [8, 900, 2937, 3088],
];

export function nrArfcnMhz(arfcn: number): number | null {
  if (arfcn < 0) return null;
  if (arfcn < 600_000) return arfcn * 0.005;
  if (arfcn <= 2_016_666) return 3000 + (arfcn - 600_000) * 0.015;
  if (arfcn <= 3_279_165) return 24250.08 + (arfcn - 2_016_667) * 0.06;
  return null;
}

export function bandOfChannel(tech: string, channel: number | null | undefined): RadioBand | null {
  if (channel == null || !Number.isFinite(channel) || channel < 0) return null;
  const t = tech.toUpperCase();
  if (t === 'LTE' || t === '4G') {
    const row = LTE.find(([, , first, last]) => channel >= first && channel <= last);
    return row ? { code: `b${row[0]}`, mhz: row[1], label: `${row[1]} (b${row[0]})` } : null;
  }
  if (t === '5G' || t === 'NR') {
    const f = nrArfcnMhz(channel);
    const row = f == null ? undefined : NR.find(([, , low, high]) => f >= low && f <= high);
    return row ? { code: `n${row[0]}`, mhz: row[1], label: `${row[1]} (n${row[0]})` } : null;
  }
  if (t === 'UMTS' || t === '3G') {
    const row = UMTS.find(([, , first, last]) => channel >= first && channel <= last);
    return row ? { code: `b${row[0]}`, mhz: row[1], label: `${row[1]} (b${row[0]})` } : null;
  }
  if (t === 'GSM' || t === '2G') {
    if (channel <= 124 || (channel >= 975 && channel <= 1023)) return { code: 'gsm900', mhz: 900, label: '900' };
    if (channel >= 512 && channel <= 885) return { code: 'dcs1800', mhz: 1800, label: '1800' };
  }
  return null;
}

// Lowest downlink frequency and first channel of each LTE band (TS 36.101 table 5.7.3-1).
const LTE_DL: Array<[first: number, last: number, fDlLow: number]> = [
  [0, 599, 2110], [1200, 1949, 1805], [2750, 3449, 2620], [3450, 3799, 925], [6150, 6449, 791],
  [9210, 9659, 758], [9920, 10359, 1452], [37750, 38249, 2570], [38650, 39649, 2300], [39650, 41589, 2496],
  [41590, 43589, 3400], [43590, 45589, 3600],
];

/** Downlink frequency of a channel in MHz, rounded to 0.1; null when unknown. */
export function channelMhz(tech: string, channel: number | null | undefined): number | null {
  if (channel == null || !Number.isFinite(channel) || channel < 0) return null;
  const t = tech.toUpperCase();
  const round = (v: number) => Math.round(v * 10) / 10;
  if (t === 'LTE' || t === '4G') {
    const row = LTE_DL.find(([first, last]) => channel >= first && channel <= last);
    return row ? round(row[2] + 0.1 * (channel - row[0])) : null;
  }
  if (t === '5G' || t === 'NR') { const f = nrArfcnMhz(channel); return f == null ? null : round(f); }
  if (t === 'UMTS' || t === '3G') {
    if (channel >= 10562 && channel <= 10838) return round(channel / 5);
    if (channel >= 2937 && channel <= 3088) return round(channel / 5 + 340);
    return null;
  }
  if (t === 'GSM' || t === '2G') {
    if (channel <= 124) return round(935 + 0.2 * channel);
    if (channel >= 975 && channel <= 1023) return round(935 + 0.2 * (channel - 1024));
    if (channel >= 512 && channel <= 885) return round(1805.2 + 0.2 * (channel - 512));
  }
  return null;
}

const TDD_BANDS = new Set([38, 39, 40, 41, 42, 43, 48, 77, 78, 79, 258]);
/** Downlink only, used beside another band. */
const SDL_BANDS = new Set([32, 75, 76]);

/** The code written in a band's label and how it shares the air: "2600 TDD (b41)" → b41, TDD. Null when the label names none. */
export function namedBand(label: string | null | undefined): { code: string; duplex: 'FDD' | 'TDD' | 'SDL' } | null {
  const found = String(label ?? '').match(/(?:^|\()\s*([bn])(\d{1,3})\b/i);
  if (!found) return null;
  const band = Number(found[2]);
  return { code: found[1].toLowerCase() + band, duplex: TDD_BANDS.has(band) ? 'TDD' : SDL_BANDS.has(band) ? 'SDL' : 'FDD' };
}

/** The code of a cell's band the way people write it, "B3" or "n78": from the band as entered, its channel or its frequency. */
export function bandCode(tech: string, band: string | null | undefined, channel?: number | null): string | null {
  const t = tech.toUpperCase(), nr = t === '5G' || t === 'NR';
  if (!nr && t !== 'LTE') return null;
  const named = String(band ?? '').match(/(?:^|\()\s*([bn])(\d{1,3})\b/i)?.[2];
  if (named) return (nr ? 'n' : 'B') + named;
  const heard = bandOfChannel(t, channel)?.code.slice(1);
  if (heard) return (nr ? 'n' : 'B') + heard;
  // The registry gives the frequency only.
  const mhz = Number(String(band ?? '').match(/\d{3,5}/)?.[0]);
  const number = (nr
    ? { 700: 28, 800: 20, 900: 8, 1800: 3, 2100: 1, 2600: 38, 3500: 78, 3600: 78, 26000: 258 }
    : { 700: 28, 800: 20, 900: 8, 1800: 3, 2100: 1, 2600: 7 } as Record<number, number>)[mhz];
  return number ? (nr ? 'n' : 'B') + number : null;
}
