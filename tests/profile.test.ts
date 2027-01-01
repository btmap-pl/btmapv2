import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {basename, resolve} from 'node:path';
import sharp from 'sharp';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';
import {cleanNick, COUNTRY_CODES, socialLink, socialName} from '../shared/profile.ts';

const file = (url: string) => resolve(process.cwd(), 'data', 'uploads', basename(url));
/** A detailed picture, so that its size says something about the compression. */
const photo = async (seed = 1) => {
  const w = 900, h = 1200, px = Buffer.alloc(w * h * 3);
  for (let i = 0; i < px.length; i++) px[i] = (Math.sin(i * 0.00071 * seed) + Math.sin(i * 0.013)) * 60 + 128;
  return `data:image/jpeg;base64,${(await sharp(px, {raw: {width: w, height: h, channels: 3}}).jpeg({quality: 90}).toBuffer()).toString('base64')}`;
};

async function service() {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
  const as = (cookie: string) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, {method, headers: {'Content-Type': 'application/json', cookie}, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, body: await r.json().catch(() => null) as any};
  };
  const register = async (nick: string, email = `${Math.random()}@example.com`) => {
    const r = await fetch(base + '/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email, nick, password: 'long-password-123'})});
    return {status: r.status, call: as(r.headers.get('set-cookie')?.split(';')[0] ?? '')};
  };
  const user = (await register('Autor', 'autor@example.com')).call, admin = (await register('Szef')).call;
  db.prepare("UPDATE users SET role='ADMIN' WHERE nick='Szef'").run();
  return {db, server, user, admin, guest: as(''), register};
}

test('a profile photo waits for approval, is a small WebP, and leaves no old files behind', async () => {
  const {server, user, admin, guest} = await service();
  const made: string[] = [];
  try {
    assert.equal((await guest('POST', '/my/avatar', {imageBase64: await photo()})).status, 401);
    assert.equal((await user('POST', '/my/avatar', {imageBase64: 'data:image/png;base64,AAAA'})).status, 400);
    const sent = await user('POST', '/my/avatar', {imageBase64: await photo()});
    assert.equal(sent.status, 201);
    const first = sent.body.avatarPending; made.push(first);
    assert.equal(sent.body.avatar, null);
    const meta = await sharp(readFileSync(file(first))).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height, meta.exif], ['webp', 256, 256, undefined]);
    assert.ok(statSync(file(first)).size < 40_000, `${statSync(file(first)).size} bytes`);
    // Nobody else sees it yet.
    assert.equal((await guest('GET', '/users/Autor')).body.avatar, null);

    // A second photo takes the place of the first, also in the queue.
    const second = (await user('POST', '/my/avatar', {imageBase64: await photo(2)})).body.avatarPending; made.push(second);
    assert.equal(existsSync(file(first)), false);
    const queue = (await admin('GET', '/admin/queue')).body;
    assert.deepEqual(queue.map((i: any) => [i.type, i.userNick, i.data]), [['AVATAR', 'Autor', {url: second}]]);
    assert.equal((await admin('POST', '/admin/moderate', {id: queue[0].id, action: 'APPROVE'})).status, 200);
    assert.deepEqual([(await user('GET', '/auth/me')).body.avatar, (await user('GET', '/auth/me')).body.avatarPending], [second, null]);
    assert.equal((await guest('GET', '/users/Autor')).body.avatar, second);

    // A rejected one goes; the approved one stays.
    const third = (await user('POST', '/my/avatar', {imageBase64: await photo(3)})).body.avatarPending; made.push(third);
    const [waiting] = (await admin('GET', '/admin/queue')).body;
    await admin('POST', '/admin/moderate', {id: waiting.id, action: 'REJECT', reason: 'To nie jest zdjęcie.'});
    assert.equal(existsSync(file(third)), false);
    assert.deepEqual([(await user('GET', '/auth/me')).body.avatar, (await user('GET', '/auth/me')).body.avatarPending], [second, null]);

    // Removed by its owner at once.
    assert.equal((await user('DELETE', '/my/avatar')).body.avatar, null);
    assert.equal(existsSync(file(second)), false);
    // An administrator's photo does not wait.
    const own = await admin('POST', '/my/avatar', {imageBase64: await photo(4)}); made.push(own.body.avatar);
    assert.ok(own.body.avatar); assert.equal(own.body.avatarPending, null);
    await admin('DELETE', '/my/avatar');
    assert.ok(made.every(url => !existsSync(file(url))));
  } finally { server.close(); }
});

test('a changed nick takes everything signed with the old one along', async () => {
  const {db, server, user, guest, register} = await service();
  try {
    db.exec(`INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status,addedBy) VALUES('st','BT1','Kraków','',50.06,19.94,'[]','BTMAP','APPROVED','Autor'),('x','BT2','Kraków','',50.07,19.94,'[]','BTMAP','APPROVED','Dawny')`);
    await user('POST', '/towers/st/comments', {text: 'mój komentarz'});
    for (const [nick, status] of [['szef', 409], ['Dawny', 409], ['a', 400], ['ktos@example.com', 400], ['<b>x</b>', 400], ['BTMap', 400], ['x'.repeat(41), 400]] as const) {
      assert.equal((await user('POST', '/my/profile', {nick})).status, status, nick);
    }
    const saved = await user('POST', '/my/profile', {nick: '  Кирилл   Ukr_speedtests '});
    assert.equal(saved.status, 200); assert.equal(saved.body.nick, 'Кирилл Ukr_speedtests');
    const comments = (await user('GET', '/towers/st/comments')).body;
    assert.deepEqual(comments.map((c: any) => c.userNick), ['Кирилл Ukr_speedtests']);
    const left = ['comments.userNick', 'queue.userNick', 'logs.userNick', 'towers.addedBy'].filter(c => db.prepare(`SELECT 1 FROM ${c.split('.')[0]} WHERE ${c.split('.')[1]}='Autor'`).get());
    assert.deepEqual(left, []);
    assert.equal((await guest('GET', '/users/' + encodeURIComponent('Кирилл Ukr_speedtests'))).body.stations, 1);
    assert.equal((await guest('GET', '/users/Autor')).status, 404);
    // Whoever takes the old nick owns nothing of the previous user's.
    const next = (await register('Autor')).call;
    assert.equal((await next('DELETE', `/towers/st/comments/${comments[0].id}`)).status, 403);
    // Only the letter case changes.
    assert.equal((await user('POST', '/my/profile', {nick: 'кирилл ukr_speedtests'})).status, 200);
    assert.equal((await register('ktos@example.com')).status, 400);
  } finally { server.close(); }
});

test('country and links are public, the e-mail address is not; a blocked account shows nothing', async () => {
  const {db, server, user, guest} = await service();
  try {
    assert.equal((await guest('POST', '/my/profile', {country: 'PL'})).status, 401);
    assert.equal((await user('POST', '/my/profile', {country: 'XX'})).status, 400);
    const wrong = await user('POST', '/my/profile', {country: 'PL', links: {youtube: 'https://evil.example/@x'}});
    assert.deepEqual([wrong.status, wrong.body.field], [400, 'youtube']);
    assert.equal((await user('GET', '/auth/me')).body.country, null);
    await user('POST', '/my/profile', {country: 'UA', links: {youtube: '@speedtests', telegram: 't.me/ukr_speedtests', evil: 'https://evil.example', x: ''}});
    const seen = (await guest('GET', '/users/Autor')).body;
    assert.deepEqual(seen, {nick: 'Autor', avatar: null, country: 'UA', links: {youtube: 'https://www.youtube.com/@speedtests', telegram: 'https://t.me/ukr_speedtests'}, stations: 0, photos: 0, comments: 0});
    // Only what was sent changes; empty values clear it.
    await user('POST', '/my/profile', {country: ''});
    assert.deepEqual([(await user('GET', '/auth/me')).body.country, Object.keys((await user('GET', '/auth/me')).body.links)], [null, ['youtube', 'telegram']]);
    await user('POST', '/my/profile', {links: {}});
    assert.deepEqual((await user('GET', '/auth/me')).body.links, {});
    db.prepare("UPDATE users SET role='BLOCKED' WHERE nick='Autor'").run();
    assert.equal((await guest('GET', '/users/Autor')).status, 404);
  } finally { server.close(); }
});

test('links to social media are built from a nick or a link and lead nowhere else', () => {
  const good: Array<[string, string, string]> = [
    ['youtube', '@Jan.K', 'https://www.youtube.com/@Jan.K'], ['youtube', 'Кирилл', 'https://www.youtube.com/@Кирилл'],
    ['youtube', 'https://m.youtube.com/channel/UC1234_-x?si=abc', 'https://www.youtube.com/channel/UC1234_-x'],
    ['tiktok', 'https://www.tiktok.com/@jan?lang=pl', 'https://www.tiktok.com/@jan'], ['instagram', 'instagram.com/jan/', 'https://www.instagram.com/jan'],
    ['facebook', 'https://www.facebook.com/profile.php?id=100012345', 'https://www.facebook.com/profile.php?id=100012345'],
    ['telegram', '@ukr_speedtests', 'https://t.me/ukr_speedtests'], ['x', 'https://twitter.com/jan', 'https://x.com/jan'], ['github', 'btmap-pl', 'https://github.com/btmap-pl'], ['github', '  ', ''],
  ];
  for (const [id, typed, link] of good) assert.equal(socialLink(id, typed), link, typed);
  for (const [id, typed] of [['youtube', 'https://youtube.com.evil.pl/@x'], ['youtube', 'https://evil.pl/youtube.com/@x'], ['x', 'javascript:alert(1)'], ['x', 'javascript://x.com/%0aalert(1)'], ['github', 'github.com/../x'], ['github', 'a b'], ['tiktok', 'https://user@tiktok.com/@x'], ['inny', 'x'], ['x', '"><script>'], ['telegram', 5]] as const) {
    assert.equal(socialLink(id, typed), null, String(typed));
  }
  assert.equal(socialName('https://www.youtube.com/@Jan'), '@Jan'); assert.equal(socialName('https://www.facebook.com/profile.php?id=1000'), '1000');
  assert.equal(cleanNick("Дем'ян"), "Дем'ян"); assert.equal(cleanNick('...'), null); assert.equal(cleanNick(null), null);
  assert.ok(COUNTRY_CODES.length === 249 && new Set(COUNTRY_CODES).size === 249);
});
