import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import sharp from 'sharp';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';

test('photos and comments wait for an administrator; an admin applies them at once', async () => {
  const db = openDatabase(':memory:');
  db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status) VALUES('st','BT1','Kraków, Długa 1','Małopolskie',50.06,19.94,'[]','BTMAP','APPROVED')").run();
  db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status) VALUES('uke','1','Kraków','Małopolskie',50.06,19.94,'[]','UKE','APPROVED')").run();
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
  const as = (cookie: string) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, {method, headers: {'Content-Type': 'application/json', cookie}, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, body: await r.json().catch(() => null) as any};
  };
  const register = async (nick: string) => {
    const r = await fetch(base + '/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: `${nick}@example.com`, nick, password: 'long-password-123'})});
    assert.equal(r.status, 201);
    return r.headers.get('set-cookie')!.split(';')[0];
  };
  const image = `data:image/png;base64,${(await sharp({create: {width: 40, height: 30, channels: 3, background: '#3366cc'}}).png().toBuffer()).toString('base64')}`;
  const points = (nick: string) => Number((db.prepare('SELECT points FROM users WHERE nick=?').get(nick) as {points: number}).points);
  const pending = async (admin: ReturnType<typeof as>, type: string) =>
    ((await admin('GET', '/admin/queue')).body as Array<{id: string; type: string}>).filter(i => i.type === type);
  const decide = (admin: ReturnType<typeof as>, id: string, action: 'APPROVE' | 'REJECT') => admin('POST', '/admin/moderate', {id, action});

  const author = as(await register('Autor'));
  const other = as(await register('Inny'));
  const adminCookie = await register('Admin');
  db.prepare("UPDATE users SET role='ADMIN' WHERE nick='Admin'").run();
  const admin = as(adminCookie);
  try {
    // A user's photo waits: only its author sees it, no points yet.
    const first = await author('POST', '/towers/st/photos', {imageBase64: image, caption: 'wieża przed dowieszeniem plusa', takenAt: '2026-08'});
    assert.equal(first.status, 201); assert.equal(first.body.status, 'PENDING');
    assert.equal((await other('GET', '/towers/st/photos')).body.length, 0);
    assert.equal((await author('GET', '/towers/st/photos')).body.length, 1);
    assert.equal(points('Autor'), 0);
    assert.equal((await author('POST', '/towers/uke/photos', {imageBase64: image})).status, 403);
    assert.equal((await author('POST', '/towers/st/photos', {imageBase64: image, takenAt: '2999-01'})).status, 400);

    // Approved: public, main (first photo of the station), +15 points.
    const [photoItem] = await pending(admin, 'PHOTO');
    assert.equal((await decide(admin, photoItem.id, 'APPROVE')).status, 200);
    const published = (await other('GET', '/towers/st/photos')).body;
    assert.deepEqual(published.map((p: any) => [p.caption, p.isMain]), [['wieża przed dowieszeniem plusa', true]]);
    assert.equal(points('Autor'), 15);
    const a = published[0].id;

    // A caption edit on a published photo waits too; another user may not even ask.
    assert.equal((await other('POST', `/towers/st/photos/${a}`, {caption: 'x'})).status, 403);
    assert.equal((await author('POST', `/towers/st/photos/${a}`, {caption: 'z daleka', takenAt: '2026-07'})).status, 202);
    assert.equal((await other('GET', '/towers/st/photos')).body[0].caption, 'wieża przed dowieszeniem plusa');
    const [edit] = await pending(admin, 'PHOTO_EDIT');
    await decide(admin, edit.id, 'APPROVE');
    const edited = (await other('GET', '/towers/st/photos')).body[0];
    assert.equal(edited.caption, 'z daleka'); assert.equal(edited.takenAt, '2026-07');

    // An admin's photo goes straight in; a user's request to make another photo main waits
    // (any signed-in user may ask, not only the author).
    const second = await admin('POST', '/towers/st/photos', {imageBase64: image, caption: 'po dowieszeniu'});
    assert.equal(second.body.status, 'APPROVED'); assert.equal(second.body.isMain, false);
    // Not the author of either photo: the request still goes to moderation.
    assert.equal((await other('POST', `/towers/st/photos/${second.body.id}/main`)).status, 202);
    // Already main: nothing to ask for.
    assert.equal((await author('POST', `/towers/st/photos/${a}/main`)).status, 200);
    assert.equal((await admin('POST', `/towers/st/photos/${second.body.id}/main`)).status, 200);
    assert.equal((await other('GET', '/towers/st/photos')).body[0].id, second.body.id);

    // Deleting a published photo waits; rejecting it keeps the photo.
    assert.equal((await author('DELETE', `/towers/st/photos/${a}`)).status, 202);
    assert.equal((await author('DELETE', `/towers/st/photos/${a}`)).status, 409);
    const [del] = await pending(admin, 'PHOTO_DELETE');
    await decide(admin, del.id, 'REJECT');
    assert.equal((await other('GET', '/towers/st/photos')).body.length, 2);

    // A user's comment waits; withdrawn before approval it is simply gone.
    const comment = await author('POST', '/towers/st/comments', {text: 'Maszt ma nowe anteny 5G'});
    assert.equal(comment.body.status, 'PENDING');
    assert.equal((await other('GET', '/towers/st/comments')).body.length, 0);
    assert.equal((await author('DELETE', `/towers/st/comments/${comment.body.id}`)).status, 200);
    assert.equal((await pending(admin, 'COMMENT')).length, 0);

    // Approved comment: +5 points; rejected comment: removed.
    const kept = await author('POST', '/towers/st/comments', {text: 'Dojazd polną drogą'});
    const dropped = await author('POST', '/towers/st/comments', {text: 'spam'});
    for (const item of await pending(admin, 'COMMENT')) {
      const data = (await admin('GET', '/admin/queue')).body.find((i: any) => i.id === item.id).data;
      await decide(admin, item.id, data.commentId === kept.body.id ? 'APPROVE' : 'REJECT');
    }
    assert.deepEqual((await other('GET', '/towers/st/comments')).body.map((c: any) => c.text), ['Dojazd polną drogą']);
    assert.equal(points('Autor'), 20);
    assert.equal(db.prepare('SELECT 1 FROM comments WHERE id=?').get(dropped.body.id), undefined);
  } finally {
    // Through the API, so the stored files go too.
    for (const p of (await admin('GET', '/towers/st/photos')).body ?? []) await admin('DELETE', `/towers/st/photos/${p.id}`);
    server.close();
  }
});

test('a JPEG without its last bytes is a photo, as it is in a phone gallery; a text file is not', async () => {
  const db = openDatabase(':memory:');
  db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status) VALUES('st','BT1','Kraków, Długa 1','Małopolskie',50.06,19.94,'[]','BTMAP','APPROVED')").run();
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
  const post = (path: string, body: unknown, cookie = '') => fetch(base + path, {method: 'POST', headers: {'Content-Type': 'application/json', cookie}, body: JSON.stringify(body)});
  try {
    const cookie = (await post('/auth/register', {email: 'a@example.com', nick: 'Autor', password: 'long-password-123'})).headers.get('set-cookie')!.split(';')[0];
    const jpeg = await sharp({create: {width: 400, height: 300, channels: 3, background: '#3366cc'}}).jpeg().toBuffer();
    const send = (file: Buffer) => post('/towers/st/photos', {imageBase64: `data:image/jpeg;base64,${file.toString('base64')}`}, cookie);
    assert.equal((await send(jpeg.subarray(0, jpeg.length - 2))).status, 201);
    assert.equal((await send(Buffer.from('this is not a picture at all'))).status, 400);
  } finally { server.close(); db.close(); }
});

test('a station can be submitted without cells, with photos that join it once approved', async () => {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
  const register = async (nick: string) => {
    const r = await fetch(base + '/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: `${nick}@example.com`, nick, password: 'long-password-123'})});
    return r.headers.get('set-cookie')!.split(';')[0];
  };
  const call = (cookie: string) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, {method, headers: {'Content-Type': 'application/json', cookie}, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, body: await r.json().catch(() => null) as any};
  };
  const user = call(await register('Zglaszajacy'));
  const adminCookie = await register('Moderator');
  db.prepare("UPDATE users SET role='ADMIN' WHERE nick='Moderator'").run();
  const admin = call(adminCookie);
  const image = `data:image/png;base64,${(await sharp({create: {width: 40, height: 30, channels: 3, background: '#cc6633'}}).png().toBuffer()).toString('base64')}`;
  let towerId = '';
  try {
    const sent = await user('POST', '/submit', {type: 'NEW_STATION', data: {
      operator: 'Play', stationId: 'WAR9999', address: 'Warszawa, Prosta 1', province: 'Mazowieckie', lat: 52.23, lng: 20.99,
      mastType: 'Dach budynku', cells: [], photos: [{imageBase64: image, caption: 'dach od ulicy'}],
    }});
    assert.equal(sent.status, 201); assert.equal(sent.body.status, 'PENDING');
    const approved = await admin('POST', '/admin/moderate', {id: sent.body.id, action: 'APPROVE'});
    assert.equal(approved.status, 200);
    towerId = approved.body.towerId;
    const photos = (await user('GET', `/towers/${towerId}/photos`)).body;
    assert.deepEqual(photos.map((p: any) => [p.caption, p.isMain, p.status]), [['dach od ulicy', true, 'APPROVED']]);
    // An update without cells keeps the station's cells (none here) and does not fail.
    const update = await admin('POST', '/submit', {type: 'NEW_STATION', data: {operator: 'Play', stationId: 'WAR9999', address: 'Warszawa, Prosta 1', province: 'Mazowieckie', lat: 52.23, lng: 20.99, cells: [], sourceTowerId: towerId}});
    assert.equal(update.body.status, 'APPROVED'); assert.equal(update.body.towerId, towerId);
  } finally {
    if (towerId) for (const p of (await admin('GET', `/towers/${towerId}/photos`)).body ?? []) await admin('DELETE', `/towers/${towerId}/photos/${p.id}`);
    server.close();
  }
});
