import type { Express, NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { AVATAR_SIDE, cleanNick, COUNTRY_CODES, SOCIAL_NETWORKS, socialLink } from '../shared/profile.ts';
import type { contentModeration } from './content.ts';

/**
 * A user's public profile: nick, photo, country and links to social media. Everything but the nick
 * is optional. A profile photo waits for an administrator like every other photo; until then only
 * its owner sees it.
 */
export function ensureProfileSchema(db: DatabaseSync) {
  const columns = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  for (const name of ['avatarPending', 'country', 'links']) {
    if (!columns.some(c => c.name === name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} TEXT`);
  }
  db.exec("CREATE INDEX IF NOT EXISTS towers_author ON towers(addedBy) WHERE source='BTMAP'");
}

/** Only photos kept here are shown, never an address from elsewhere. */
const ownPhoto = (url: unknown) => (typeof url === 'string' && url.startsWith('/api/uploads/') ? url : null);

const linksOf = (row: Record<string, unknown>): Record<string, string> => {
  try { return JSON.parse(String(row.links || '{}')) as Record<string, string>; } catch { return {}; }
};

/** The part of an account others may see. */
export const shownProfile = (row: Record<string, unknown>) => ({ avatar: ownPhoto(row.avatar), country: row.country ?? null, links: linksOf(row) });

/** The author's photo for rows (c) that name them by nick; a blocked account shows none. */
export const AUTHOR_PHOTO = "(SELECT u.avatar FROM users u WHERE u.nick=c.userNick AND COALESCE(u.role,'USER')<>'BLOCKED' LIMIT 1) AS userAvatar";

/** Comments, photos and stations name their author by nick, and the nick says whose they are. */
const AUTHORED: Array<[table: string, column: string]> = [
  ['comments', 'userNick'], ['photos', 'userNick'], ['tower_history', 'userNick'], ['queue', 'userNick'], ['logs', 'userNick'], ['towers', 'addedBy'], ['node_links', 'addedBy'],
];

interface Services {
  requireUser: (req: Request, res: Response, next: NextFunction) => unknown;
  limit: (req: Request, res: Response, next: NextFunction) => unknown;
  publicUser: (row: Record<string, unknown>) => unknown;
  storeImage: (imageBase64: string, id: string, square?: number) => Promise<{ url: string } | { error: string }>;
  content: ReturnType<typeof contentModeration>;
  log: (nick: string, action: string, target: string) => void;
  newId: () => string;
}

export function registerProfileRoutes(app: Express, db: DatabaseSync, { requireUser, limit, publicUser, storeImage, content, log, newId }: Services) {
  const row = (id: string) => db.prepare('SELECT * FROM users WHERE id=?').get(id) as Record<string, unknown>;

  /** Free: no other account has it, in any letter case, and nothing of somebody else's is signed with it. */
  const nickTaken = (nick: string, id: string) => {
    const same = nick.toLowerCase();
    if ((db.prepare('SELECT nick FROM users WHERE id<>?').all(id) as Array<{ nick: string }>).some(u => u.nick?.toLowerCase() === same)) return true;
    return nick.toLowerCase() !== String(row(id).nick).toLowerCase() && AUTHORED.some(([table, column]) => db.prepare(`SELECT 1 FROM ${table} WHERE ${column}=? LIMIT 1`).get(nick));
  };

  app.post('/api/my/profile', requireUser, limit, (req, res) => {
    const id = String(res.locals.user.id), before = String(res.locals.user.nick), body = req.body ?? {};
    const changes: Record<string, string | number | null> = {};
    if (body.nick !== undefined && body.nick !== before) {
      const nick = cleanNick(body.nick);
      if (!nick) return res.status(400).json({ error: 'Nick może mieć od 2 do 40 znaków: litery, cyfry, spacje, kropki, myślniki i podkreślenia.', field: 'nick' });
      if (nick !== before) {
        if (nickTaken(nick, id)) return res.status(409).json({ error: 'Ta nazwa użytkownika jest już zajęta.', field: 'nick' });
        changes.nick = nick;
      }
    }
    if (body.country !== undefined) {
      if (body.country && !COUNTRY_CODES.includes(body.country)) return res.status(400).json({ error: 'Nieznany kraj.', field: 'country' });
      changes.country = body.country || null;
    }
    if (body.links !== undefined) {
      const links: Record<string, string> = {};
      for (const { id: network, label } of SOCIAL_NETWORKS) {
        const link = socialLink(network, body.links?.[network] ?? '');
        if (link === null) return res.status(400).json({ error: `${label}: wpisz nick albo link do profilu w tym serwisie.`, field: network });
        if (link) links[network] = link;
      }
      changes.links = Object.keys(links).length ? JSON.stringify(links) : null;
    }
    // Being named at the stations their phone measured tells where they were: only when they turn it on.
    if (typeof body.showHelp === 'boolean') changes.showHelp = body.showHelp ? 1 : 0;
    // The same goes for stations of their routes that moderators see.
    if (typeof body.shareFound === 'boolean') changes.shareFound = body.shareFound ? 1 : 0;
    db.exec('BEGIN');
    try {
      for (const [column, value] of Object.entries(changes)) db.prepare(`UPDATE users SET ${column}=? WHERE id=?`).run(value, id);
      if (changes.nick) {
        // Everything the user has sent goes with them: otherwise whoever took the old nick next would own it.
        for (const [table, column] of AUTHORED) db.prepare(`UPDATE ${table} SET ${column}=? WHERE ${column}=?`).run(changes.nick, before);
        log(String(changes.nick), 'ZMIANA_NICKU', `${before} → ${changes.nick}`);
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      console.error('[profile]', e);
      return res.status(500).json({ error: 'Nie udało się zapisać profilu.' });
    }
    res.json(publicUser(row(id)));
  });

  /** A photo that waits is replaced or withdrawn together with its place in the queue. */
  const dropPending = (id: string) => {
    const { avatarPending } = row(id);
    if (!avatarPending) return;
    content.withdraw('AVATAR', 'url', String(avatarPending));
    db.prepare('UPDATE users SET avatarPending=NULL WHERE id=?').run(id);
    content.unlinkUpload(String(avatarPending));
  };

  app.post('/api/my/avatar', requireUser, limit, async (req, res) => {
    const user = res.locals.user as { id: string; nick: string; role: string };
    if (typeof req.body?.imageBase64 !== 'string' || !req.body.imageBase64) return res.status(400).json({ error: 'Wybierz zdjęcie.' });
    const stored = await storeImage(req.body.imageBase64, newId(), AVATAR_SIDE);
    if ('error' in stored) return res.status(400).json({ error: stored.error });
    dropPending(user.id);
    if (user.role === 'ADMIN') {
      const old = row(user.id).avatar;
      db.prepare('UPDATE users SET avatar=? WHERE id=?').run(stored.url, user.id);
      content.unlinkUpload(ownPhoto(old));
    } else {
      db.prepare('UPDATE users SET avatarPending=? WHERE id=?').run(stored.url, user.id);
      content.enqueue('AVATAR', { url: stored.url }, user);
    }
    res.status(201).json(publicUser(row(user.id)));
  });

  // One's own photo goes at once: nobody has to agree to that.
  app.delete('/api/my/avatar', requireUser, (_req, res) => {
    const id = String(res.locals.user.id), { avatar } = row(id);
    dropPending(id);
    db.prepare('UPDATE users SET avatar=NULL WHERE id=?').run(id);
    content.unlinkUpload(ownPhoto(avatar));
    res.json(publicUser(row(id)));
  });

  /** What anyone sees after clicking a nick: what the user filled in, and how much of theirs is published. */
  app.get('/api/users/:nick', (req, res) => {
    const user = db.prepare("SELECT nick,avatar,country,links FROM users WHERE nick=? AND COALESCE(role,'USER')<>'BLOCKED'").get(String(req.params.nick)) as Record<string, unknown> | undefined;
    if (!user) return res.status(404).json({ error: 'Nie ma takiego profilu.' });
    const count = (sql: string) => Number((db.prepare(sql).get(String(user.nick)) as { n: number }).n);
    res.json({
      nick: user.nick, ...shownProfile(user),
      stations: count("SELECT COUNT(*) AS n FROM towers WHERE addedBy=? AND source='BTMAP' AND status='APPROVED'"),
      photos: count("SELECT COUNT(*) AS n FROM photos WHERE userNick=? AND status='APPROVED'"),
      comments: count("SELECT COUNT(*) AS n FROM comments WHERE userNick=? AND status='APPROVED'"),
    });
  });
}
