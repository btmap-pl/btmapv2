import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { countryAt, type CountryCode } from '../shared/countries.ts';
import type { Estimate } from '../shared/locate.ts';
import type { RouteStation, RouteStations, SharedStation } from '../shared/routeStations.ts';
import { knownStations, MIN_READINGS, networkOf, routeStations } from './routeStations.ts';

/**
 * Stations of all users' routes that BTMap does not have yet.
 *
 * Everybody gets one number per country. Moderators and the administration also get the stations
 * themselves, but only those on the routes of users who agreed to it ([users.shareFound], off by
 * default), and never whose they are or where the phone was: the place is worked out here, and the
 * measurements it rests on stay on the server.
 */
export function foundStations(db: DatabaseSync) {
  interface Missing { plmn: string; node: number; operator: string; country: CountryCode }
  /** What each user's routes used and nobody has added or sent yet. */
  const missing = (sharing: boolean) => {
    const known = knownStations(db, null), users = new Map<string, Map<string, Missing>>();
    const rows = db.prepare(`SELECT n.userId, n.plmn, n.node FROM track_nodes n ${sharing ? 'JOIN users u ON u.id=n.userId AND u.shareFound=1' : ''}
      WHERE n.node LIKE 'LTE:%' GROUP BY n.userId, n.plmn, n.node HAVING SUM(n.points)>=?`).all(MIN_READINGS) as Array<{ userId: string; plmn: string; node: string }>;
    for (const r of rows) {
      const network = networkOf(r.plmn), node = Number(r.node.slice(4));
      if (!network || known.has(`${network.operator}|${node}`)) continue;
      let mine = users.get(r.userId);
      if (!mine) users.set(r.userId, (mine = new Map()));
      mine.set(`${r.plmn}|${node}`, { plmn: r.plmn, node, operator: network.operator, country: network.country.code });
    }
    return users;
  };

  let counted: { changes: number; countries: Partial<Record<CountryCode, number>> } | undefined;
  /** How many such stations each country has. */
  const counts = () => {
    const { changes } = db.prepare('SELECT total_changes() AS changes').get() as { changes: number };
    if (counted?.changes !== changes) {
      const all = new Map<string, CountryCode>();
      for (const mine of missing(false).values()) for (const s of mine.values()) all.set(`${s.operator}|${s.node}`, s.country);
      const countries: Partial<Record<CountryCode, number>> = {};
      for (const code of all.values()) countries[code] = (countries[code] ?? 0) + 1;
      counted = { changes, countries };
    }
    return counted.countries;
  };

  /**
   * Places already worked out, by user. [rests] tells the measurements a place rests on, so a new route
   * only moves the stations on it; [stamp] tells the user's routes when everything was worked out. A
   * station without a place is kept as null.
   */
  const placed = new Map<string, { stamp: string; stations: Map<string, { rests: string; station: SharedStation | null }> }>();
  const stampOf = (userId: string) => JSON.stringify(db.prepare('SELECT COUNT(*) AS n, SUM(points) AS points, MAX(createdAt) AS last FROM tracks WHERE userId=?').get(userId));
  const restsOn = (s: RouteStation) => createHash('sha256').update(JSON.stringify([s.cells, s.tac, s.points])).digest('base64url');
  const settled = (userId: string, mine: Map<string, Missing>) => {
    const had = placed.get(userId);
    return had?.stamp === stampOf(userId) && [...mine.keys()].every(key => had.stations.has(key));
  };
  const work = async () => {
    for (const [userId, mine] of missing(true)) {
      if (settled(userId, mine)) continue;
      const stamp = stampOf(userId), { items, others } = routeStations(db, userId);
      // What is known of the earlier places stays on the map until the new ones are ready.
      const mineNow = placed.get(userId) ?? { stamp: '', stations: new Map() }, { stations } = mineNow, listed = new Set(items.map(s => `${s.plmn}|${s.node}`));
      placed.set(userId, mineNow);
      for (const key of mine.keys()) if (!listed.has(key)) stations.set(key, { rests: '', station: null });
      const fresh = items.filter(s => mine.has(`${s.plmn}|${s.node}`)).map(s => ({ s, rests: restsOn(s) })).filter(({ s, rests }) => stations.get(`${s.plmn}|${s.node}`)?.rests !== rests);
      if (fresh.length) await estimate({ items: fresh.map(f => f.s), others }, (i, e) => {
        const { s: { plmn, operator, country, node, tac, cells }, rests } = fresh[i];
        // By a border the place may fall where the registry already knows every station.
        const station = e && !countryAt(e.lat, e.lng)?.registry ? { plmn, operator, country, node, tac, cells, estimate: e } : null;
        stations.set(`${plmn}|${node}`, { rests, station });
      });
      mineNow.stamp = stamp;
    }
  };
  let working: Promise<void> | null = null;
  /** The stations whose place is ready, and how many are still being worked out: ask again for those. */
  const shared = (): { items: SharedStation[]; pending: number } => {
    const now = missing(true), best = new Map<string, SharedStation>(), pending = new Set<string>();
    for (const userId of placed.keys()) if (!now.has(userId)) placed.delete(userId);
    if ([...now].some(([userId, mine]) => !settled(userId, mine))) working ??= work().catch(e => console.error('[found-stations]', e)).finally(() => { working = null; });
    for (const [userId, mine] of now) for (const key of mine.keys()) {
      const ready = placed.get(userId)?.stations.get(key), station = ready?.station, seen = best.get(key);
      if (!ready) pending.add(key);
      // Two people may have heard the same station: the more exact place counts.
      else if (station && (!seen || station.estimate.radiusM < seen.estimate.radiusM)) best.set(key, station);
    }
    return { items: [...best.values()], pending: pending.size };
  };
  return { counts, shared };
}

/** Places of [asked] one by one, as the other thread works them out. */
function estimate(asked: RouteStations, onPlace: (i: number, estimate: Estimate | null) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./estimateWorker.ts', import.meta.url));
    worker.unref();
    worker.on('message', (m: 'done' | [number, Estimate | null]) => {
      if (m !== 'done') return onPlace(...m);
      resolve();
      void worker.terminate();
    });
    worker.once('error', reject);
    worker.once('exit', code => reject(new Error(`The estimating thread ended with ${code}.`)));
    worker.postMessage(asked);
  });
}
