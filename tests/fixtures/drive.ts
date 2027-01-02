/** Routes past a made-up mast with three sectors, as the app sends them. */
export interface Mast { plmn: string; node: number; lat: number; lng: number; tac?: number; /** Cell number of the first sector and its channel, per band. */ bands?: Array<[first: number, band: string, earfcn: number]>; azimuths?: number[]; pci?: number }
const M = 111_195, rad = Math.PI / 180;
const apart = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

/** Along the line from [from] to [to], metres from the mast: the best cell every 15 m, with its distance. */
export function driveBy(mast: Mast, from: [number, number], to: [number, number], start: number, withDistance = true) {
  const { bands = [[1, 'B3', 1300], [11, 'B8', 3564]], azimuths = [40, 160, 280], pci = 210 } = mast, kx = M * Math.cos(mast.lat * rad), points: unknown[][] = [];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  for (let s = 0, i = 0; s <= length; s += 15, i++) {
    const x = from[0] + ((to[0] - from[0]) * s) / length, y = from[1] + ((to[1] - from[1]) * s) / length, d = Math.max(40, Math.hypot(x, y)), dir = (Math.atan2(x, y) / rad + 360) % 360;
    const sector = azimuths.map((a, n) => [apart(a, dir), n]).sort((a, b) => a[0] - b[0])[0], [first, band, earfcn] = bands[Math.floor(i / 4) % bands.length];
    const dbm = Math.round(-92 - 30 * Math.log10(d / 500) - Math.min(15, 12 * (sector[0] / 70) ** 2) + 2 * Math.sin(i));
    const point: unknown[] = [start + i * 1000, mast.lat + y / M, mast.lng + x / kx, 'LTE', dbm, band, `LTE:${mast.node * 256 + first + sector[1]}:${pci + sector[1]}:${earfcn}`, -10, 12, mast.plmn];
    if (withDistance || mast.tac) point.push(null, withDistance ? Math.round(d / 78.12) * 78 : null);
    if (mast.tac) point.push(mast.tac);
    points.push(point);
  }
  return { points };
}
/** Three drives past the mast by three streets. */
export const drives = (mast: Mast, start: number, withDistance = true) => [
  driveBy(mast, [-900, -180], [900, -260], start, withDistance), driveBy(mast, [-420, -700], [-380, 800], start + 1_000_000, withDistance), driveBy(mast, [520, 800], [480, -700], start + 2_000_000, withDistance),
];
