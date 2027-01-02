import { COMMUNITY_OPERATORS } from './countries.ts';

/** Networks with a choice of their own; the rest are under "Inne". */
export const MAJOR_OPERATORS: readonly string[] = ['Orange', 'T-Mobile', 'Play', 'Plus', 'PKP PLK', ...COMMUNITY_OPERATORS.map(op => op.name)];

/** The choices of the filter panel that say something about a station's networks and cells. */
export interface NetworkFilters { operators: string[]; techs: string[]; bands: string[]; modes5g?: string[]; source?: string }
interface Network { name: string; bands: Array<{ tech: string; band: string; mode?: string | null }> }

const techOf = (tech: string) => (tech === 'NR' ? '5G' : tech);

/**
 * Whether a station that is not in the database yet fits the filters. The stations of the database are
 * filtered by the server (server/query.ts), and this follows the same rules: one network has to fit
 * them all, with one of its cells of both the technology and the band.
 */
export function fitsFilters(networks: Network[], f: NetworkFilters): boolean {
  // Nothing outside the database comes from the registry.
  if (f.source === 'UKE') return false;
  const modes = f.modes5g ?? [];
  if (!f.operators.length && !f.techs.length && !f.bands.length && !modes.length) return true;
  return networks.some(({ name, bands }) =>
    (!f.operators.length || f.operators.includes(name) || (f.operators.includes('Inne') && !MAJOR_OPERATORS.includes(name)))
    && ((!f.techs.length && !f.bands.length) || bands.some(b => (!f.techs.length || f.techs.includes(techOf(b.tech))) && (!f.bands.length || f.bands.includes(String(parseInt(b.band.replace('MHz', ''), 10))))))
    && (!modes.length || bands.some(b => techOf(b.tech) === '5G' && !!b.mode && modes.includes(b.mode.toUpperCase()))));
}
