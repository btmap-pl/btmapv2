import type { CountryCode } from './countries.ts';
import { estimateStation, type Estimate } from './locate.ts';

/** Stations heard on the user's own routes that BTMap does not have yet: what the server sends and how their place is worked out. */

/** Where a cell was heard: latitude, longitude, dBm, number of the cell in the station, distance by timing advance (m), PCI. */
export type HeardAt = [number, number, number, number, number | null, number | null];
/** Where another station of the same network was used: latitude, longitude, dBm. */
export type ElsewhereAt = [number, number, number];

export interface RouteCell {
  /** Number of the cell in the station. */
  cell: number; pci: number | null; earfcn: number | null;
  /** From the channel, else as the modem named it. */
  band: string | null;
  /** The strongest reading. */
  dbm: number;
}
export interface RouteStation {
  plmn: string; operator: string; country: CountryCode; /** eNB */ node: number; routes: number; tac: number | null; cells: RouteCell[];
  /** Where its cells were heard, one entry per cell and about 30 m. */
  points: HeardAt[];
}
/** A station of other users' routes, as moderators get it: its place, never the measurements or whose they are. */
export interface SharedStation extends Omit<RouteStation, 'routes' | 'points'> { estimate: Estimate }
/** [others]: where the phone used other stations of the same network, with their numbers. */
export interface RouteStations { items: RouteStation[]; others: Record<string, Array<[...ElsewhereAt, number]>> }

/** How far around a station the other ones matter, degrees. */
export const NEAR = 0.06;

/** Where the station stands by the measurements; null when there are too few. */
export function placeOf(s: RouteStation, others: RouteStations['others']): Estimate | null {
  const lats = s.points.map(p => p[0]), lngs = s.points.map(p => p[1]);
  const south = Math.min(...lats) - NEAR, north = Math.max(...lats) + NEAR, west = Math.min(...lngs) - NEAR, east = Math.max(...lngs) + NEAR;
  return estimateStation(
    s.points.map(([lat, lng, dbm, cell, taM, pci]) => ({ lat, lng, dbm, cell: String(cell), taM, pci })),
    (others[s.plmn] ?? []).filter(([lat, lng, , node]) => node !== s.node && lat > south && lat < north && lng > west && lng < east).map(([lat, lng, dbm]) => ({ lat, lng, dbm })),
  );
}

/** The cells of a station by its sectors; those whose direction is not known come last, without one. */
export function bySector(s: RouteStation, e: Estimate): Array<{ azimuth: number | null; within: number | null; cells: RouteCell[] }> {
  const order = (a: RouteCell, b: RouteCell) => a.cell - b.cell;
  const groups = e.sectors.map(v => ({ azimuth: v.azimuth, within: v.within, cells: s.cells.filter(c => v.cells.includes(String(c.cell))).sort(order) })).filter(g => g.cells.length);
  const rest = s.cells.filter(c => !groups.some(g => g.cells.includes(c))).sort(order);
  return rest.length ? [...groups, { azimuth: null, within: null, cells: rest }] : groups;
}
