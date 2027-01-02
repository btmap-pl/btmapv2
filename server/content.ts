import type { DatabaseSync } from 'node:sqlite';
import { existsSync, unlinkSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pointsFor } from '../shared/moderation.ts';

/**
 * Comments and photos go through moderation like stations do: what a user adds, edits or deletes
 * waits in the queue until an administrator decides, and an administrator's own changes apply at
 * once. A comment or photo waiting for approval is shown only to its author. What a moderator refuses
 * is kept unseen ('REJECTED') as long as the refusal can be taken back (server/moderators.ts).
 */
export const CONTENT_TYPES = ['COMMENT', 'PHOTO', 'PHOTO_EDIT', 'PHOTO_MAIN', 'PHOTO_DELETE', 'COMMENT_DELETE', 'AVATAR'] as const;
export type ContentType = typeof CONTENT_TYPES[number];
export const isContentType = (type: unknown): type is ContentType => (CONTENT_TYPES as readonly unknown[]).includes(type);

export function ensureContentSchema(db: DatabaseSync) {
  for (const table of ['comments', 'photos']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    // Everything published before moderation existed counts as approved.
    if (!columns.some(c => c.name === 'status')) db.exec(`ALTER TABLE ${table} ADD COLUMN status TEXT NOT NULL DEFAULT 'APPROVED'`);
  }
}

interface Actor { id: string; nick: string }
interface QueueItem { id: string; type: string; data: unknown; userId?: unknown }

export function contentModeration(db: DatabaseSync) {
  const unlinkUpload = (url: string | null | undefined) => {
    if (!url) return;
    const file = resolve(process.cwd(), 'data', 'uploads', basename(url));
    if (existsSync(file)) { try { unlinkSync(file); } catch { /* already gone */ } }
  };

  /** Keeps one approved main photo per station while it has approved photos. */
  const ensureMain = (towerId: string) => {
    if (db.prepare("SELECT 1 FROM photos WHERE towerId=? AND isMain=1 AND status='APPROVED'").get(towerId)) return;
    const next = db.prepare("SELECT id FROM photos WHERE towerId=? AND status='APPROVED' ORDER BY createdAt DESC LIMIT 1").get(towerId) as { id: string } | undefined;
    if (next) db.prepare('UPDATE photos SET isMain = CASE WHEN id=? THEN 1 ELSE 0 END WHERE towerId=?').run(next.id, towerId);
  };

  const setMain = (towerId: string, photoId: string) =>
    db.prepare('UPDATE photos SET isMain = CASE WHEN id=? THEN 1 ELSE 0 END WHERE towerId=?').run(photoId, towerId);

  const removePhoto = (photoId: string) => {
    const photo = db.prepare('SELECT id, towerId, url FROM photos WHERE id=?').get(photoId) as { id: string; towerId: string; url: string } | undefined;
    if (!photo) return;
    db.prepare('DELETE FROM photos WHERE id=?').run(photo.id);
    db.prepare('UPDATE comments SET photoUrl=NULL WHERE photoUrl=?').run(photo.url);
    unlinkUpload(photo.url);
    ensureMain(photo.towerId);
  };

  const removeComment = (commentId: string) => {
    const comment = db.prepare('SELECT id, towerId, photoUrl FROM comments WHERE id=?').get(commentId) as { id: string; towerId: string; photoUrl?: string } | undefined;
    if (!comment) return;
    db.prepare('DELETE FROM comments WHERE id=?').run(comment.id);
    if (comment.photoUrl) {
      db.prepare('DELETE FROM photos WHERE url=?').run(comment.photoUrl);
      unlinkUpload(comment.photoUrl);
      ensureMain(comment.towerId);
    }
  };

  /** What the queue shows about the station a change is for. */
  const station = (towerId: string) => {
    const t = db.prepare('SELECT address, stationId, lat, lng, operators FROM towers WHERE id=?').get(towerId) as Record<string, unknown> | undefined;
    let operators: unknown = [];
    try { operators = JSON.parse(String(t?.operators || '[]')); } catch { /* keep empty */ }
    return { towerId, address: t?.address ?? '', stationId: t?.stationId ?? '', lat: t?.lat, lng: t?.lng, operators };
  };

  const enqueue = (type: ContentType, data: Record<string, unknown>, user: Actor) => {
    const id = randomUUID();
    db.prepare('INSERT INTO queue(id,type,data,userNick,createdAt,userId) VALUES(?,?,?,?,?,?)')
      .run(id, type, JSON.stringify({ ...(data.towerId ? station(String(data.towerId)) : {}), ...data }), user.nick, new Date().toISOString(), user.id);
    return id;
  };

  /** A change of [type] for [key]=[value] already waiting, so the same request is not queued twice. */
  const waiting = (type: ContentType, key: string, value: string) =>
    Boolean(db.prepare(`SELECT 1 FROM queue WHERE status='PENDING' AND type=? AND json_extract(data, '$.${key}')=?`).get(type, value));

  /** The author takes back something nobody has approved yet: it goes, and so does its queue entry. */
  const withdraw = (type: ContentType, key: string, value: string) =>
    db.prepare(`UPDATE queue SET status='WITHDRAWN' WHERE status='PENDING' AND type=? AND json_extract(data, '$.${key}')=?`).run(type, value);

  const points = (userId: unknown, n: number) => {
    if (userId) db.prepare('UPDATE users SET points = points + ? WHERE id = ?').run(n, String(userId));
  };

  const approve = (item: QueueItem) => {
    const d = (typeof item.data === 'string' ? JSON.parse(item.data) : item.data) as Record<string, any>;
    switch (item.type as ContentType) {
      case 'COMMENT':
        db.prepare("UPDATE comments SET status='APPROVED' WHERE id=?").run(d.commentId);
        if (d.photoUrl) { db.prepare("UPDATE photos SET status='APPROVED' WHERE url=?").run(d.photoUrl); ensureMain(d.towerId); }
        points(item.userId, pointsFor(item.type, d));
        break;
      case 'PHOTO':
        db.prepare("UPDATE photos SET status='APPROVED' WHERE id=?").run(d.photoId);
        if (d.makeMain) setMain(d.towerId, d.photoId); else ensureMain(d.towerId);
        points(item.userId, pointsFor(item.type, d));
        break;
      case 'PHOTO_EDIT':
        if ('caption' in d) db.prepare('UPDATE photos SET caption=? WHERE id=?').run(d.caption || null, d.photoId);
        if ('takenAt' in d) db.prepare('UPDATE photos SET takenAt=? WHERE id=?').run(d.takenAt || null, d.photoId);
        break;
      case 'PHOTO_MAIN':
        if (db.prepare("SELECT 1 FROM photos WHERE id=? AND status='APPROVED'").get(d.photoId)) setMain(d.towerId, d.photoId);
        break;
      case 'PHOTO_DELETE':
        removePhoto(d.photoId);
        break;
      case 'COMMENT_DELETE':
        removeComment(d.commentId);
        break;
      case 'AVATAR': {
        const user = db.prepare('SELECT avatar FROM users WHERE id=? AND avatarPending=?').get(String(item.userId), d.url) as { avatar: string | null } | undefined;
        if (!user) break;
        db.prepare('UPDATE users SET avatar=avatarPending, avatarPending=NULL WHERE id=?').run(String(item.userId));
        unlinkUpload(user.avatar);
        break;
      }
    }
  };

  /** Rejecting a new comment or photo removes it; a rejected edit or deletion changes nothing. */
  const reject = (item: QueueItem) => {
    const d = (typeof item.data === 'string' ? JSON.parse(item.data) : item.data) as Record<string, any>;
    if (item.type === 'COMMENT') removeComment(d.commentId);
    if (item.type === 'PHOTO') removePhoto(d.photoId);
    if (item.type === 'AVATAR') {
      db.prepare('UPDATE users SET avatarPending=NULL WHERE id=? AND avatarPending=?').run(String(item.userId), d.url);
      unlinkUpload(d.url);
    }
  };

  const dataOf = (item: QueueItem) => (typeof item.data === 'string' ? JSON.parse(item.data) : item.data) as Record<string, any>;
  /** A new comment or photo, with the picture of the comment, gets another state; false when its author has removed it. */
  const setState = (item: QueueItem, status: 'PENDING' | 'REJECTED') => {
    const d = dataOf(item);
    if (item.type !== 'COMMENT' && item.type !== 'PHOTO') return true;
    const found = item.type === 'COMMENT' ? db.prepare('UPDATE comments SET status=? WHERE id=?').run(status, d.commentId) : db.prepare('UPDATE photos SET status=?, isMain=0 WHERE id=?').run(status, d.photoId);
    if (!found.changes) return false;
    if (item.type === 'COMMENT' && d.photoUrl) db.prepare('UPDATE photos SET status=?, isMain=0 WHERE url=?').run(status, d.photoUrl);
    ensureMain(String(d.towerId));
    return true;
  };
  /** Refused, but kept: nobody sees it. */
  const hide = (item: QueueItem) => setState(item, 'REJECTED');
  /** Waiting again, after a decision was taken back. */
  const bringBack = (item: QueueItem) => setState(item, 'PENDING');

  /** The author's correction of a photo that still waits is what the queue shows too; false when nothing of theirs waits. */
  const correctWaiting = (photo: { id: string; url: string }, changes: { caption?: string; takenAt?: string | null }) => {
    const row = db.prepare(`SELECT id, data FROM queue WHERE status='PENDING' AND ((type='PHOTO' AND json_extract(data,'$.photoId')=?) OR (type='COMMENT' AND json_extract(data,'$.photoUrl')=?))`).get(photo.id, photo.url) as { id: string; data: string } | undefined;
    if (!row) return false;
    db.prepare('UPDATE queue SET data=? WHERE id=?').run(JSON.stringify({ ...JSON.parse(row.data), ...changes }), row.id);
    return true;
  };

  return { removePhoto, removeComment, ensureMain, setMain, enqueue, waiting, withdraw, approve, reject, hide, bringBack, correctWaiting, unlinkUpload };
}
