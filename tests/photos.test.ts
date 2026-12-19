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

    // An admin's photo goes straight in; a user's request to make another photo main waits.
    const second = await admin('POST', '/towers/st/photos', {imageBase64: image, caption: 'po dowieszeniu'});
    assert.equal(second.body.status, 'APPROVED'); assert.equal(second.body.isMain, false);
    assert.equal((await author('POST', `/towers/st/photos/${a}/main`)).status, 202);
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
