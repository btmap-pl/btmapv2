import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import sharp from 'sharp';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';

test('station photos: the first is main, captions and months can be edited, the main one can be moved', async () => {
  const db = openDatabase(':memory:');
  db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status) VALUES('st','BT1','Kraków, Długa 1','Małopolskie',50.06,19.94,'[]','BTMAP','APPROVED')").run();
  db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status) VALUES('uke','1','Kraków','Małopolskie',50.06,19.94,'[]','UKE','APPROVED')").run();
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
  const as = (cookie: string) => (method: string, path: string, body?: unknown) =>
    fetch(base + path, {method, headers: {'Content-Type': 'application/json', cookie}, body: body === undefined ? undefined : JSON.stringify(body)});
  const register = async (nick: string) => {
    const r = await fetch(base + '/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: `${nick}@example.com`, nick, password: 'long-password-123'})});
    assert.equal(r.status, 201);
    return r.headers.get('set-cookie')!.split(';')[0];
  };
  const image = `data:image/png;base64,${(await sharp({create: {width: 40, height: 30, channels: 3, background: '#3366cc'}}).png().toBuffer()).toString('base64')}`;
  const created: string[] = [];
  let author: ReturnType<typeof as> | null = null;
  try {
    author = as(await register('Autor'));
    const other = as(await register('Inny'));

    const first = await author('POST', '/towers/st/photos', {imageBase64: image, caption: 'wieża przed dowieszeniem plusa', takenAt: '2026-08'});
    assert.equal(first.status, 201);
    const a = await first.json() as {id: string; isMain: boolean; takenAt: string; caption: string};
    created.push(a.id);
    assert.equal(a.isMain, true); assert.equal(a.takenAt, '2026-08');

    const second = await (await author('POST', '/towers/st/photos', {imageBase64: image})).json() as {id: string; isMain: boolean};
    created.push(second.id);
    assert.equal(second.isMain, false);

    assert.equal((await author('POST', '/towers/uke/photos', {imageBase64: image})).status, 403);
    assert.equal((await author('POST', '/towers/st/photos', {imageBase64: image, takenAt: '2999-01'})).status, 400);

    // Only the author (or an admin) edits a photo.
    assert.equal((await other('PATCH', `/towers/st/photos/${second.id}`, {caption: 'x'})).status, 403);
    const edited = await (await author('PATCH', `/towers/st/photos/${second.id}`, {caption: 'po dowieszeniu', takenAt: '2026-11'})).json() as {caption: string; takenAt: string};
    assert.equal(edited.caption, 'po dowieszeniu'); assert.equal(edited.takenAt, '2026-11');

    // POST does the same, for clients that cannot send PATCH.
    assert.equal(((await (await author('POST', `/towers/st/photos/${a.id}`, {caption: 'z daleka'})).json()) as {caption: string}).caption, 'z daleka');
    assert.equal((await author('POST', `/towers/st/photos/${second.id}/main`)).status, 200);
    const list = await (await fetch(base + '/towers/st/photos')).json() as Array<{id: string; isMain: boolean}>;
    assert.deepEqual(list.map(p => [p.id, p.isMain]), [[second.id, true], [a.id, false]]);

    // Deleting the main photo promotes the one left.
    assert.equal((await author('DELETE', `/towers/st/photos/${second.id}`)).status, 200);
    created.splice(created.indexOf(second.id), 1);
    const left = await (await fetch(base + '/towers/st/photos')).json() as Array<{id: string; isMain: boolean}>;
    assert.deepEqual(left.map(p => [p.id, p.isMain]), [[a.id, true]]);
  } finally {
    // Through the API, so the stored files go too.
    for (const id of created) await author?.('DELETE', `/towers/st/photos/${id}`);
    server.close();
  }
});
