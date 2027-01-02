import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {basename, resolve} from 'node:path';
import sharp from 'sharp';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';
import {dayStart} from '../server/moderators.ts';
import {MODERATOR_RULES as RULES} from '../shared/moderation.ts';

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const onDisk = (url: string) => existsSync(resolve(process.cwd(), 'data', 'uploads', basename(url)));

async function service() {
  const db = openDatabase(':memory:'), app = createApp(db);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
  const account = async (nick: string, role = 'USER', days = 200) => {
    const r = await fetch(base + '/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: `${nick}@example.com`, nick, password: 'long-password-123'})});
    assert.equal(r.status, 201);
    const cookie = r.headers.get('set-cookie')!.split(';')[0], id = (await r.json() as {id: string}).id;
    db.prepare('UPDATE users SET role=?, createdAt=? WHERE id=?').run(role, ago(days), id);
    const call = async (method: string, path: string, body?: unknown) => {
      const a = await fetch(base + path, {method, headers: {'Content-Type': 'application/json', cookie}, body: body === undefined ? undefined : JSON.stringify(body)});
      return {status: a.status, body: await a.json().catch(() => null) as any};
    };
    return Object.assign(call, {id, nick});
  };
  const admin = await account('Szefowa', 'ADMIN'), mod = await account('Kasia', 'MODERATOR'), author = await account('Autor');
  db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,addedBy,status,createdAt,country) VALUES('BTMAP_old','BT_UA_100','вул. Стара 1','',49.01,31.51,?,'BTMAP','Autor','APPROVED','2026-06-01T00:00:00Z','UA')")
    .run(JSON.stringify([{name: 'Kyivstar', stationIds: ['BT_UA_100'], bands: [{tech: 'LTE', band: '1800 (b3)', nodeId: 100100, cellId: 1, pci: 5, earfcn: 1300, azimuth: 10}]}]));
  const points = (id = author.id) => Number((db.prepare('SELECT points FROM users WHERE id=?').get(id) as {points: number}).points);
  const queue = async () => (await mod('GET', '/mod/queue')).body;
  const item = async (id: string) => (await queue()).items.find((i: any) => i.id === id);
  const decide = async (id: string, action: string, more: object = {}) => mod('POST', '/mod/decide', {id, rev: (await item(id))?.rev, action, ...more});
  const waiting = (id: string) => db.prepare('SELECT status, adminOnly, reason, reasonCode FROM queue WHERE id=?').get(id) as {status: string; adminOnly: number; reason: string | null; reasonCode: string | null};
  const photo = async (background: string) => `data:image/png;base64,${(await sharp({create: {width: 40, height: 30, channels: 3, background}}).png().toBuffer()).toString('base64')}`;
  return {db, server, account, admin, mod, author, points, queue, item, decide, waiting, photo};
}
const station = (n = 1, more: object = {}) => ({
  operator: 'Kyivstar', stationId: `BT_UA_2${n}`, address: `вул. Нова ${n}`, province: '', lat: 49.1 + n / 100, lng: 31.6, mastType: 'Wieża kratowa', notes: 'біля дороги', azimuths: [10], technologies: ['LTE'],
  cells: [{tech: 'LTE', band: '1800 (b3)', pci: 12, earfcn: 1300, nodeId: 241020 + n, cellId: 1, azimuth: 10, tac: 101}], ...more,
});
const send = async (who: any, n = 1, more: object = {}) => { const r = await who('POST', '/submit', {type: 'NEW_STATION', data: station(n, more)}); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.id as string; };

test('a moderator sees only what a decision needs', async () => {
  const s = await service();
  try {
    const id = await send(s.author, 1, {photos: [{imageBase64: await s.photo('#cc6633'), caption: 'вежа'}]});
    const all = await s.mod('GET', '/mod/queue'), [i] = all.body.items;
    assert.deepEqual([all.body.total, all.body.others, all.body.used, i.id, i.kind, i.title, i.stationId, i.operator], [1, 0, 0, id, 'station', 'вул. Нова 1', 'BT_UA_21', 'Kyivstar']);
    assert.deepEqual(i.author, {nick: 'Autor', accepted: 0, decided: 0, full: false});
    assert.deepEqual(i.checks.map((c: any) => [c.code, c.ok]), [['number', true], ['nearest', true], ['cells', true], ['noPlace', true], ['photoNew', true]]);
    // No e-mail, no account id, nothing else of the author's, and not the raw submission.
    const text = JSON.stringify(all.body);
    for (const secret of ['example.com', s.author.id, 'userId', 'points', '"data"']) assert.ok(!text.includes(secret), secret);
    // What is stored carries no place: the file holds no EXIF.
    assert.equal((await sharp(resolve(process.cwd(), 'data', 'uploads', basename(i.photos[0].url))).metadata()).exif, undefined);

    // The same number, a station next to it, a cell that cannot be.
    const odd = await send(s.author, 2, {stationId: 'BT_UA_100', lat: 49.0105, lng: 31.5101});
    // The form refuses such a channel, so this one comes from before it did.
    s.db.prepare("UPDATE queue SET data=json_set(data,'$.cells[0].earfcn',3000) WHERE id=?").run(odd);
    const warned = (await s.item(odd)).checks;
    assert.deepEqual(warned.filter((c: any) => !c.ok).map((c: any) => c.code), ['number', 'nearest', 'cell']);
    assert.ok(warned.find((c: any) => c.code === 'nearest').meters < 100);
  } finally { s.server.close(); s.db.close(); }
});

test('nobody but a moderator gets in, and a moderator gets nowhere else', async () => {
  const s = await service();
  try {
    const id = await send(s.author), rev = (await s.item(id)).rev;
    for (const who of [s.author, s.admin]) {
      for (const path of ['/mod/queue', '/mod/decisions']) assert.equal((await who('GET', path)).status, 403);
      assert.equal((await who('POST', '/mod/decide', {id, rev, action: 'APPROVE'})).status, 403);
      assert.equal((await who('POST', '/mod/undo', {id})).status, 403);
    }
    const doors: Array<[string, string, object?]> = [
      ['GET', '/admin/overview'], ['GET', '/admin/queue'], ['GET', '/admin/users'], ['GET', '/admin/history'], ['GET', '/admin/comments'], ['GET', '/admin/logs'], ['GET', '/admin/moderators'],
      ['POST', '/admin/moderate', {id, action: 'APPROVE'}], ['POST', `/admin/queue/${id}`, {data: station()}], ['PATCH', `/admin/users/${s.mod.id}`, {role: 'ADMIN', points: 99999}],
      ['POST', `/admin/users/${s.author.id}/logout`], ['DELETE', '/admin/comments/x'], ['DELETE', '/admin/coverage/Play'], ['POST', '/admin/cache/clear'],
      ['POST', `/admin/moderators/${s.mod.id}`, {action: 'restore'}], ['POST', '/admin/moderator-requests/x', {grant: true}], ['POST', '/admin/moderator-decisions/x/take-back'],
    ];
    for (const [method, path, body] of doors) assert.equal((await s.mod(method, path, body)).status, 403, `${method} ${path}`);
    assert.equal((s.db.prepare('SELECT role FROM users WHERE id=?').get(s.mod.id) as any).role, 'MODERATOR');
    assert.equal(s.waiting(id).status, 'PENDING');
    // What a moderator sends waits like anybody's, and the map shows them no waiting stations of others.
    assert.equal((await s.mod('POST', '/submit', {type: 'NEW_STATION', data: station(5)})).body.status, 'PENDING');
    assert.ok((await s.mod('GET', '/waiting-stations')).body.items.every((w: any) => w.waiting.mine));
    // The profile does not hand out roles.
    await s.author('POST', '/my/profile', {role: 'MODERATOR', modSince: 'x', points: 5000});
    assert.equal((s.db.prepare('SELECT role FROM users WHERE id=?').get(s.author.id) as any).role, 'USER');
  } finally { s.server.close(); s.db.close(); }
});

test('the administrator’s things are neither shown to a moderator nor decided by one', async () => {
  const s = await service();
  try {
    const colleague = await s.account('Ihor', 'MODERATOR'), fresh = await s.account('Nowy', 'USER', 3), blocked = await s.account('Zly');
    const ids: Record<string, string> = {
      own: await send(s.mod, 11), colleague: await send(colleague, 12), fresh: await send(fresh, 13), blocked: await send(blocked, 14), update: await send(s.author, 15, {sourceTowerId: 'BTMAP_old'}),
    };
    s.db.prepare("UPDATE users SET role='BLOCKED' WHERE id=?").run(blocked.id);
    await s.author('POST', '/submit', {type: 'REPORT', data: {towerId: 'BTMAP_old', notes: 'Stacja została rozebrana', category: 'other'}});
    await s.author('POST', '/my/avatar', {imageBase64: await s.photo('#112233')});
    const picture = await s.author('POST', '/towers/BTMAP_old/photos', {imageBase64: await s.photo('#445566'), caption: 'перше'});
    const ofPhoto = (s.db.prepare("SELECT id FROM queue WHERE type='PHOTO'").get() as any).id;
    assert.equal((await s.decide(ofPhoto, 'APPROVE')).status, 200);
    await s.author('PATCH', `/towers/BTMAP_old/photos/${picture.body.id}`, {caption: 'інше'});
    await s.author('DELETE', `/towers/BTMAP_old/photos/${picture.body.id}`);
    // A photo that is to replace the main one changes the station.
    await s.author('POST', '/towers/BTMAP_old/photos', {imageBase64: await s.photo('#aa5566'), makeMain: true});
    for (const r of s.db.prepare("SELECT id, type FROM queue WHERE status='PENDING' AND type<>'NEW_STATION'").all() as any[]) ids[r.type] = r.id;
    assert.deepEqual(Object.keys(ids).sort(), ['AVATAR', 'PHOTO', 'PHOTO_DELETE', 'PHOTO_EDIT', 'REPORT', 'blocked', 'colleague', 'fresh', 'own', 'update']);

    const seen = await s.queue();
    assert.deepEqual([seen.items.length, seen.others], [0, Object.keys(ids).length]);
    const {createHash} = await import('node:crypto');
    for (const [name, id] of Object.entries(ids)) {
      // Even with the right id and the right stamp.
      const row = s.db.prepare('SELECT type, data FROM queue WHERE id=?').get(id) as any, rev = createHash('sha256').update(`${row.type}|${row.data}`).digest('hex').slice(0, 16);
      for (const more of [{action: 'APPROVE'}, {action: 'REJECT', reasonCode: 'spam'}, {action: 'FORWARD', text: 'proszę sprawdzić'}]) {
        const r = await s.mod('POST', '/mod/decide', {id, rev, ...more});
        assert.deepEqual([r.status, r.body.code], [403, 'barred'], `${name} ${more.action}`);
      }
      assert.equal(s.waiting(id).status, 'PENDING', name);
    }
  } finally { s.server.close(); s.db.close(); }
});

test('an approved station is published and can be undone for ten minutes, without a trace on the map', async () => {
  const s = await service();
  try {
    const id = await send(s.author, 1, {photos: [{imageBase64: await s.photo('#cc6633'), takenAt: '2026-08'}]}), {rev, photos: [{url, takenAt}]} = await s.item(id);
    assert.equal(takenAt, '2026-08', 'the month read from the photo goes with it');
    assert.equal((await s.mod('POST', '/mod/decide', {id, rev: 'inna', action: 'APPROVE'})).body.code, 'changed');
    const r = await s.mod('POST', '/mod/decide', {id, rev, action: 'APPROVE'});
    assert.deepEqual([r.status, r.body.used, r.body.decision.action, r.body.decision.author], [200, 1, 'APPROVE', 'Autor']);
    assert.equal(s.points(), 10); assert.equal(s.points(s.mod.id), 0, 'no points for decisions');
    const find = async () => (await s.author('GET', '/towers?q=BT_UA_21')).body.items, [tower] = await find();
    assert.equal(tower.addedBy, 'Autor');
    assert.equal((await s.mod('POST', '/mod/decide', {id, rev, action: 'APPROVE'})).status, 404, 'not twice');

    // Somebody writes about it in the meantime.
    await s.admin('POST', `/towers/${tower.id}/comments`, {text: 'Tu nic nie ma'});
    const other = await s.account('Ihor', 'MODERATOR');
    assert.equal((await other('POST', '/mod/undo', {id: r.body.decision.id})).status, 404, 'only one’s own');
    assert.equal((await s.mod('POST', '/mod/undo', {id: r.body.decision.id})).status, 200);
    assert.deepEqual([(await find()).length, s.points(), s.waiting(id).status, s.waiting(id).adminOnly], [0, 0, 'PENDING', 0]);
    assert.equal((await s.author('GET', `/towers/${tower.id}`)).status, 404);
    assert.equal((await s.author('GET', `/towers/${tower.id}/history`)).status, 404);
    assert.equal((await s.author('POST', `/towers/${tower.id}/comments`, {text: 'Komentarz'})).status, 404);
    assert.equal((await s.queue()).used, 0);
    assert.ok(onDisk(url));

    // Approved after all: the same station again, with what belongs to it.
    const again = await s.decide(id, 'APPROVE'); assert.equal(again.status, 200);
    const [back] = await find(); assert.equal(back.id, tower.id); assert.equal(s.points(), 10);
    assert.equal((await s.author('GET', `/towers/${tower.id}/comments`)).body.length, 1);
    assert.deepEqual((await s.author('GET', `/towers/${tower.id}/photos`)).body.map((p: any) => [p.url, p.status, Boolean(p.isMain), p.takenAt]), [[url, 'APPROVED', true, '2026-08']]);
    assert.equal((s.db.prepare("SELECT COUNT(*) AS n FROM tower_history WHERE towerId=? AND changeType='CREATED'").get(tower.id) as any).n, 1);

    s.db.prepare('UPDATE moderator_decisions SET createdAt=? WHERE id=?').run(new Date(Date.now() - 11 * 60_000).toISOString(), again.body.decision.id);
    assert.equal((await s.mod('POST', '/mod/undo', {id: again.body.decision.id})).body.code, 'late');
    assert.equal((await find()).length, 1);
  } finally { s.server.close(); s.db.close(); }
});

test('a refusal needs a reason, hides instead of deleting, and comes back within 30 days', async () => {
  const s = await service();
  try {
    await s.author('POST', '/towers/BTMAP_old/comments', {text: 'Реклама', imageBase64: await s.photo('#778899')});
    const id = (s.db.prepare("SELECT id FROM queue WHERE type='COMMENT'").get() as any).id, shown = async () => (await s.author('GET', '/towers/BTMAP_old/comments')).body.length + (await s.author('GET', '/towers/BTMAP_old/photos')).body.length;
    const [{url}] = (await s.item(id)).photos;
    assert.equal(await shown(), 2, 'its author sees it waiting');
    for (const more of [{}, {reasonCode: 'people'}, {reasonCode: '__proto__'}, {text: 'bo tak'}]) assert.equal((await s.decide(id, 'REJECT', more)).body.code, 'reason');
    const r = await s.decide(id, 'REJECT', {reasonCode: 'spam', text: 'x'.repeat(900)});
    assert.equal(r.status, 200);
    assert.deepEqual([await shown(), s.waiting(id).status, s.waiting(id).reason!.length, onDisk(url)], [0, 'REJECTED', 500, true]);
    const [mine] = (await s.author('GET', '/my/submissions')).body;
    assert.deepEqual([mine.status, mine.reasonCode, mine.reason.startsWith('Spam. xxx')], ['REJECTED', 'spam', true]);
    assert.ok(!(await s.admin('GET', '/admin/comments')).body.length);

    // The administrator brings it back; it is no longer the moderator's.
    const taken = await s.admin('POST', `/admin/moderator-decisions/${r.body.decision.id}/take-back`, {why: 'To nie reklama'});
    assert.deepEqual([taken.status, taken.body.takenBack, taken.body.suspended], [200, 1, false]);
    assert.deepEqual([await shown(), {...s.waiting(id)}], [2, {status: 'PENDING', adminOnly: 1, reason: null, reasonCode: null}]);
    assert.equal(await s.item(id), undefined);
    const [waits] = (await s.admin('GET', '/admin/queue')).body;
    assert.deepEqual([waits.passedOn.nick, waits.passedOn.takenBack], ['Kasia', 'REJECT']);
    const seen = (await s.mod('GET', '/mod/decisions')).body;
    assert.deepEqual([seen.takenBack, seen.items[0].takenBack.why, seen.items[0].undoUntil], [1, 'To nie reklama', undefined]);
    assert.equal((await s.mod('POST', '/mod/undo', {id: r.body.decision.id})).status, 409);
    assert.equal((await s.admin('POST', `/admin/moderator-decisions/${r.body.decision.id}/take-back`)).status, 404, 'not twice');
    assert.equal((await s.admin('POST', '/admin/moderate', {id, action: 'APPROVE'})).status, 200);
    assert.equal(s.points(), 15);

    // After 30 days a refusal is final and its picture goes.
    await s.author('POST', '/towers/BTMAP_old/photos', {imageBase64: await s.photo('#102030')});
    const second = (s.db.prepare("SELECT id FROM queue WHERE type='PHOTO'").get() as any).id, file = (await s.item(second)).photos[0].url, no = (await s.decide(second, 'REJECT', {reasonCode: 'unreadable'})).body.decision.id;
    s.db.prepare('UPDATE moderator_decisions SET createdAt=? WHERE id=?').run(ago(RULES.restoreDays + 2), no);
    assert.equal((await s.admin('POST', `/admin/moderator-decisions/${no}/take-back`)).body.code, 'late');
    assert.ok(onDisk(file));
    createApp(s.db); // the server starts again and tidies up
    assert.ok(!onDisk(file)); assert.ok(onDisk(url));
    assert.equal((s.db.prepare('SELECT COUNT(*) AS n FROM photos WHERE url=?').get(file) as any).n, 0);
  } finally { s.server.close(); s.db.close(); }
});

test('a cell goes on a known station and comes off it again; other changes of stations are the administrator’s', async () => {
  const s = await service();
  try {
    const cells = [
      {key: `LTE:${100100 * 256 + 2}:6:1300`, plmn: '25503', tac: 7, band: '1800', lat: 49.011, lng: 31.511, dbm: -80, n: 31}, // new on the station
      {key: `LTE:${100100 * 256 + 1}:99:1300`, plmn: '25503', tac: 7, band: '1800', lat: 49.011, lng: 31.511, dbm: -80, n: 4}, // another PCI
      {key: `LTE:${777777 * 256 + 1}:9:1300`, plmn: '25503', tac: 7, band: '1800', lat: 49.011, lng: 31.511, dbm: -80, n: 4}, // no such station
    ];
    const sent = await s.author('POST', '/submit/cells', {cells, source: {kind: 'route', name: 'Dojazd do domu'}});
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const list = await s.queue();
    assert.deepEqual([list.items.length, list.others], [1, 2]);
    const [cell] = list.items;
    assert.deepEqual([cell.kind, cell.title, cell.stationId, cell.checks.map((c: any) => c.code)], ['cell', 'LTE 1800 (b3) · eNB 100100 · CID 2', 'BT_UA_100 · вул. Стара 1', ['node', 'cells', 'heard']]);
    assert.ok(!JSON.stringify(list).includes('Dojazd'), 'the name of the route stays with the administrator');
    const bands = () => JSON.parse((s.db.prepare("SELECT operators FROM towers WHERE id='BTMAP_old'").get() as any).operators)[0].bands, before = bands();
    const r = await s.decide(cell.id, 'APPROVE'); assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([bands().length, s.points()], [2, 2]);
    assert.equal((await s.mod('POST', '/mod/undo', {id: r.body.decision.id})).status, 200);
    assert.equal(bands().length, 1); assert.partialDeepStrictEqual(bands()[0], before[0]); assert.equal(s.points(), 0);
    assert.equal((s.db.prepare("SELECT COUNT(*) AS n FROM tower_history WHERE towerId='BTMAP_old'").get() as any).n, 0);

    // Taken back after somebody else changed the station: only this cell goes.
    const again = (await s.decide(cell.id, 'APPROVE')).body.decision.id, now = bands();
    s.db.prepare("UPDATE towers SET operators=? WHERE id='BTMAP_old'").run(JSON.stringify([{name: 'Kyivstar', stationIds: ['BT_UA_100'], bands: [...now, {tech: 'LTE', band: '900 (b8)', nodeId: 100100, cellId: 11, pci: 7, earfcn: 3600}]}]));
    assert.equal((await s.admin('POST', `/admin/moderator-decisions/${again}/take-back`)).status, 200);
    assert.deepEqual(bands().map((b: any) => b.cellId), [1, 11]);
  } finally { s.server.close(); s.db.close(); }
});

test('a hard case goes to the administrator with a note', async () => {
  const s = await service();
  try {
    const id = await send(s.author);
    assert.equal((await s.decide(id, 'FORWARD', {text: ' ?   '})).body.code, 'note');
    const r = await s.decide(id, 'FORWARD', {text: 'Dwa numery na jednym maszcie'});
    assert.deepEqual([r.status, s.waiting(id).status, s.waiting(id).adminOnly, (await s.queue()).items.length], [200, 'PENDING', 1, 0]);
    assert.deepEqual((({nick, note}: any) => [nick, note])((await s.admin('GET', '/admin/queue')).body[0].passedOn), ['Kasia', 'Dwa numery na jednym maszcie']);
    assert.equal((await s.admin('POST', `/admin/moderator-decisions/${r.body.decision.id}/take-back`)).status, 404, 'there is nothing to take back');
    assert.equal((await s.mod('POST', '/mod/undo', {id: r.body.decision.id})).status, 200);
    assert.equal((await s.queue()).items.length, 1);
    const second = await s.decide(id, 'FORWARD', {text: 'Jednak przekazuję'});
    await s.admin('POST', '/admin/moderate', {id, action: 'APPROVE'});
    assert.equal((await s.mod('POST', '/mod/undo', {id: second.body.decision.id})).body.code, 'decided', 'the administrator has decided');
    assert.equal(s.waiting(id).status, 'APPROVED');
  } finally { s.server.close(); s.db.close(); }
});

test('limits: 50 decisions a day, ten about one person; three taken back suspend the role', async () => {
  const s = await service();
  try {
    const ids: string[] = []; for (let n = 1; n <= 11; n++) ids.push(await send(s.author, n));
    for (const id of ids.slice(0, 10)) assert.equal((await s.decide(id, 'APPROVE')).status, 200);
    const last = await s.item(ids[10]); assert.equal(last.author.full, true);
    for (const more of [{action: 'APPROVE'}, {action: 'FORWARD', text: 'proszę sprawdzić'}]) assert.deepEqual((({status, body}: any) => [status, body.code])(await s.mod('POST', '/mod/decide', {id: last.id, rev: last.rev, ...more})), [429, 'authorLimit']);
    const other = await s.account('Nela'), hers = await send(other, 30), add = s.db.prepare("INSERT INTO moderator_decisions(id,queueId,moderatorId,authorId,type,action,createdAt) VALUES(?,?,?,?,'NEW_STATION','APPROVE',?)");
    for (let i = 0; i < 40; i++) add.run(`d${i}`, `q${i}`, s.mod.id, `a${i}`, i % 2 ? dayStart() : new Date().toISOString());
    assert.equal((await s.queue()).used, 50);
    assert.equal((await s.decide(hers, 'APPROVE')).body.code, 'dayLimit');
    // Yesterday's do not count today.
    s.db.prepare("UPDATE moderator_decisions SET createdAt=? WHERE id='d0'").run(new Date(Date.parse(dayStart()) - 1000).toISOString());
    assert.equal((await s.decide(hers, 'APPROVE')).status, 200);

    const list = (await s.admin('GET', '/admin/moderators')).body;
    assert.deepEqual(list.team.map((m: any) => [m.nick, m.suspended, m.takenBack]), [['Kasia', null, 0]]);
    const real = s.db.prepare("SELECT id FROM moderator_decisions WHERE authorId=? LIMIT 3").all(s.author.id) as any[];
    for (const [i, d] of real.entries()) assert.deepEqual((({takenBack, suspended}: any) => [takenBack, suspended])((await s.admin('POST', `/admin/moderator-decisions/${d.id}/take-back`)).body), [i + 1, i === 2]);
    assert.equal((await s.mod('GET', '/mod/queue')).body.code, 'suspended');
    assert.equal((await s.mod('POST', '/mod/undo', {id: 'd1'})).status, 403);
    assert.equal((await s.mod('GET', '/auth/me')).body.modSuspended, true);
    // After a talk the count starts anew; taking the role away ends it all.
    await s.admin('POST', `/admin/moderators/${s.mod.id}`, {action: 'restore'});
    assert.deepEqual([(await s.mod('GET', '/mod/queue')).status, (await s.admin('GET', '/admin/moderators')).body.team[0].takenBack], [200, 0]);
    await s.admin('POST', `/admin/moderators/${s.mod.id}`, {action: 'suspend'}); assert.equal((await s.mod('GET', '/mod/queue')).status, 403);
    await s.admin('POST', `/admin/moderators/${s.mod.id}`, {action: 'remove'});
    assert.deepEqual([(await s.mod('GET', '/mod/queue')).body.code, (await s.admin('GET', '/admin/moderators')).body.team.length], ['role', 0]);
  } finally { s.server.close(); s.db.close(); }
});

test('decisions mostly about one person are pointed out', async () => {
  const s = await service();
  try {
    const add = s.db.prepare("INSERT INTO moderator_decisions(id,queueId,moderatorId,authorId,type,action,createdAt) VALUES(?,?,?,?,'NEW_STATION','APPROVE',?)");
    for (let i = 0; i < 10; i++) add.run(`d${i}`, `q${i}`, s.mod.id, i < 7 ? s.author.id : `a${i}`, new Date(Date.now() - i * 60_000).toISOString());
    const flagged = async () => (await s.admin('GET', '/admin/moderators')).body.decisions.filter((d: any) => d.sameAuthor).map((d: any) => [d.id, d.sameAuthor]);
    assert.deepEqual(await flagged(), []);
    s.db.prepare("UPDATE moderator_decisions SET authorId=? WHERE id='d7'").run(s.author.id);
    assert.deepEqual(await flagged(), [['d0', 8]]);
  } finally { s.server.close(); s.db.close(); }
});

test('the role is asked for once the conditions are met, and given only by the administrator', async () => {
  const s = await service();
  try {
    const add = s.db.prepare("INSERT INTO queue(id,type,data,userNick,status,createdAt,userId) VALUES(?,?,'{}','Autor',?,'2026-11-01',?)");
    let n = 0; const give = (type: string, status: string, times: number) => { for (let i = 0; i < times; i++) add.run(`g${n++}`, type, status, s.author.id); };
    const standing = async () => (await s.author('GET', '/my/moderator')).body, ask = () => s.author('POST', '/my/moderator', {});
    // Comments, links and points set by hand do not count.
    give('COMMENT', 'APPROVED', 90); give('NODE_LINK', 'APPROVED', 50); s.db.prepare('UPDATE users SET points=5000 WHERE id=?').run(s.author.id);
    assert.deepEqual((({points, meets, can}: any) => [points, meets, can])(await standing()), [0, {points: false, account: true, rejected: true}, false]);
    assert.equal((await ask()).status, 403);
    give('NEW_STATION', 'APPROVED', 90); give('CELL', 'APPROVED', 20); give('PHOTO', 'APPROVED', 4); // 900 + 40 + 60
    assert.equal((await standing()).points, 1000);
    give('NEW_STATION', 'REJECTED', 29); // 29 of 283 is over 10%
    assert.deepEqual((({rejected, decided, can}: any) => [rejected, decided, can])(await standing()), [29, 283, false]);
    s.db.prepare("UPDATE queue SET status='WITHDRAWN' WHERE id IN (SELECT id FROM queue WHERE status='REJECTED' LIMIT 2)").run();
    s.db.prepare('UPDATE users SET createdAt=? WHERE id=?').run(ago(29), s.author.id); assert.equal((await ask()).status, 403);
    s.db.prepare('UPDATE users SET createdAt=? WHERE id=?').run(ago(31), s.author.id); assert.equal((await standing()).can, true);

    assert.equal((await ask()).body.request.status, 'PENDING');
    assert.equal((await ask()).status, 403, 'one request at a time');
    assert.equal((s.db.prepare('SELECT role FROM users WHERE id=?').get(s.author.id) as any).role, 'USER', 'never by itself');
    const requests = async () => (await s.admin('GET', '/admin/moderators')).body.requests;
    const [r] = await requests(); assert.deepEqual([r.nick, r.points, r.rejected, r.decided], ['Autor', 1000, 27, 281]);
    assert.equal((await s.admin('GET', '/admin/overview')).body.queue.moderatorRequests, 1);

    // Refused: another request after 30 days.
    await s.admin('POST', `/admin/moderator-requests/${r.id}`, {grant: false});
    assert.deepEqual([(await standing()).request.status, (await ask()).status], ['REFUSED', 403]);
    s.db.prepare('UPDATE moderator_requests SET decidedAt=?').run(ago(31));
    assert.equal((await ask()).status, 200);
    const [again] = await requests();
    assert.equal((await s.admin('POST', `/admin/moderator-requests/${again.id}`, {grant: 'yes'})).status, 404);
    assert.equal((await s.admin('POST', `/admin/moderator-requests/${again.id}`, {grant: true})).status, 200);
    assert.equal((await s.author('GET', '/mod/queue')).status, 200);
    assert.equal((await s.author('GET', '/auth/me')).body.role, 'MODERATOR');

    // A request of an account blocked in the meantime gives nothing.
    const bad = await s.account('Zly'); s.db.prepare("INSERT INTO moderator_requests(id,userId,createdAt) VALUES('z',?,'2026-12-01')").run(bad.id);
    s.db.prepare("UPDATE users SET role='BLOCKED' WHERE id=?").run(bad.id);
    assert.equal((await s.admin('POST', '/admin/moderator-requests/z', {grant: true})).status, 409);
    assert.equal((s.db.prepare('SELECT role FROM users WHERE id=?').get(bad.id) as any).role, 'BLOCKED');
  } finally { s.server.close(); s.db.close(); }
});

test('the author cannot slip other words or pictures past the moderator', async () => {
  const s = await service();
  try {
    const p = (await s.author('POST', '/towers/BTMAP_old/photos', {imageBase64: await s.photo('#102040'), caption: 'вежа'})).body;
    const id = (s.db.prepare("SELECT id FROM queue WHERE type='PHOTO'").get() as any).id, seen = await s.item(id);
    assert.equal((await s.author('PATCH', `/towers/BTMAP_old/photos/${p.id}`, {caption: 'реклама'})).status, 200);
    assert.equal((await s.mod('POST', '/mod/decide', {id, rev: seen.rev, action: 'APPROVE'})).body.code, 'changed');
    assert.equal((await s.item(id)).photos[0].caption, 'реклама', 'the moderator sees the words it would be published with');
    assert.equal((await s.admin('GET', '/admin/queue')).body[0].data.caption, 'реклама', 'and so does the administrator');
    await s.decide(id, 'REJECT', {reasonCode: 'spam'});
    assert.equal((await s.author('PATCH', `/towers/BTMAP_old/photos/${p.id}`, {caption: 'ще раз'})).status, 409);
    // Removed by its author: there is nothing to bring back.
    await s.author('DELETE', `/towers/BTMAP_old/photos/${p.id}`);
    const d = (await s.mod('GET', '/mod/decisions')).body.items[0];
    assert.equal((await s.mod('POST', '/mod/undo', {id: d.id})).body.code, 'gone');
    assert.equal(s.waiting(id).status, 'REJECTED');
  } finally { s.server.close(); s.db.close(); }
});

test('a registry station that is not in BTMap yet is new; its copy disappears again with the decision', async () => {
  const s = await service();
  try {
    s.db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status,country) VALUES('UKE_w1','WAR1','Warszawa, Prosta 1','Mazowieckie',52.23,20.99,?,'UKE','APPROVED','PL')").run(JSON.stringify([{name: 'Play', stationIds: ['WAR1'], bands: [{tech: 'LTE', band: '1800'}]}]));
    const data = {...station(), operator: 'Play', stationId: 'WAR1', address: 'Warszawa, Prosta 1', province: 'Mazowieckie', lat: 52.2301, lng: 20.9901, sourceTowerId: 'UKE_w1', cells: []};
    const id = (await s.author('POST', '/submit', {type: 'NEW_STATION', data})).body.id, i = await s.item(id);
    assert.deepEqual(i.checks.map((c: any) => [c.code, c.ok]), [['number', true], ['registry', true], ['nobodyNear', true], ['noCells', true]]);
    const r = await s.decide(id, 'APPROVE'); assert.equal(r.status, 200);
    const status = () => (s.db.prepare("SELECT status FROM towers WHERE id='BTMAP_w1'").get() as any).status;
    assert.equal(status(), 'APPROVED');
    // A second one for the same station is a change now.
    const second = (await s.author('POST', '/submit', {type: 'NEW_STATION', data})).body.id; assert.equal(await s.item(second), undefined);
    await s.mod('POST', '/mod/undo', {id: r.body.decision.id});
    assert.equal(status(), 'HIDDEN');
    assert.equal((s.db.prepare("SELECT status FROM towers WHERE id='UKE_w1'").get() as any).status, 'APPROVED', 'the registry stays untouched');
    assert.equal((await s.admin('POST', '/admin/moderate', {id: second, action: 'APPROVE'})).body.towerId, 'BTMAP_w1');
    assert.equal(status(), 'APPROVED');
  } finally { s.server.close(); s.db.close(); }
});
