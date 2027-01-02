import { parentPort } from 'node:worker_threads';
import { placeOf, type RouteStations } from '../shared/routeStations.ts';

/** Works out where stations stand in a thread of its own: each takes a good part of a second, and the server has to answer meanwhile. */
parentPort!.on('message', ({ items, others }: RouteStations) => {
  items.forEach((s, i) => parentPort!.postMessage([i, placeOf(s, others)]));
  parentPort!.postMessage('done');
});
