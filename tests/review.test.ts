import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';
import {validateCell} from '../shared/cellValidation.ts';
import {COUNTRIES} from '../shared/countries.ts';

async function service() {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
  const account = async (nick: string) => {
    const r = await fetch(base + '/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: `${nick}@example.com`, nick, password: 'long-password-123'})});
    assert.equal(r.status, 201);
    const cookie = r.headers.get('set-cookie')!.split(';')[0];
    return async (method: string, path: string, body?: unknown) => {
      const a = await fetch(base + path, {method, headers: {'Content-Type': 'application/json', cookie}, body: body === undefined ? undefined : JSON.stringify(body)});
      return {status: a.status, body: await a.json().catch(() => null) as any};
    };
  };
  const user = await account('Autor'), admin = await account('Moderator');
  db.prepare("UPDATE users SET role='ADMIN' WHERE nick='Moderator'").run();
  const image = async (background: string) => `data:image/png;base64,${(await sharp({create: {width: 40, height: 30, channels: 3, background}}).png().toBuffer()).toString('base64')}`;
  const queued = async (id: string) => (await admin('GET', '/admin/queue')).body.find((i: any) => i.id === id);
  return {db, server, user, admin, image, queued};
}

const onDisk = (url: string) => existsSync(resolve(process.cwd(), 'data', 'uploads', basename(url)));
const station = {
  operator: 'Play', stationId: 'WAR9999', address: 'Warszawa, Prosta 1', province: 'Mazowieckie', lat: 52.23, lng: 20.99, mastType: 'Dach budynku', owner: 'Nieznany',
  azimuths: [10, 130], technologies: ['LTE'], editorNote: 'widziane z ulicy',
  cells: [{tech: 'LTE', band: '1800 (b3)', pci: 12, earfcn: 1300, nodeId: 24102, cellId: 1, azimuth: 10, tac: 101}],
};

test('a moderator corrects a waiting station; it is published corrected, as its author’s', async () => {
  const {db, server, user, admin, image, queued} = await service();
  let towerId = '';
  try {
    const sent = await user('POST', '/submit', {type: 'NEW_STATION', data: {...station, photos: [{imageBase64: await image('#cc6633'), caption: 'dach'}, {imageBase64: await image('#3366cc')}]}});
    assert.equal(sent.status, 201);
    const {id} = sent.body, before = (await queued(id)).data;
    assert.equal(before.editorNote, 'widziane z ulicy');
    const [first, second] = before.photos;

    // Only administrators, and only with data that could be sent at all.
    assert.equal((await user('POST', `/admin/queue/${id}`, {data: station})).status, 403);
    assert.equal((await admin('POST', `/admin/queue/${id}`, {data: {...station, address: ''}})).status, 400);
    assert.deepEqual((await queued(id)).data, before);

    const edited = await admin('POST', `/admin/queue/${id}`, {data: {
      ...station, stationId: 'WAR1000', address: 'Warszawa, Prosta 2', lat: 52.2301, editorNote: 'podmienione', sourceTowerId: 'cudza',
      cells: [{...station.cells[0], pci: 13}, {...station.cells[0], cellId: 2, azimuth: 130}],
      photos: [{url: second.url}, {url: '/uploads/cudze.jpg'}, {imageBase64: await image('#22aa55')}],
    }});
    assert.equal(edited.status, 200);
    const after = (await queued(id));
    assert.deepEqual(edited.body.data, after.data);
    assert.equal(after.userNick, 'Autor');
    assert.deepEqual([after.data.stationId, after.data.address, after.data.lat, after.data.cells.length, after.data.editedBy], ['WAR1000', 'Warszawa, Prosta 2', 52.2301, 2, 'Moderator']);
    // The author's comment and the station an update is for stay as sent.
    assert.deepEqual([after.data.editorNote, after.data.sourceTowerId], ['widziane z ulicy', null]);
    // One photo taken out (its file too), one kept, one added; an address from elsewhere is ignored.
    assert.equal(after.data.photos.length, 2); assert.equal(after.data.photos[0].url, second.url);
    assert.equal(onDisk(first.url), false); assert.ok(after.data.photos.every((p: any) => onDisk(p.url)));

    const approved = await admin('POST', '/admin/moderate', {id, action: 'APPROVE', reason: 'nie dotyczy'});
    assert.equal(approved.status, 200); towerId = approved.body.towerId;
    const tower = db.prepare('SELECT stationId, address, addedBy, operators FROM towers WHERE id=?').get(towerId) as any;
    assert.deepEqual([tower.stationId, tower.address, tower.addedBy], ['WAR1000', 'Warszawa, Prosta 2', 'Autor']);
    assert.deepEqual(JSON.parse(tower.operators)[0].bands.map((b: any) => [b.pci, b.cellId, b.tac]), [[13, 1, 101], [12, 2, 101]]);
    assert.deepEqual((await user('GET', `/towers/${towerId}/photos`)).body.map((p: any) => p.userNick), ['Autor', 'Autor']);
    assert.equal((db.prepare("SELECT points FROM users WHERE nick='Autor'").get() as any).points, 10);

    const [mine] = (await user('GET', '/my/submissions')).body;
    assert.deepEqual([mine.status, mine.title, mine.reason, mine.data], ['APPROVED', 'WAR1000 · Warszawa, Prosta 2', undefined, undefined]);
    // Decided: nothing left to correct.
    assert.equal((await admin('POST', `/admin/queue/${id}`, {data: station})).status, 404);
  } finally {
    if (towerId) for (const p of (await admin('GET', `/towers/${towerId}/photos`)).body ?? []) await admin('DELETE', `/towers/${towerId}/photos/${p.id}`);
    server.close();
  }
});

test('the author reads why a submission was rejected', async () => {
  const {server, user, admin} = await service();
  try {
    const send = async (type: string, data: unknown) => (await user('POST', '/submit', {type, data})).body.id as string;
    const withReason = await send('NEW_STATION', station), long = await send('NEW_STATION', station), without = await send('NEW_STATION', station);
    assert.equal((await admin('POST', '/admin/moderate', {id: withReason, action: 'REJECT', reason: '  Stacja stoi po drugiej stronie ulicy.  '})).status, 200);
    assert.equal((await admin('POST', '/admin/moderate', {id: long, action: 'REJECT', reason: 'x'.repeat(900)})).status, 200);
    assert.equal((await admin('POST', '/admin/moderate', {id: without, action: 'REJECT', reason: {nie: 'tekst'}})).status, 200);
    const mine = new Map((await user('GET', '/my/submissions')).body.map((s: any) => [s.id, s])) as Map<string, any>;
    assert.deepEqual([mine.get(withReason).status, mine.get(withReason).reason], ['REJECTED', 'Stacja stoi po drugiej stronie ulicy.']);
    assert.equal(mine.get(long).reason.length, 500);
    assert.equal('reason' in mine.get(without), false);
    const history = (await admin('GET', '/admin/history?status=REJECTED')).body;
    assert.equal(history.find((i: any) => i.id === withReason).reason, 'Stacja stoi po drugiej stronie ulicy.');
  } finally { server.close(); }
});

test('only stations can be corrected', async () => {
  const {db, server, admin} = await service();
  try {
    db.prepare("INSERT INTO queue(id,type,data,userNick,createdAt) VALUES('k','COMMENT','{}','Autor','2027-01-01')").run();
    assert.equal((await admin('POST', '/admin/queue/k', {data: station})).status, 400);
    assert.equal((await admin('POST', '/admin/queue/brak', {data: station})).status, 404);
  } finally { server.close(); }
});

test('a database from before gets the reason column and keeps its queue', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'btmap-')), 'old.sqlite');
  const old = openDatabase(file);
  old.exec("INSERT INTO queue(id,type,data,userNick,createdAt) VALUES('a','NEW_STATION','{}','Autor','2026-12-01'); ALTER TABLE queue DROP COLUMN reason");
  old.close();
  openDatabase(file).close();
  const db = new DatabaseSync(file);
  assert.deepEqual({...db.prepare('SELECT id, status, reason FROM queue').get()}, {id: 'a', status: 'PENDING', reason: null});
  db.close();
});

test('a 5G TAC has 24 bits, an LTE one 16', () => {
  const errors = (tech: '5G' | 'LTE', band: string, tac: number) => validateCell({tech, band, pci: '', earfcn: '', tac}, 'Play', COUNTRIES.PL).errors.tac;
  assert.equal(errors('5G', '3500 (n78)', 6690001), undefined);
  assert.ok(errors('5G', '3500 (n78)', 16777216));
  assert.ok(errors('LTE', '1800 (b3)', 70000));
});
