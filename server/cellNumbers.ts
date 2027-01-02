const PLAY = '26006';
/** How many cells one station number covers in the number [n] of a 4G or 5G cell. */
export const cellPart = (rat: string, n: number, plmn: string | null) => (rat === 'NR' && n >= 2 ** 24 && plmn !== PLAY ? 4096 : 256);

/**
 * The number of the station a cell ("LTE:6165249:12:1300") belongs to, and of the cell in it; null for
 * 2G and 3G, whose numbers do not name the mast. 5G: cell parts of 8 bits up to 2^24 and always at
 * Play, else 12.
 */
export function stationNumber(cell: string | null, plmn: string | null): { node: string; local: number } | null {
  const [rat, cid] = (cell ?? '').split(':');
  const n = Number(cid);
  if (!n || (rat !== 'LTE' && rat !== 'NR')) return null;
  const size = cellPart(rat, n, plmn);
  return { node: `${rat}:${Math.floor(n / size)}`, local: n % size };
}
