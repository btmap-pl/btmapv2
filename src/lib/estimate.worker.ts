import { placeOf, type RouteStation, type RouteStations } from '../../shared/routeStations';
import type { Estimate } from '../../shared/locate';

/** Works out where the stations of the user's routes stand, away from the page so that the map stays smooth. */
export type Worked = { station: RouteStation; estimate: Estimate | null } | 'done';
self.onmessage = ({ data }: MessageEvent<RouteStations>) => {
  for (const station of data.items) self.postMessage({ station, estimate: placeOf(station, data.others) } satisfies Worked);
  self.postMessage('done' satisfies Worked);
};
