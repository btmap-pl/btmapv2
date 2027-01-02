import type { DatabaseSync } from 'node:sqlite';
import { countryAt, countryByMcc, operatorByMnc } from '../shared/countries.ts';

/** What somebody did for a station, most telling first. */
export const HELP = ['added', 'cells', 'photos', 'links', 'edited', 'routes'] as const;
export type Help = typeof HELP[number];
export interface StationHelper { nick: string; avatar: string | null; did: Help[]; /** Routes on which their phone used the station. */ routes?: number; /** Of the last thing they did. */ date: string }

interface Op { name?: string; stationIds?: string[]; bands?: Array<{ tech?: string; nodeId?: number }> }
const parse = (raw: unknown): Op[] => { try { const v = JSON.parse(String(raw || '[]')); return Array.isArray(v) ? v : []; } catch { return []; } };

/**
 * Who added a station and who helped with it. Only people with an account are listed, by the nick that
 * already signs their work in the station's history. Measurements are different: they say where somebody
 * was, so they count only for users who agreed to it ([showHelp], off by default).
 */
export function stationPeople(db: DatabaseSync, towerId: string): StationHelper[] {
  const tower = db.prepare("SELECT id,source,addedBy,createdAt,operators,lat,lng FROM towers WHERE id=? AND status='APPROVED'").get(towerId) as Record<string, unknown> | undefined;
  if (!tower) return [];
  const people = new Map<string, { did: Set<Help>; date: string; routes?: number }>();
  const note = (nick: unknown, help: Help, date: unknown, routes?: number) => {
    if (!nick) return;
    const p = people.get(String(nick)) ?? { did: new Set<Help>(), date: '' };
    p.did.add(help);
    if (routes) p.routes = routes;
    if (String(date || '') > p.date) p.date = String(date);
    people.set(String(nick), p);
  };
  if (tower.source === 'BTMAP') note(tower.addedBy, 'added', tower.createdAt);
  for (const h of db.prepare('SELECT userNick,changeType,diffJson,createdAt FROM tower_history WHERE towerId=?').all(towerId)) {
    let cells = false;
    try { cells = (JSON.parse(String(h.diffJson || '{}')).__cells?.new as Array<{ kind: string }> | undefined)?.some(c => c.kind === 'added') ?? false; } catch { /* an unreadable entry is a plain edit */ }
    if (h.changeType === 'CREATED') { if (h.userNick === tower.addedBy) note(h.userNick, 'added', h.createdAt); } else note(h.userNick, cells ? 'cells' : 'edited', h.createdAt);
  }
  for (const p of db.prepare("SELECT userNick,MAX(createdAt) AS at FROM photos WHERE towerId=? AND status='APPROVED' GROUP BY userNick").all(towerId)) note(p.userNick, 'photos', p.at);

  const operators = parse(tower.operators);
  const ids = operators.flatMap(o => (o.stationIds ?? []).map(id => `${o.name}|${id}`));
  const links = db.prepare(`SELECT operator,tech,nodeId,addedBy,createdAt FROM node_links
    WHERE towerId=? OR (stationId IS NOT NULL AND operator||'|'||stationId IN (SELECT value FROM json_each(?)))`).all(towerId, JSON.stringify(ids));
  for (const l of links) note(l.addedBy, 'links', l.createdAt);

  for (const r of measuredBy(db, tower, operators, links)) note(r.nick, 'routes', r.at, r.routes);

  const users = db.prepare("SELECT avatar FROM users WHERE nick=? AND COALESCE(role,'USER')<>'BLOCKED'");
  return [...people].flatMap(([nick, p]): StationHelper[] => {
    // Imports sign their stations too ("Import KML"); they are not people.
    const user = users.get(nick) as { avatar: string | null } | undefined;
    if (!user) return [];
    const avatar = user.avatar?.startsWith('/api/uploads/') ? user.avatar : null;
    return [{ nick, avatar, did: HELP.filter(h => p.did.has(h)), ...(p.routes ? { routes: p.routes } : {}), date: p.date }];
  }).sort((a, b) => Number(b.did.includes('added')) - Number(a.did.includes('added')) || b.date.localeCompare(a.date));
}

/** Users who agreed to be named and whose routes hold the station's cells. */
function measuredBy(db: DatabaseSync, tower: Record<string, unknown>, operators: Op[], links: Array<Record<string, unknown>>) {
  const nodes = new Set<string>();
  const rat = (tech: unknown) => (tech === 'LTE' ? 'LTE' : tech === '5G' || tech === 'NR' ? 'NR' : null);
  for (const o of operators) for (const b of o.bands ?? []) if (b?.nodeId && rat(b.tech)) nodes.add(`${o.name}|${rat(b.tech)}:${Number(b.nodeId)}`);
  for (const l of links) if (rat(l.tech)) nodes.add(`${l.operator}|${rat(l.tech)}:${Number(l.nodeId)}`);
  if (!nodes.size) return [];
  const country = countryAt(Number(tower.lat), Number(tower.lng));
  // Two countries may have an operator of one name, with the same station numbers.
  const operatorOf = (plmn: string) => { const c = countryByMcc(Number(plmn.slice(0, 3))); return c && c.code === country?.code ? operatorByMnc(c, Number(plmn.slice(3))) : ''; };
  const found = new Map<string, { nick: string; tracks: Set<string>; at: string }>();
  for (const r of db.prepare(`SELECT u.nick, n.plmn, n.node, n.trackId, t.endedAt FROM track_nodes n JOIN tracks t ON t.id=n.trackId JOIN users u ON u.id=n.userId
    WHERE u.showHelp=1 AND n.node IN (SELECT value FROM json_each(?))`).iterate(JSON.stringify([...new Set([...nodes].map(n => n.split('|')[1]))])) as Iterable<Record<string, string | number>>) {
    if (!nodes.has(`${operatorOf(String(r.plmn))}|${r.node}`)) continue;
    const f = found.get(String(r.nick)) ?? { nick: String(r.nick), tracks: new Set<string>(), at: '' }, at = new Date(Number(r.endedAt)).toISOString();
    f.tracks.add(String(r.trackId)); if (at > f.at) f.at = at;
    found.set(f.nick, f);
  }
  return [...found.values()].map(f => ({ nick: f.nick, routes: f.tracks.size, at: f.at }));
}
