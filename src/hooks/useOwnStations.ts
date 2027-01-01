import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { Tower, User } from '../types';
import type { Estimate } from '../../shared/locate';
import type { RouteStation, RouteStations } from '../../shared/routeStations';
import { countryAt } from '../../shared/countries';
import type { Worked } from '../lib/estimate.worker';

/** A station the user's phone used on their routes, missing from BTMap, and where it probably stands. */
export interface FoundStation extends RouteStation { id: string; estimate: Estimate }
const NONE: never[] = [];

/**
 * Stations only this user sees on the map: the ones found on their routes, and the ones sent and not
 * checked yet. [found] is asked for only where no registry lists the stations, so never in Poland.
 */
export function useOwnStations(user: User | null, onMap: boolean, abroad: boolean, stamp: number): { found: FoundStation[]; waiting: Tower[] } {
  const [found, setFound] = useState<FoundStation[]>(NONE), [waiting, setWaiting] = useState<Tower[]>(NONE), had = useRef(false);
  const id = user?.id, role = user?.role;
  useEffect(() => { had.current = false; setFound(NONE); setWaiting(NONE); }, [id]);

  useEffect(() => {
    if (!id || !onMap) return;
    const abort = new AbortController();
    api<{ items: Tower[] }>('/waiting-stations', { signal: abort.signal }).then(r => setWaiting(r.items)).catch(() => { /* the map works without them */ });
    return () => abort.abort();
  }, [id, role, onMap, stamp]);

  useEffect(() => {
    if (!id || !onMap || !abroad) return;
    const abort = new AbortController();
    let worker: Worker | undefined;
    api<RouteStations>('/my/route-stations', { signal: abort.signal }).then(r => {
      if (!r.items.length) { setFound(NONE); return; }
      const list: FoundStation[] = [];
      worker = new Worker(new URL('../lib/estimate.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<Worked>) => {
        if (data === 'done') { had.current = true; setFound([...list]); worker?.terminate(); return; }
        const e = data.estimate;
        // By a border the estimate may fall on the side where the registry already knows every station.
        if (!e || countryAt(e.lat, e.lng)?.registry) return;
        list.push({ ...data.station, id: `${data.station.plmn}|${data.station.node}`, estimate: e });
        // The first time they appear as they are worked out; later the old ones stay until all are ready.
        if (!had.current) setFound([...list]);
      };
      worker.postMessage(r);
    }).catch(() => { /* the map works without them */ });
    return () => { abort.abort(); worker?.terminate(); };
  }, [id, onMap, abroad, stamp]);
  return { found, waiting };
}
