/**
 * What the coverage map can be coloured by: the network (one flat colour, the default), the signal
 * in dBm or the technology. The server draws the tiles from these steps and hands them out as the
 * legend, so the site and the app never disagree with the map.
 */
export type CoverageStyle = 'network' | 'signal' | 'tech';

export interface CoverageStep { id: string; label: string; color: string }

/** Weakest first. The dBm are RSRP; 3G and 2G are measured on scales 10 and 20 dB higher. */
export const SIGNAL_LEVELS: Array<CoverageStep & { min: number }> = [
  { id: 'poor', min: -Infinity, label: '< −115', color: '#ef4444' },
  { id: 'weak', min: -115, label: '−115', color: '#f97316' },
  { id: 'fair', min: -105, label: '−105', color: '#eab308' },
  { id: 'good', min: -95, label: '−95', color: '#84cc16' },
  { id: 'best', min: -85, label: '−85', color: '#16a34a' },
];
export const SIGNAL_OFFSET: Record<string, number> = { GSM: -20, UMTS: -10, LTE: 0, '5G': 0 };

/** Oldest first: a square gets the newest one measured there. 4G+ is LTE with bands aggregated. */
export const TECH_LEVELS: CoverageStep[] = [
  { id: 'GSM', label: '2G', color: '#8a94a3' },
  { id: 'UMTS', label: '3G', color: '#f0a020' },
  { id: 'LTE', label: '4G', color: '#4aa8ff' },
  { id: 'LTE+', label: '4G+', color: '#1d4ed8' },
  { id: '5G', label: '5G', color: '#c026d3' },
];
