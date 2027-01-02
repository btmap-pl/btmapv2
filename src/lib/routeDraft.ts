import type { Tower } from '../types';
import type { Estimate } from '../../shared/locate';
import { bySector, type RouteStation } from '../../shared/routeStations';
import { say } from './i18n';

/** What is known about a station before it is added; with [station] the form opens filled in. */
export type StationDraft = { lat: number; lng: number; operator: string | null; notes: string; station?: Tower; /** Shown in the form: where its data comes from. */ hint?: string };

const rounded = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', say(',', '.', ','))} km`);

/** A station of the user's route as the form takes it: everything the phone told, and the place as estimated. */
export function draftOf(s: RouteStation, e: Estimate): StationDraft {
  const notes = `${say(`Położenie oszacowane z pomiarów na trasie, w promieniu ${rounded(e.radiusM)}.`, `Place estimated from measurements along a route, within ${rounded(e.radiusM)}.`, `Розташування оцінено за вимірюваннями на маршруті, у радіусі ${rounded(e.radiusM)}.`)}${
    e.sectors.length ? ` ${say('Oszacowane kierunki sektorów', 'Estimated sector directions', 'Оцінені напрямки секторів')}: ${e.sectors.map(v => `${v.azimuth}° (±${v.within}°)`).join(', ')}.` : ''}`;
  return {
    lat: e.lat, lng: e.lng, operator: s.operator, notes,
    hint: say(`Miejsce jest oszacowane, do ${rounded(e.radiusM)}. Jeśli wiesz, gdzie stoi maszt, kliknij to miejsce na mapie.`, `The place is an estimate, within ${rounded(e.radiusM)}. If you know where the mast is, click that place on the map.`, `Місце оцінене, до ${rounded(e.radiusM)}. Якщо знаєте, де стоїть щогла, натисніть це місце на мапі.`),
    station: {
      id: '', source: 'SUBMISSION', stationId: '', address: '', province: '', lat: e.lat, lng: e.lng, country: s.country, notes, azimuths: e.sectors.map(v => v.azimuth),
      operators: [{ name: s.operator, bands: bySector(s, e).flatMap(g => g.cells.map(c => ({
        tech: 'LTE', band: c.band ?? '', nodeId: s.node, cellId: c.cell, pci: c.pci ?? undefined, earfcn: c.earfcn ?? undefined, tac: s.tac ?? undefined, azimuth: g.azimuth ?? undefined, cellType: 'macro',
      }))) }],
    },
  };
}
