import type { DatabaseSync } from 'node:sqlite';
import { createPublicKey, randomUUID, verify, type JsonWebKey } from 'node:crypto';

/**
 * Sign-in with Google: the browser gets an ID token from Google Identity Services and sends it
 * here. The token is a JWT signed by Google (RS256); it is checked against Google's published
 * keys, our client ID, the issuer, expiry and a verified e-mail before an account is used.
 */

export interface GoogleClaims {
  sub: string;
  email: string;
  name?: string;
  given_name?: string;
}

type Jwk = JsonWebKey & { kid?: string };
export type GoogleKeyProvider = () => Promise<Jwk[]>;

const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
let cachedKeys: { keys: Jwk[]; until: number } | null = null;

/** Google's signing keys, cached for as long as Google's Cache-Control allows (at least a minute). */
export const googleKeys: GoogleKeyProvider = async () => {
  if (cachedKeys && cachedKeys.until > Date.now()) return cachedKeys.keys;
  const res = await fetch(CERTS_URL);
  if (!res.ok) throw new Error('Nie udało się pobrać kluczy Google.');
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 3600);
  const { keys } = (await res.json()) as { keys: Jwk[] };
  cachedKeys = { keys, until: Date.now() + Math.max(60, maxAge) * 1000 };
  return keys;
};

const b64url = (part: string) => Buffer.from(part, 'base64url');

/** Verifies a Google ID token for [clientId]; throws with a user-facing message when it is not valid. */
export async function verifyGoogleIdToken(token: string, clientId: string, keys: GoogleKeyProvider = googleKeys, now = Date.now()): Promise<GoogleClaims> {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('Nieprawidłowy token Google.');
  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(b64url(parts[0]).toString('utf8'));
    claims = JSON.parse(b64url(parts[1]).toString('utf8'));
  } catch {
    throw new Error('Nieprawidłowy token Google.');
  }
  if (header.alg !== 'RS256') throw new Error('Nieprawidłowy token Google.');
  const jwk = (await keys()).find(k => k.kid === header.kid);
  if (!jwk) throw new Error('Nieprawidłowy token Google.');
  const signed = verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: 'jwk' }), b64url(parts[2]));
  if (!signed) throw new Error('Nieprawidłowy token Google.');
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com') throw new Error('Nieprawidłowy token Google.');
  if (claims.aud !== clientId) throw new Error('Token Google jest dla innej aplikacji.');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < now - 60_000) throw new Error('Token Google wygasł. Zaloguj się ponownie.');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('Nieprawidłowy token Google.');
  if (typeof claims.email !== 'string' || (claims.email_verified !== true && claims.email_verified !== 'true')) {
    throw new Error('Konto Google nie ma potwierdzonego adresu e-mail.');
  }
  return {
    sub: claims.sub,
    email: claims.email.toLowerCase(),
    name: typeof claims.name === 'string' ? claims.name : undefined,
    given_name: typeof claims.given_name === 'string' ? claims.given_name : undefined,
  };
}

export function ensureGoogleSchema(db: DatabaseSync) {
  const columns = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!columns.some(c => c.name === 'googleId')) db.exec('ALTER TABLE users ADD COLUMN googleId TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_google ON users(googleId) WHERE googleId IS NOT NULL');
}

/** A free nick from the Google name: letters, digits, spaces, dots, dashes; a number added if taken. */
function freeNick(db: DatabaseSync, claims: GoogleClaims): string {
  const raw = (claims.name || claims.given_name || claims.email.split('@')[0]).normalize('NFC');
  const base = raw.replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 34) || 'Użytkownik';
  const taken = (nick: string) => db.prepare('SELECT 1 FROM users WHERE nick=? COLLATE NOCASE').get(nick);
  let nick = base.length >= 2 ? base : `${base}_btmap`;
  for (let i = 2; taken(nick); i++) nick = `${base.slice(0, 34)} ${i}`;
  return nick;
}

/**
 * The account for a verified Google sign-in: the one already linked to this Google account, else
 * the one with the same (Google-verified) e-mail, which gets linked, else a new account without
 * a password. Returns the user's id.
 *
 * Registration does not confirm e-mail addresses, so an account with this address may have been
 * created by someone else. Google has just proved who owns the address, so linking clears the
 * old password and ends the account's other sessions; the owner signs in with Google from then on.
 */
export function googleAccount(db: DatabaseSync, claims: GoogleClaims): { id: string; created: boolean; linked: boolean } {
  const linked = db.prepare('SELECT id FROM users WHERE googleId=?').get(claims.sub) as { id: string } | undefined;
  if (linked) return { id: linked.id, created: false, linked: false };
  const byEmail = db.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').get(claims.email) as { id: string } | undefined;
  if (byEmail) {
    db.prepare('UPDATE users SET googleId=?, password=NULL WHERE id=?').run(claims.sub, byEmail.id);
    db.prepare('DELETE FROM sessions WHERE userId=?').run(byEmail.id);
    return { id: byEmail.id, created: false, linked: true };
  }
  const id = randomUUID();
  db.prepare('INSERT INTO users(id,email,nick,password,createdAt,googleId) VALUES (?,?,?,?,?,?)')
    .run(id, claims.email, freeNick(db, claims), null, new Date().toISOString(), claims.sub);
  return { id, created: true, linked: false };
}
