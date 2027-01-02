import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import sharp from 'sharp';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';
import {MAX_PHOTOS_AT_ONCE, photoCount, sentNote} from '../src/lib/photoBatch.ts';

test('the count of photos is written the way people say it', () => {
  assert.deepEqual([1, 2, 4, 5, 10].map(photoCount), ['1 zdjęcie', '2 zdjęcia', '4 zdjęcia', '5 zdjęć', '10 zdjęć']);
  assert.match(sentNote(3, true), /^Wysłano 3 zdjęcia\. .*akceptacji/);
  assert.match(sentNote(3, false), /\+45 pkt/);
});

test('ten photos for each of several stations, and the limit for comments is left alone', async () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 6; i++) db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status) VALUES(?,?,'Kraków, Długa 1','Małopolskie',50.06,19.94,'[]','BTMAP','APPROVED')").run(`st${i}`, `BT${i}`);
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`, headers = {'Content-Type': 'application/json'};
  try {
    const signed = await fetch(base + '/auth/register', {method: 'POST', headers, body: JSON.stringify({email: 'foto@example.com', nick: 'Foto', password: 'long-password-123'})});
    const cookie = signed.headers.get('set-cookie')!.split(';')[0];
    const send = (path: string, body: unknown) => fetch(base + path, {method: 'POST', headers: {...headers, cookie}, body: JSON.stringify(body)});
    const imageBase64 = `data:image/png;base64,${(await sharp({create: {width: 8, height: 6, channels: 3, background: '#3366cc'}}).png().toBuffer()).toString('base64')}`;
    for (let tower = 0; tower < 6; tower++) for (let i = 0; i < MAX_PHOTOS_AT_ONCE; i++) {
      assert.equal((await send(`/towers/st${tower}/photos`, {imageBase64, caption: `strona ${i}`, takenAt: '2026-08'})).status, 201);
    }
    assert.equal(db.prepare("SELECT COUNT(*) n FROM photos WHERE towerId='st0' AND status='PENDING'").get()!.n, 10, 'each waits for approval');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM queue WHERE type='PHOTO'").get()!.n, 60);
    assert.equal((await send('/towers/st0/photos', {imageBase64})).status, 429, 'storage still cannot be flooded');
    assert.equal((await send('/towers/st0/comments', {text: 'Widać nowe anteny'})).status, 201);
  } finally { await new Promise<void>(done => server.close(() => done())); db.close(); }
});
