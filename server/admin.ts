import type { Express, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { existsSync, unlinkSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { COVERAGE_NETWORKS } from './coverage.ts';
import { changeRole } from './moderators.ts';

/**
 * Admin panel API (mounted under /api/admin, behind requireAdmin): an overview of the service,
 * user management, the moderation history, comments, coverage data and manual syncs.
 */

/** A background job an admin can start by hand (UKE registry, radio links, SI2PEM). */
export interface SyncJob { syncNow(force?: boolean): Promise<unknown> }
export type SyncJobs = Partial<Record<'uke' | 'radiolines' | 'si2pem', SyncJob>>;

export const USER_ROLES = ['USER', 'MODERATOR', 'ADMIN', 'BLOCKED'] as const;
type Role = typeof USER_ROLES[number];

interface JobState { running: boolean; startedAt?: string; finishedAt?: string; error?: string }

const META_KEYS = [
  'ukeSyncAttemptAt', 'ukeSyncedAt', 'ukeRegistryDate', 'ukeSyncError',
  'radiolinesUpdatedAt', 'radiolinesCount', 'radiolinesSnapshotDate',
  'pemPlansCheckedAt', 'pemPlansAttemptAt', 'pemPlansError',
];

const count = (db: DatabaseSync, sql: string, ...args: (string | number)[]) =>
  Number((db.prepare(sql).get(...args) as { n?: number } | undefined)?.n ?? 0);

const days = (n: number) => new Date(Date.now() - n * 86400000).toISOString();

export function registerAdminRoutes(
  app: Express,
  db: DatabaseSync,
  { version = null, syncs = {}, onDataChanged, log, moderatorRequests }: { version?: string | null; syncs?: SyncJobs; onDataChanged: () => void; log: (nick: string, action: string, target: string) => void; moderatorRequests: () => number },
) {
  const jobs: Record<string, JobState> = {};
  const startedAt = Date.now();
  const actor = (res: Response) => String(res.locals.user.nick);

  app.get('/api/admin/overview', (_req, res) => {
    const towers = db.prepare("SELECT COALESCE(source,'BTMAP') AS source, COUNT(*) AS n FROM towers WHERE status='APPROVED' GROUP BY 1 ORDER BY 2 DESC").all();
    const queue = db.prepare("SELECT type, COUNT(*) AS n FROM queue WHERE status='PENDING' GROUP BY type").all();
    const coverage = db.prepare('SELECT operator, COUNT(*) AS cells, SUM(samples) AS samples, MAX(updated) AS updated FROM coverage GROUP BY operator ORDER BY cells DESC').all();
    const metadata = Object.fromEntries(
      (db.prepare(`SELECT key, value FROM metadata WHERE key IN (${META_KEYS.map(() => '?').join(',')})`).all(...META_KEYS) as Array<{ key: string; value: string }>)
        .map(r => [r.key, r.value]),
    );
    const page = db.prepare('PRAGMA page_count').get() as { page_count: number };
    const size = db.prepare('PRAGMA page_size').get() as { page_size: number };
    const memory = process.memoryUsage();
    res.json({
      users: {
        total: count(db, 'SELECT COUNT(*) AS n FROM users'),
        new7d: count(db, 'SELECT COUNT(*) AS n FROM users WHERE createdAt>=?', days(7)),
        admins: count(db, "SELECT COUNT(*) AS n FROM users WHERE role='ADMIN'"),
        blocked: count(db, "SELECT COUNT(*) AS n FROM users WHERE role='BLOCKED'"),
        google: count(db, 'SELECT COUNT(*) AS n FROM users WHERE googleId IS NOT NULL'),
        online: count(db, 'SELECT COUNT(DISTINCT userId) AS n FROM sessions WHERE expiresAt>?', Date.now()),
      },
      queue: {
        pending: queue,
        moderatorRequests: moderatorRequests(),
        approved30d: count(db, "SELECT COUNT(*) AS n FROM queue WHERE status='APPROVED' AND createdAt>=?", days(30)),
        rejected30d: count(db, "SELECT COUNT(*) AS n FROM queue WHERE status='REJECTED' AND createdAt>=?", days(30)),
      },
      towers,
      content: {
        comments: count(db, "SELECT COUNT(*) AS n FROM comments WHERE status<>'REJECTED'"),
        comments7d: count(db, "SELECT COUNT(*) AS n FROM comments WHERE status<>'REJECTED' AND createdAt>=?", days(7)),
        photos: count(db, "SELECT COUNT(*) AS n FROM photos WHERE status<>'REJECTED'"),
        radiolines: count(db, 'SELECT COUNT(*) AS n FROM radiolines'),
        changes7d: count(db, 'SELECT COUNT(*) AS n FROM tower_history WHERE createdAt>=?', days(7)),
      },
      coverage,
      metadata,
      jobs,
      system: {
        version,
        node: process.version,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        memoryMb: Math.round(memory.rss / 1048576),
        databaseMb: Math.round((page.page_count * size.page_size) / 1048576),
        syncs: Object.keys(syncs),
      },
    });
  });

  // ---- Users --------------------------------------------------------------------------------

  app.get('/api/admin/users', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const like = `%${q}%`;
    res.json(db.prepare(`
      SELECT u.id, u.email, u.nick, u.role, u.points, u.createdAt, u.googleId IS NOT NULL AS google,
        (SELECT COUNT(*) FROM queue WHERE userId=u.id) AS submissions,
        (SELECT COUNT(*) FROM queue WHERE userId=u.id AND status='APPROVED') AS approved,
        (SELECT COUNT(*) FROM comments WHERE userNick=u.nick) AS comments,
        (SELECT MAX(expiresAt) FROM sessions WHERE userId=u.id) AS sessionUntil
      FROM users u
      WHERE (?='' OR u.nick LIKE ? OR u.email LIKE ?)
      ORDER BY u.createdAt DESC LIMIT 200`).all(q, like, like));
  });

  app.patch('/api/admin/users/:id', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const user = db.prepare('SELECT id, nick, role FROM users WHERE id=?').get(id) as { id: string; nick: string; role: string } | undefined;
    if (!user) return res.status(404).json({ error: 'Nie znaleziono użytkownika.' });
    const role = req.body.role as Role | undefined;
    const points = req.body.points;
    if (role !== undefined) {
      if (!USER_ROLES.includes(role)) return res.status(400).json({ error: 'Nieznana rola.' });
      if (id === res.locals.user.id && role !== 'ADMIN') return res.status(400).json({ error: 'Nie możesz odebrać uprawnień samemu sobie.' });
      if (user.role === 'ADMIN' && role !== 'ADMIN' && count(db, "SELECT COUNT(*) AS n FROM users WHERE role='ADMIN'") <= 1) {
        return res.status(400).json({ error: 'Musi zostać co najmniej jeden administrator.' });
      }
      changeRole(db, id, role);
      // A blocked account is signed out everywhere at once.
      if (role === 'BLOCKED') db.prepare('DELETE FROM sessions WHERE userId=?').run(id);
      log(actor(res), `ROLE_${role}`, user.nick);
    }
    if (points !== undefined) {
      const value = Number(points);
      if (!Number.isInteger(value) || value < 0 || value > 1_000_000) return res.status(400).json({ error: 'Punkty muszą być liczbą całkowitą od 0.' });
      db.prepare('UPDATE users SET points=? WHERE id=?').run(value, id);
      log(actor(res), 'POINTS', `${user.nick}: ${value}`);
    }
    res.json(db.prepare('SELECT id, email, nick, role, points FROM users WHERE id=?').get(id));
  });

  app.post('/api/admin/users/:id/logout', (req, res) => {
    const id = String(req.params.id);
    const removed = db.prepare('DELETE FROM sessions WHERE userId=?').run(id).changes;
    log(actor(res), 'LOGOUT_USER', id);
    res.json({ ok: true, sessions: Number(removed) });
  });

  // ---- Moderation history -------------------------------------------------------------------

  app.get('/api/admin/history', (req, res) => {
    const status = req.query.status === 'REJECTED' ? 'REJECTED' : req.query.status === 'APPROVED' ? 'APPROVED' : null;
    const rows = db.prepare(`SELECT id, type, data, userNick, status, createdAt, reason, reasonCode,
      (SELECT u.nick FROM moderator_decisions d JOIN users u ON u.id=d.moderatorId WHERE d.queueId=queue.id AND d.action<>'FORWARD' AND d.undoneAt IS NULL AND d.takenBackAt IS NULL LIMIT 1) AS moderator FROM queue WHERE status!='PENDING' ${status ? 'AND status=?' : ''} ORDER BY createdAt DESC LIMIT 100`)
      .all(...(status ? [status] : []));
    res.json(rows.map(r => ({ ...r, data: JSON.parse(String(r.data || '{}')) })));
  });

  // ---- Comments -----------------------------------------------------------------------------

  app.get('/api/admin/comments', (_req, res) => {
    res.json(db.prepare(`SELECT c.id, c.towerId, c.userNick, c.text, c.photoUrl, c.createdAt, t.address
      FROM comments c LEFT JOIN towers t ON t.id=c.towerId WHERE c.status<>'REJECTED' ORDER BY c.createdAt DESC LIMIT 100`).all());
  });

  app.delete('/api/admin/comments/:id', (req, res) => {
    const comment = db.prepare('SELECT id, photoUrl, userNick FROM comments WHERE id=?').get(String(req.params.id)) as { id: string; photoUrl?: string; userNick: string } | undefined;
    if (!comment) return res.status(404).json({ error: 'Nie znaleziono komentarza.' });
    db.prepare('DELETE FROM comments WHERE id=?').run(comment.id);
    if (comment.photoUrl) {
      const file = resolve(process.cwd(), 'data', 'uploads', basename(comment.photoUrl));
      if (existsSync(file)) { try { unlinkSync(file); } catch { /* already gone */ } }
      db.prepare('DELETE FROM photos WHERE url=?').run(comment.photoUrl);
    }
    log(actor(res), 'DELETE_COMMENT', `${comment.userNick}: ${comment.id}`);
    res.json({ ok: true });
  });

  // ---- Coverage -----------------------------------------------------------------------------

  app.delete('/api/admin/coverage/:operator', (req, res) => {
    const operator = String(req.params.operator);
    if (!COVERAGE_NETWORKS.some(n => n.operator === operator)) return res.status(400).json({ error: 'Nieznany operator.' });
    const removed = db.prepare('DELETE FROM coverage WHERE operator=?').run(operator).changes;
    db.prepare("INSERT INTO coverage_meta(key,value) VALUES('version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(Date.now()));
    log(actor(res), 'DELETE_COVERAGE', `${operator}: ${removed}`);
    onDataChanged();
    res.json({ ok: true, removed: Number(removed) });
  });

  // ---- Maintenance --------------------------------------------------------------------------

  app.post('/api/admin/sync/:job', (req, res) => {
    const name = String(req.params.job) as keyof SyncJobs;
    const job = syncs[name];
    if (!job) return res.status(404).json({ error: 'Ta synchronizacja nie jest dostępna na tym serwerze.' });
    if (jobs[name]?.running) return res.status(409).json({ error: 'Synchronizacja już trwa.' });
    jobs[name] = { running: true, startedAt: new Date().toISOString() };
    log(actor(res), 'SYNC', name);
    void job.syncNow(req.body?.force === true)
      .then(() => { jobs[name] = { ...jobs[name], running: false, finishedAt: new Date().toISOString() }; onDataChanged(); })
      .catch(e => { jobs[name] = { ...jobs[name], running: false, finishedAt: new Date().toISOString(), error: (e as Error).message }; });
    res.status(202).json(jobs[name]);
  });

  app.post('/api/admin/cache/clear', (_req, res) => {
    onDataChanged();
    log(actor(res), 'CLEAR_CACHE', 'stats');
    res.json({ ok: true });
  });

  app.post('/api/admin/sessions/cleanup', (_req, res) => {
    const removed = db.prepare('DELETE FROM sessions WHERE expiresAt<=?').run(Date.now()).changes;
    res.json({ ok: true, removed: Number(removed) });
  });
}
