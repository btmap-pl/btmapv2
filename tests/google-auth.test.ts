import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { generateKeyPairSync, sign, type JsonWebKey } from 'node:crypto';
import { openDatabase } from '../server/database.ts';
import { createApp } from '../server/app.ts';
import { ensureGoogleSchema, googleAccount, verifyGoogleIdToken } from '../server/googleAuth.ts';

const CLIENT = 'test-client.apps.googleusercontent.com';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...(publicKey.export({ format: 'jwk' }) as JsonWebKey), kid: 'k1' };
const keys = async () => [jwk];
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

function token(claims: Record<string, unknown>, { kid = 'k1', key = privateKey } = {}) {
  const head = b64({ alg: 'RS256', kid, typ: 'JWT' });
  const body = b64({
    iss: 'https://accounts.google.com', aud: CLIENT, sub: '1001', email: 'Jan@Example.com', email_verified: true,
    name: 'Jan Kowalski', exp: Math.floor(Date.now() / 1000) + 600, ...claims,
  });
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`;
}

test('google id tokens are checked for signature, audience, expiry and a verified e-mail', async () => {
  const claims = await verifyGoogleIdToken(token({}), CLIENT, keys);
  assert.deepEqual(claims, { sub: '1001', email: 'jan@example.com', name: 'Jan Kowalski', given_name: undefined });
  await assert.rejects(verifyGoogleIdToken(token({ aud: 'other' }), CLIENT, keys), /innej aplikacji/);
  await assert.rejects(verifyGoogleIdToken(token({ exp: Math.floor(Date.now() / 1000) - 3600 }), CLIENT, keys), /wygasł/);
  await assert.rejects(verifyGoogleIdToken(token({ email_verified: false }), CLIENT, keys), /potwierdzonego/);
  await assert.rejects(verifyGoogleIdToken(token({ iss: 'evil.example' }), CLIENT, keys), /Nieprawidłowy/);
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  await assert.rejects(verifyGoogleIdToken(token({}, { key: other }), CLIENT, keys), /Nieprawidłowy/);
  await assert.rejects(verifyGoogleIdToken(token({}, { kid: 'nope' }), CLIENT, keys), /Nieprawidłowy/);
  await assert.rejects(verifyGoogleIdToken('not.a.jwt', CLIENT, keys), /Nieprawidłowy/);
});

test('google sign-in links the account with the same e-mail and takes over its password', () => {
  const db = openDatabase(':memory:'); ensureGoogleSchema(db);
  db.prepare("INSERT INTO users(id,email,nick,password,createdAt) VALUES ('u1','jan@example.com','Jan','hash','2026-01-01')").run();
  db.prepare("INSERT INTO sessions VALUES ('old','u1',?)").run(Date.now() + 1e6);
  const first = googleAccount(db, { sub: '1001', email: 'jan@example.com', name: 'Jan' });
  assert.deepEqual(first, { id: 'u1', created: false, linked: true });
  assert.deepEqual({ ...db.prepare("SELECT password, googleId FROM users WHERE id='u1'").get() }, { password: null, googleId: '1001' });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE userId='u1'").get()!.n, 0);
  assert.deepEqual(googleAccount(db, { sub: '1001', email: 'jan@example.com' }), { id: 'u1', created: false, linked: false });
  // A new Google user gets an account; a taken nick gets a number.
  const anna = googleAccount(db, { sub: '2002', email: 'anna@example.com', name: 'Jan' });
  assert.equal(anna.created, true);
  assert.equal(db.prepare('SELECT nick FROM users WHERE id=?').get(anna.id)!.nick, 'Jan 2');
  db.close();
});

test('google sign-in api starts a session', async () => {
  const db = openDatabase(':memory:');
  const server = createApp(db, undefined, { googleClientId: CLIENT, googleKeys: keys }).listen(0); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  assert.deepEqual(await (await fetch(`${base}/api/auth/config`)).json(), { googleClientId: CLIENT });
  const bad = await fetch(`${base}/api/auth/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: token({ aud: 'x' }) }) });
  assert.equal(bad.status, 401);
  const res = await fetch(`${base}/api/auth/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: token({}) }) });
  assert.equal(res.status, 201);
  const cookie = res.headers.get('set-cookie')!.split(';')[0];
  const me = await (await fetch(`${base}/api/auth/me`, { headers: { cookie } })).json();
  assert.equal(me.email, 'jan@example.com');
  assert.equal(me.nick, 'Jan Kowalski');
  // The password login cannot be used for an account without a password.
  const pw = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'jan@example.com', password: 'anything' }) });
  assert.equal(pw.status, 401);
  server.close(); db.close();
});

test('google sign-in is off without a client id', async () => {
  const db = openDatabase(':memory:');
  const server = createApp(db, undefined, { googleClientId: '' }).listen(0); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  assert.deepEqual(await (await fetch(`${base}/api/auth/config`)).json(), { googleClientId: null });
  assert.equal((await fetch(`${base}/api/auth/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 404);
  server.close(); db.close();
});
