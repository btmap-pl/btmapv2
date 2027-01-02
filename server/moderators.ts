import type { Express, NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { countryAt } from '../shared/countries.ts';
import { describeCell } from '../shared/cellStamps.ts';
import { validateCell } from '../shared/cellValidation.ts';
import { isReason, KIND_OF, MODERATOR_RULES as RULES, pointsFor, type ModAction, type ModCheck, type ModDecision, type ModItem, type Standing } from '../shared/moderation.ts';
import { checkCells, type AskedCell, type CellCheck, type StoredCell } from './cellCheck.ts';
import type { contentModeration } from './content.ts';

/**
 * Moderators: users an administrator trusts with new submissions of other people.
 *
 * Their routes (/api/mod) are apart from the administrator's and give out only what a decision needs.
 * What a moderator may decide is settled in [barred], once more at the moment of the decision. Nothing
 * a moderator does is final: a decision keeps what is needed to take it back (see [revert]).
 */
export function ensureModeratorSchema(db: DatabaseSync) {
  const add = (table: string, columns: Record<string, string>) => {
    const has = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(c => c.name));
    for (const [name, type] of Object.entries(columns)) if (!has.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  };
  add('users', { modSince: 'TEXT', modSuspendedAt: 'TEXT', modSuspendedWhy: 'TEXT', modCountFrom: 'TEXT' });
  add('queue', { reasonCode: 'TEXT', adminOnly: 'INTEGER NOT NULL DEFAULT 0' });
  db.exec(`CREATE TABLE IF NOT EXISTS moderator_requests (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING', createdAt TEXT NOT NULL, decidedBy TEXT, decidedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS moderator_requests_user ON moderator_requests(userId);
  CREATE TABLE IF NOT EXISTS moderator_decisions (
    id TEXT PRIMARY KEY, queueId TEXT NOT NULL, moderatorId TEXT NOT NULL, authorId TEXT NOT NULL, type TEXT NOT NULL, action TEXT NOT NULL,
    reason TEXT, reasonCode TEXT, state TEXT NOT NULL DEFAULT '{}', createdAt TEXT NOT NULL,
    undoneAt TEXT, takenBackAt TEXT, takenBackBy TEXT, takenBackWhy TEXT, purgedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS moderator_decisions_by ON moderator_decisions(moderatorId, createdAt);
  CREATE INDEX IF NOT EXISTS moderator_decisions_item ON moderator_decisions(queueId);
  CREATE INDEX IF NOT EXISTS towers_number ON towers(stationId COLLATE NOCASE);`);
}

const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
/** Midnight in Warsaw, where the site's day starts. */
export function dayStart(now = new Date()): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]));
  return new Date(now.getTime() - (Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second)) * 1000 - now.getMilliseconds()).toISOString();
}
const meters = (aLat: number, aLng: number, bLat: number, bLng: number) => 111_320 * Math.hypot(bLat - aLat, (bLng - aLng) * Math.cos(((aLat + bLat) / 2) * Math.PI / 180));

/** Gives a role. The moderator's record starts anew with the role and ends with it, like a request that waits. */
export function changeRole(db: DatabaseSync, userId: string, role: string) {
  const before = (db.prepare('SELECT role FROM users WHERE id=?').get(userId) as { role?: string } | undefined)?.role;
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET role=? WHERE id=?').run(role, userId);
  if (role === 'MODERATOR' && before === 'MODERATOR') return;
  db.prepare('UPDATE users SET modSince=?, modCountFrom=?, modSuspendedAt=NULL, modSuspendedWhy=NULL WHERE id=?').run(...(role === 'MODERATOR' ? [now, now] : [null, null]), userId);
  if (role !== 'USER') db.prepare("UPDATE moderator_requests SET status=?, decidedAt=? WHERE userId=? AND status='PENDING'").run(role === 'MODERATOR' ? 'GRANTED' : 'REFUSED', now, userId);
}

export function standingOf(db: DatabaseSync, userId: string): Standing {
  const user = db.prepare('SELECT createdAt FROM users WHERE id=?').get(userId) as { createdAt: string } | undefined;
  const row = db.prepare(`SELECT COALESCE(SUM(CASE WHEN status<>'APPROVED' THEN 0 WHEN type='NEW_STATION' THEN 10 WHEN type='CELL' THEN 2 WHEN type='PHOTO' THEN 15 ELSE 0 END),0) AS points,
    COALESCE(SUM(status='REJECTED'),0) AS rejected, COALESCE(SUM(status IN ('APPROVED','REJECTED')),0) AS decided FROM queue WHERE userId=?`).get(userId) as { points: number; rejected: number; decided: number };
  const since = Date.parse(user?.createdAt ?? ''), accountDays = Number.isFinite(since) ? Math.max(0, Math.floor((Date.now() - since) / DAY)) : 0;
  const { points, rejected, decided } = { points: Number(row.points), rejected: Number(row.rejected), decided: Number(row.decided) };
  return { points, accountDays, rejected, decided, meets: { points: points >= RULES.points, account: accountDays >= RULES.accountDays, rejected: decided > 0 && rejected <= decided * RULES.maxRejectedShare } };
}

interface QueueRow { id: string; type: string; data: string; userId: string | null; userNick: string | null; status: string; createdAt: string; adminOnly: number }
interface DecisionRow {
  id: string; queueId: string; moderatorId: string; authorId: string; type: string; action: ModAction; reason: string | null; reasonCode: string | null; state: string; createdAt: string;
  undoneAt: string | null; takenBackAt: string | null; takenBackWhy: string | null; purgedAt: string | null;
}
type Data = Record<string, any>;
/** What an approval changed beyond the submission itself. */
export interface Applied { towerId?: string; historyId?: string; created?: boolean; operator?: string; cell?: StoredCell; before?: unknown }
const parse = <T>(raw: unknown, or: T): T => { try { return JSON.parse(String(raw)) as T; } catch { return or; } };

/** A refusal with its code: the page says it in the reader's language. */
export class Refused extends Error {
  status: number; code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

interface Services {
  requireUser: (req: Request, res: Response, next: NextFunction) => unknown;
  limit: (req: Request, res: Response, next: NextFunction) => unknown;
  content: ReturnType<typeof contentModeration>;
  /** Carries out a decision; the transaction is the caller's. */
  apply: (item: QueueRow, action: 'APPROVE' | 'REJECT', options: { reason?: string | null; reasonCode?: string | null; keep?: boolean }) => Applied;
  onStations: () => void;
  log: (nick: string, action: string, target: string) => void;
}

/** The station a taken-back approval has hidden. It is used again when the submission is approved after all. */
export function hiddenStation(db: DatabaseSync, queueId: string): string | null {
  const row = db.prepare(`SELECT t.id FROM moderator_decisions d JOIN towers t ON t.id=json_extract(d.state,'$.towerId') AND t.status='HIDDEN'
    WHERE d.queueId=? AND d.type='NEW_STATION' AND d.action='APPROVE' ORDER BY d.rowid DESC LIMIT 1`).get(queueId) as { id: string } | undefined;
  return row?.id ?? null;
}

export function registerModeratorRoutes(app: Express, db: DatabaseSync, { requireUser, limit, content, apply, onStations, log }: Services) {
  const one = <T>(sql: string, ...args: Array<string | number>) => db.prepare(sql).get(...args) as T | undefined;
  const all = <T>(sql: string, ...args: Array<string | number>) => db.prepare(sql).all(...args) as T[];
  const number = (sql: string, ...args: Array<string | number>) => Number((one<{ n: number }>(sql, ...args))?.n ?? 0);
  const words = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, RULES.textMax) : '');
  const inTransaction = <T>(work: () => T): T => { db.exec('BEGIN'); try { const r = work(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const answer = (handler: (req: Request, res: Response) => unknown) => (req: Request, res: Response) => {
    try { res.json(handler(req, res) ?? { ok: true }); } catch (e) {
      if (e instanceof Refused) return res.status(e.status).json({ error: e.message, code: e.code });
      console.error('[moderators]', e);
      res.status(500).json({ error: 'Nie udało się zapisać decyzji. Spróbuj ponownie.', code: 'server' });
    }
  };
  const requireModerator = (req: Request, res: Response, next: NextFunction) => requireUser(req, res, () => {
    if (res.locals.user.role !== 'MODERATOR') return res.status(403).json({ error: 'Ta sekcja jest dla moderatorów.', code: 'role' });
    if (res.locals.user.modSuspendedAt) return res.status(403).json({ error: 'Twoja rola moderatora jest zawieszona.', code: 'suspended' });
    next();
  });

  // ---- What a moderator may decide -----------------------------------------------------------

  /** The BTMap record of a submitted station is new: it is not there yet under this id. */
  const isNewStation = (d: Data) => !d.sourceTowerId || (String(d.sourceTowerId).startsWith('UKE_') && !one("SELECT 1 FROM towers WHERE id=? AND status='APPROVED'", `BTMAP_${String(d.sourceTowerId).slice(4)}`));
  /** Why a submission is not for this moderator, or null. [now]: a cell compared with the stations of today. */
  const barred = (item: QueueRow, d: Data, moderatorId: string, now?: CellCheck): string | null => {
    if (item.status !== 'PENDING') return 'decided';
    if (item.adminOnly) return 'forwarded';
    const kind = KIND_OF[item.type];
    if (!kind) return 'type';
    if (!item.userId) return 'author';
    if (item.userId === moderatorId) return 'own';
    const author = one<{ role: string | null; createdAt: string }>('SELECT role, createdAt FROM users WHERE id=?', item.userId);
    if (!author || (author.role ?? 'USER') !== 'USER') return 'author';
    const since = Date.parse(author.createdAt);
    if (!Number.isFinite(since) || Date.now() - since < RULES.authorDays * DAY) return 'young';
    if (kind === 'station' && !isNewStation(d)) return 'existing';
    // A cell of a station that is known by its number, and that is not on it yet. Anything else changes what is there.
    if (kind === 'cell' && !(now?.status === 'new' && now.station?.kind === 'exact')) return 'existing';
    // A new photo is for a moderator; putting it before the one shown now is a change.
    if (kind === 'photo' && d.makeMain && one("SELECT 1 FROM photos WHERE towerId=? AND isMain=1 AND status='APPROVED'", String(d.towerId))) return 'existing';
    return null;
  };
  const withChecks = (rows: QueueRow[]) => {
    const list = rows.map(item => ({ item, d: parse<Data>(item.data, {}), now: undefined as CellCheck | undefined }));
    const cells = list.filter(x => x.item.type === 'CELL');
    if (cells.length) checkCells(db, cells.map(x => x.d.asked as AskedCell)).forEach((now, i) => { cells[i].now = now; });
    return list;
  };
  const revOf = (item: QueueRow) => createHash('sha256').update(`${item.type}|${item.data}`).digest('hex').slice(0, 16);

  const usedToday = (moderatorId: string) => number('SELECT COUNT(*) AS n FROM moderator_decisions WHERE moderatorId=? AND undoneAt IS NULL AND createdAt>=?', moderatorId, dayStart());
  const aboutAuthorToday = (moderatorId: string, authorId: string) => number('SELECT COUNT(*) AS n FROM moderator_decisions WHERE moderatorId=? AND authorId=? AND undoneAt IS NULL AND createdAt>=?', moderatorId, authorId, dayStart());

  // ---- What is shown about a submission -------------------------------------------------------

  const sizes = new Map<string, number>();
  const fileOf = (url: string) => resolve(process.cwd(), 'data', 'uploads', basename(url));
  const sizeOf = (url: string) => { let n = sizes.get(url); if (n === undefined) { try { n = statSync(fileOf(url)).size; } catch { return -1; } sizes.set(url, n); } return n; };
  /** The same picture sent before is stored as the same file. */
  const seenBefore = (url: string) => {
    const size = sizeOf(url);
    if (size < 0) return false;
    const same = all<{ url: string }>("SELECT DISTINCT url FROM photos WHERE url<>? AND status<>'REJECTED'", url).filter(p => sizeOf(p.url) === size);
    if (!same.length) return false;
    const hash = (u: string) => { try { return createHash('sha256').update(readFileSync(fileOf(u))).digest('hex'); } catch { return u; } }, mine = hash(url);
    return same.some(p => hash(p.url) === mine);
  };
  const photoChecks = (urls: string[]): ModCheck[] => (urls.length ? [{ ok: true, code: 'noPlace' }, { ok: !urls.some(seenBefore), code: 'photoNew' }] : []);
  const cellChecks = (cells: Data[], operator: string, lat: number, lng: number): ModCheck[] => {
    const wrong = cells.flatMap(c => Object.values(validateCell(c as never, operator, countryAt(lat, lng)).errors).map((error): ModCheck => ({ ok: false, code: 'cell', cell: describeCell(c as never), error })));
    return wrong.length ? wrong.slice(0, 5) : [{ ok: true, code: 'cells' }];
  };
  const stationChecks = (d: Data): ModCheck[] => {
    const lat = Number(d.lat), lng = Number(d.lng), checks: ModCheck[] = [], country = countryAt(lat, lng)?.code ?? 'PL';
    const source = d.sourceTowerId ? one<{ lat: number; lng: number }>('SELECT lat, lng FROM towers WHERE id=?', String(d.sourceTowerId)) : undefined;
    if (d.stationId) checks.push({ ok: !one("SELECT 1 FROM towers WHERE status='APPROVED' AND source<>'UKE' AND country=? AND stationId=? COLLATE NOCASE", country, String(d.stationId)), code: 'number' });
    if (source) { const m = Math.round(meters(lat, lng, source.lat, source.lng)); checks.push({ ok: m <= RULES.nearMeters, code: 'registry', meters: m }); }
    let nearest = Infinity;
    for (const t of all<{ lat: number; lng: number }>(`SELECT lat, lng FROM towers WHERE status='APPROVED' ${source ? "AND source<>'UKE'" : ''} AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? AND instr(operators, ?) > 0`,
      lat - 0.25, lat + 0.25, lng - 0.4, lng + 0.4, `"name":${JSON.stringify(String(d.operator))}`)) nearest = Math.min(nearest, meters(lat, lng, t.lat, t.lng));
    checks.push(Number.isFinite(nearest) ? { ok: nearest >= RULES.nearMeters, code: 'nearest', meters: Math.round(nearest) } : { ok: true, code: 'nobodyNear' });
    checks.push(...(Array.isArray(d.cells) && d.cells.length ? cellChecks(d.cells, String(d.operator), lat, lng) : [{ ok: true, code: 'noCells' } as const]));
    return [...checks, ...photoChecks((d.photos ?? []).map((p: { url: string }) => p.url))];
  };
  const kindOf = (type: string) => KIND_OF[type] ?? 'station';
  const named = (type: string, d: Data) => {
    const station = { stationId: String(d.stationId ?? ''), address: String(d.address ?? '') };
    return { title: type === 'CELL' ? describeCell(d.cell) : station.address || station.stationId, stationId: type === 'CELL' ? [station.stationId, station.address].filter(Boolean).join(' · ') : station.stationId };
  };
  const nickOf = (id: string) => one<{ nick: string }>('SELECT nick FROM users WHERE id=?', id)?.nick ?? '—';

  const shown = ({ item, d }: { item: QueueRow; d: Data }, moderatorId: string): ModItem => {
    const kind = kindOf(item.type), record = standingOf(db, item.userId!);
    const base = {
      id: item.id, rev: revOf(item), kind, createdAt: item.createdAt, ...named(item.type, d),
      author: { nick: nickOf(item.userId!), accepted: record.decided - record.rejected, decided: record.decided, full: aboutAuthorToday(moderatorId, item.userId!) >= RULES.perAuthorPerDay },
      operator: String(kind === 'station' || kind === 'cell' ? d.operator ?? '' : d.operators?.[0]?.name ?? ''),
    };
    if (kind === 'station') return {
      ...base, lat: Number(d.lat), lng: Number(d.lng), mastType: d.mastType || undefined, height: Number(d.height) || undefined,
      notes: [d.notes, d.editorNote].filter(Boolean).join('\n') || undefined, cells: Array.isArray(d.cells) ? d.cells : [],
      photos: (d.photos ?? []).map((p: Data) => ({ url: p.url, caption: p.caption ?? null, takenAt: p.takenAt ?? null })), checks: stationChecks(d),
    };
    if (kind === 'cell') return {
      ...base, cells: [d.cell], checks: [{ ok: true, code: 'node' }, ...cellChecks([d.cell], String(d.operator), Number(d.lat), Number(d.lng)), ...(d.asked?.n > 1 ? [{ ok: true, code: 'heard', times: Number(d.asked.n) } as const] : [])],
    };
    if (kind === 'photo') return { ...base, photos: [{ url: d.url, caption: d.caption || null, takenAt: d.takenAt ?? null }], checks: photoChecks([d.url]) };
    return { ...base, text: d.text || '', photos: d.photoUrl ? [{ url: d.photoUrl, caption: d.caption ?? null, takenAt: d.takenAt ?? null }] : [], checks: photoChecks(d.photoUrl ? [d.photoUrl] : []) };
  };

  // ---- Taking a decision back -------------------------------------------------------------------

  const GONE = 'Autor usunął to w międzyczasie.';
  /** Puts a submission back among the waiting ones and undoes what the decision did. Nothing is deleted: a station that was published is hidden. */
  const revert = (d: DecisionRow, toAdmin: boolean) => {
    const item = one<QueueRow>('SELECT * FROM queue WHERE id=?', d.queueId), data = parse<Data>(item?.data, {}), state = parse<Applied>(d.state, {});
    const expected = d.action === 'APPROVE' ? 'APPROVED' : d.action === 'REJECT' ? 'REJECTED' : 'PENDING';
    if (!item || item.status !== expected) throw new Refused(409, 'decided', 'To zgłoszenie jest już rozpatrzone inaczej.');
    if (d.purgedAt) throw new Refused(409, 'late', 'Na cofnięcie tej decyzji jest już za późno.');
    if (d.action !== 'FORWARD' && !content.bringBack(item)) throw new Refused(409, 'gone', GONE);
    if (d.action === 'APPROVE') {
      db.prepare('UPDATE users SET points=MAX(0, points-?) WHERE id=?').run(pointsFor(d.type, data), d.authorId);
      if (d.type === 'NEW_STATION') {
        db.prepare("UPDATE towers SET status='HIDDEN' WHERE id=?").run(state.towerId!);
        for (const p of data.photos ?? []) db.prepare("UPDATE photos SET status='PENDING', isMain=0 WHERE url=?").run(p.url);
      }
      if (d.type === 'CELL') takeCellOff(state);
      if (state.historyId) db.prepare('DELETE FROM tower_history WHERE id=?').run(state.historyId);
    }
    db.prepare("UPDATE queue SET status='PENDING', reason=NULL, reasonCode=NULL, adminOnly=? WHERE id=?").run(toAdmin ? 1 : 0, item.id);
    return item;
  };
  const takeCellOff = ({ towerId, created, historyId, operator, cell, before }: Applied) => {
    const tower = one<{ operators: string }>("SELECT operators FROM towers WHERE id=? AND status='APPROVED'", towerId!);
    if (!tower) return;
    // The record was made for this cell alone: without it there is only the registry's station again.
    if (created && !one(`SELECT 1 FROM tower_history WHERE towerId=? AND id<>? UNION ALL SELECT 1 FROM photos WHERE towerId=? UNION ALL SELECT 1 FROM comments WHERE towerId=?`, towerId!, historyId ?? '', towerId!, towerId!)) { db.prepare("UPDATE towers SET status='HIDDEN' WHERE id=?").run(towerId!); return; }
    const operators = parse<Array<{ name?: string; bands?: Data[] }>>(tower.operators, []), op = operators.find(o => o.name === operator);
    const at = op?.bands?.findIndex(b => b.tech === cell?.tech && Number(b.nodeId ?? b.rnc ?? 0) === Number(cell?.nodeId ?? cell?.rnc ?? 0) && Number(b.cellId) === Number(cell?.cellId)) ?? -1;
    if (!op?.bands || at < 0) return;
    op.bands.splice(at, 1, ...(before ? [before as Data] : []));
    db.prepare('UPDATE towers SET operators=? WHERE id=?').run(JSON.stringify(operators), towerId!);
  };

  /** Refused things are kept as long as they can come back; then they go, with their files. */
  const purge = () => {
    for (const d of all<DecisionRow>("SELECT * FROM moderator_decisions WHERE action='REJECT' AND purgedAt IS NULL AND undoneAt IS NULL AND takenBackAt IS NULL AND createdAt<?", ago((RULES.restoreDays + 1) * DAY))) {
      const item = one<QueueRow>("SELECT * FROM queue WHERE id=? AND status='REJECTED'", d.queueId);
      if (item) { content.reject(item); if (item.type === 'NEW_STATION') for (const p of parse<Data>(item.data, {}).photos ?? []) { db.prepare("DELETE FROM photos WHERE url=? AND status='PENDING'").run(String(p?.url)); content.unlinkUpload(p?.url); } }
      db.prepare('UPDATE moderator_decisions SET purgedAt=? WHERE id=?').run(new Date().toISOString(), d.id);
    }
  };
  const tidy = () => { try { purge(); } catch (e) { console.error('[moderators] purge', e); } };
  tidy();
  setInterval(tidy, DAY).unref();

  /** Decisions an administrator has taken back and that still count against the role. */
  const takenBack = (moderatorId: string) => number(`SELECT COUNT(*) AS n FROM moderator_decisions WHERE moderatorId=? AND takenBackAt IS NOT NULL
    AND takenBackAt>=MAX(?, COALESCE((SELECT modCountFrom FROM users WHERE id=moderatorId),''))`, moderatorId, ago(RULES.takenBackDays * DAY));
  const decisions30 = (moderatorId: string) => number('SELECT COUNT(*) AS n FROM moderator_decisions WHERE moderatorId=? AND undoneAt IS NULL AND createdAt>=?', moderatorId, ago(30 * DAY));
  const decisionView = (d: DecisionRow): Omit<ModDecision, 'undoUntil'> => ({
    id: d.id, kind: kindOf(d.type), action: d.action, ...named(d.type, parse<Data>(one<{ data: string }>('SELECT data FROM queue WHERE id=?', d.queueId)?.data, {})), author: nickOf(d.authorId),
    reason: d.reason, reasonCode: d.reasonCode as ModDecision['reasonCode'], createdAt: d.createdAt, ...(d.takenBackAt ? { takenBack: { at: d.takenBackAt, why: d.takenBackWhy } } : {}),
  });
  const undoUntil = (d: DecisionRow) => new Date(Date.parse(d.createdAt) + RULES.undoMinutes * 60_000);

  // ---- The moderator ------------------------------------------------------------------------------

  app.get('/api/mod/queue', requireModerator, answer((_req, res) => {
    const me = String(res.locals.user.id);
    const list = withChecks(all<QueueRow>("SELECT * FROM queue WHERE status='PENDING' ORDER BY createdAt, rowid"));
    const mine = list.filter(x => !barred(x.item, x.d, me, x.now));
    return { items: mine.slice(0, 200).map(x => shown(x, me)), total: mine.length, others: list.length - mine.length, used: usedToday(me) };
  }));
  app.get('/api/mod/decisions', requireModerator, answer((_req, res) => {
    const me = String(res.locals.user.id);
    const rows = all<DecisionRow>('SELECT * FROM moderator_decisions WHERE moderatorId=? AND undoneAt IS NULL AND createdAt>=? ORDER BY createdAt DESC, rowid DESC LIMIT 200', me, ago(30 * DAY));
    return { items: rows.map(d => ({ ...decisionView(d), ...(!d.takenBackAt && undoUntil(d).getTime() > Date.now() ? { undoUntil: undoUntil(d).toISOString() } : {}) })), decisions: decisions30(me), takenBack: takenBack(me) };
  }));
  app.post('/api/mod/decide', requireModerator, limit, answer((req, res) => {
    const me = String(res.locals.user.id), action = req.body?.action as ModAction;
    if (!['APPROVE', 'REJECT', 'FORWARD'].includes(action)) throw new Refused(400, 'action', 'Nieprawidłowa decyzja.');
    return inTransaction(() => {
      const item = one<QueueRow>('SELECT * FROM queue WHERE id=?', String(req.body.id ?? ''));
      if (!item || item.status !== 'PENDING') throw new Refused(404, 'decided', 'Zgłoszenie jest już rozpatrzone lub nie istnieje.');
      const [x] = withChecks([item]), why = barred(item, x.d, me, x.now);
      if (why) throw new Refused(403, 'barred', 'To zgłoszenie rozpatruje administrator.');
      if (req.body.rev !== revOf(item)) throw new Refused(409, 'changed', 'To zgłoszenie się zmieniło. Sprawdź je jeszcze raz.');
      if (usedToday(me) >= RULES.decisionsPerDay) throw new Refused(429, 'dayLimit', 'Dzisiejszy limit decyzji jest wykorzystany.');
      if (aboutAuthorToday(me, item.userId!) >= RULES.perAuthorPerDay) throw new Refused(429, 'authorLimit', 'Dzisiejszy limit decyzji dla tej osoby jest wykorzystany.');
      const code = req.body.reasonCode, text = words(req.body.text);
      if (action === 'REJECT' && !isReason(kindOf(item.type), code)) throw new Refused(400, 'reason', 'Wybierz powód odrzucenia.');
      if (action === 'FORWARD' && text.length < RULES.noteMin) throw new Refused(400, 'note', 'Napisz, co ma sprawdzić administrator.');
      const reason = action === 'APPROVE' ? null : text || null, reasonCode = action === 'REJECT' ? String(code) : null;
      let state: Applied = {};
      if (action === 'FORWARD') db.prepare('UPDATE queue SET adminOnly=1 WHERE id=?').run(item.id);
      else {
        try { state = apply(item, action, { reason, reasonCode, keep: true }); } catch (e) { throw e instanceof Refused ? e : new Refused(400, 'apply', (e as Error).message); }
      }
      const d: DecisionRow = { id: randomUUID(), queueId: item.id, moderatorId: me, authorId: item.userId!, type: item.type, action, reason, reasonCode, state: JSON.stringify(state), createdAt: new Date().toISOString(), undoneAt: null, takenBackAt: null, takenBackWhy: null, purgedAt: null };
      db.prepare('INSERT INTO moderator_decisions(id,queueId,moderatorId,authorId,type,action,reason,reasonCode,state,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?)').run(d.id, d.queueId, d.moderatorId, d.authorId, d.type, d.action, d.reason, d.reasonCode, d.state, d.createdAt);
      log(String(res.locals.user.nick), `MOD_${action}`, item.id);
      if (action === 'APPROVE' && item.type === 'NEW_STATION') onStations();
      return { ok: true, decision: { ...decisionView(d), undoUntil: undoUntil(d).toISOString() }, used: usedToday(me) };
    });
  }));
  app.post('/api/mod/undo', requireModerator, limit, answer((req, res) => {
    const me = String(res.locals.user.id);
    return inTransaction(() => {
      const d = one<DecisionRow>('SELECT * FROM moderator_decisions WHERE id=? AND moderatorId=?', String(req.body?.id ?? ''), me);
      if (!d || d.undoneAt) throw new Refused(404, 'decided', 'Nie ma takiej decyzji.');
      if (d.takenBackAt) throw new Refused(409, 'decided', 'Tę decyzję cofnął już administrator.');
      if (undoUntil(d).getTime() <= Date.now()) throw new Refused(409, 'late', `Własną decyzję można cofnąć przez ${RULES.undoMinutes} minut.`);
      revert(d, false);
      db.prepare('UPDATE moderator_decisions SET undoneAt=? WHERE id=?').run(new Date().toISOString(), d.id);
      log(String(res.locals.user.nick), 'MOD_UNDO', d.queueId);
      if (d.action === 'APPROVE') onStations();
      return { ok: true, used: usedToday(me) };
    });
  }));

  // ---- Asking for the role --------------------------------------------------------------------------

  const requestOf = (userId: string) => {
    const r = one<{ status: string; createdAt: string; decidedAt: string | null }>('SELECT status, createdAt, decidedAt FROM moderator_requests WHERE userId=? ORDER BY createdAt DESC, rowid DESC LIMIT 1', userId);
    if (!r || r.status === 'GRANTED') return null;
    const again = r.status === 'REFUSED' ? Date.parse(r.decidedAt ?? r.createdAt) + RULES.askAgainDays * DAY : 0;
    return r.status === 'PENDING' ? { status: 'PENDING', createdAt: r.createdAt } : again > Date.now() ? { status: 'REFUSED', createdAt: r.createdAt, askAgain: new Date(again).toISOString() } : null;
  };
  const myStanding = (user: { id: string; role?: string }) => {
    const standing = standingOf(db, user.id), request = requestOf(user.id);
    return { ...standing, request, can: (user.role ?? 'USER') === 'USER' && !request && Object.values(standing.meets).every(Boolean) };
  };
  app.get('/api/my/moderator', requireUser, answer((_req, res) => myStanding(res.locals.user)));
  app.post('/api/my/moderator', requireUser, limit, answer((_req, res) => {
    const user = res.locals.user as { id: string; nick: string; role?: string };
    if (!myStanding(user).can) throw new Refused(403, 'conditions', 'Nie spełniasz jeszcze warunków albo prośba już czeka.');
    const id = randomUUID();
    db.prepare('INSERT INTO moderator_requests(id,userId,createdAt) VALUES(?,?,?)').run(id, user.id, new Date().toISOString());
    log(user.nick, 'MOD_REQUEST', id);
    return myStanding(user);
  }));

  // ---- The administrator (behind requireAdmin, like everything under /api/admin) -----------------------

  app.get('/api/admin/moderators', answer(() => {
    const team = all<{ id: string; nick: string; modSince: string | null; modSuspendedAt: string | null; modSuspendedWhy: string | null }>("SELECT id, nick, modSince, modSuspendedAt, modSuspendedWhy FROM users WHERE role='MODERATOR' ORDER BY modSince");
    // The newest decision of somebody whose last ten are mostly about one person.
    const flags = new Map<string, number>();
    for (const m of team) {
      const last = all<{ id: string; authorId: string }>('SELECT id, authorId FROM moderator_decisions WHERE moderatorId=? AND undoneAt IS NULL ORDER BY createdAt DESC, rowid DESC LIMIT 10', m.id);
      const most = Math.max(0, ...last.map(d => last.filter(o => o.authorId === d.authorId).length));
      if (last.length === 10 && most >= RULES.sameAuthorOf10) flags.set(last[0].id, most);
    }
    return {
      requests: all<{ id: string; userId: string; createdAt: string }>("SELECT id, userId, createdAt FROM moderator_requests WHERE status='PENDING' ORDER BY createdAt").map(r => ({ id: r.id, nick: nickOf(r.userId), createdAt: r.createdAt, ...standingOf(db, r.userId) })),
      team: team.map(m => ({ id: m.id, nick: m.nick, since: m.modSince, suspended: m.modSuspendedAt ? m.modSuspendedWhy ?? 'ADMIN' : null, decisions: decisions30(m.id), takenBack: takenBack(m.id) })),
      decisions: all<DecisionRow>('SELECT * FROM moderator_decisions WHERE undoneAt IS NULL AND createdAt>=? ORDER BY createdAt DESC, rowid DESC LIMIT 200', ago(RULES.restoreDays * DAY)).map(d => ({
        ...decisionView(d), by: nickOf(d.moderatorId), ...(flags.has(d.id) ? { sameAuthor: flags.get(d.id) } : {}), waiting: one<{ status: string }>('SELECT status FROM queue WHERE id=?', d.queueId)?.status === 'PENDING',
      })),
    };
  }));
  app.post('/api/admin/moderator-requests/:id', answer((req, res) => inTransaction(() => {
    const r = one<{ id: string; userId: string }>("SELECT id, userId FROM moderator_requests WHERE id=? AND status='PENDING'", String(req.params.id));
    if (!r || typeof req.body?.grant !== 'boolean') throw new Refused(404, 'decided', 'Ta prośba jest już rozpatrzona.');
    db.prepare('UPDATE moderator_requests SET status=?, decidedBy=?, decidedAt=? WHERE id=?').run(req.body.grant ? 'GRANTED' : 'REFUSED', String(res.locals.user.id), new Date().toISOString(), r.id);
    // A blocked account, or one that has a role already, does not get this one.
    if (req.body.grant) { if (!one("SELECT 1 FROM users WHERE id=? AND COALESCE(role,'USER')='USER'", r.userId)) throw new Refused(409, 'role', 'To konto ma już inną rolę albo jest zablokowane.'); changeRole(db, r.userId, 'MODERATOR'); }
    log(String(res.locals.user.nick), req.body.grant ? 'MOD_GRANT' : 'MOD_REFUSE', nickOf(r.userId));
  })));
  app.post('/api/admin/moderators/:id', answer((req, res) => inTransaction(() => {
    const id = String(req.params.id), now = new Date().toISOString(), action = req.body?.action;
    if (!one("SELECT 1 FROM users WHERE id=? AND role='MODERATOR'", id)) throw new Refused(404, 'role', 'To konto nie ma roli moderatora.');
    if (action === 'suspend') db.prepare("UPDATE users SET modSuspendedAt=COALESCE(modSuspendedAt,?), modSuspendedWhy=COALESCE(modSuspendedWhy,'ADMIN') WHERE id=?").run(now, id);
    // Back after a talk: what was taken back before no longer counts.
    else if (action === 'restore') db.prepare('UPDATE users SET modSuspendedAt=NULL, modSuspendedWhy=NULL, modCountFrom=? WHERE id=?').run(now, id);
    else if (action === 'remove') changeRole(db, id, 'USER');
    else throw new Refused(400, 'action', 'Nieprawidłowa decyzja.');
    log(String(res.locals.user.nick), `MOD_${String(action).toUpperCase()}`, nickOf(id));
  })));
  app.post('/api/admin/moderator-decisions/:id/take-back', answer((req, res) => inTransaction(() => {
    const d = one<DecisionRow>('SELECT * FROM moderator_decisions WHERE id=?', String(req.params.id)), now = new Date().toISOString();
    if (!d || d.undoneAt || d.takenBackAt || d.action === 'FORWARD') throw new Refused(404, 'decided', 'Tej decyzji nie można cofnąć.');
    if (d.createdAt < ago(RULES.restoreDays * DAY)) throw new Refused(409, 'late', 'Na cofnięcie tej decyzji jest już za późno.');
    revert(d, true);
    db.prepare('UPDATE moderator_decisions SET takenBackAt=?, takenBackBy=?, takenBackWhy=? WHERE id=?').run(now, String(res.locals.user.id), words(req.body?.why) || null, d.id);
    const n = takenBack(d.moderatorId);
    if (n >= RULES.takenBackMax) db.prepare("UPDATE users SET modSuspendedAt=COALESCE(modSuspendedAt,?), modSuspendedWhy=COALESCE(modSuspendedWhy,'TAKEN_BACK') WHERE id=? AND role='MODERATOR'").run(now, d.moderatorId);
    log(String(res.locals.user.nick), 'MOD_TAKE_BACK', d.queueId);
    if (d.action === 'APPROVE') onStations();
    return { ok: true, takenBack: n, suspended: n >= RULES.takenBackMax };
  })));

  return {
    purge,
    /** For the administrator's queue: who passed a submission on and why, or whose decision was taken back. */
    passedOn(queueId: string) {
      const d = one<DecisionRow>("SELECT * FROM moderator_decisions WHERE queueId=? AND undoneAt IS NULL AND (action='FORWARD' OR takenBackAt IS NOT NULL) ORDER BY rowid DESC LIMIT 1", queueId);
      return d ? { nick: nickOf(d.moderatorId), at: d.takenBackAt ?? d.createdAt, ...(d.takenBackAt ? { takenBack: d.action } : { note: d.reason }) } : undefined;
    },
    waitingRequests: () => number("SELECT COUNT(*) AS n FROM moderator_requests WHERE status='PENDING'"),
  };
}
