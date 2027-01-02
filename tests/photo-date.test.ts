import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {monthLabel, monthTaken} from '../src/lib/photoDate.ts';

const now = new Date(2027, 0, 2);
const plain = () => sharp({create: {width: 40, height: 30, channels: 3, background: '#47a'}});
const dated = (format: 'jpeg' | 'png' | 'webp', IFD0: Record<string, string>, IFD2: Record<string, string> = {}) => plain().withExif({IFD0, IFD2}).toFormat(format).toBuffer();

test('the month a photo was taken is read from every format a browser opens', async () => {
  for (const format of ['jpeg', 'png', 'webp'] as const) {
    assert.equal(monthTaken(await dated(format, {DateTime: '2026:12:30 10:00:00'}, {DateTimeOriginal: '2026:08:15 12:30:00'}), 'a.jpg', now), '2026-08', `${format}: when it was taken, not when it was edited`);
  }
  assert.equal(monthTaken(await dated('jpeg', {DateTime: '2025:03:01 10:00:00'}), 'a.jpg', now), '2025-03', 'the only date there is');
});

test('a photo that does not say when it was taken gets no month', async () => {
  const bare = await plain().jpeg().toBuffer();
  assert.equal(monthTaken(bare, '1000012345.jpg', now), null);
  assert.equal(monthTaken(bare, 'IMG-20260815-WA0003.jpg', now), null, 'the day a messenger received it');
  assert.equal(monthTaken(bare, 'Screenshot_20260815_123000.jpg', now), null);
  assert.equal(monthTaken(await dated('jpeg', {}, {DateTimeOriginal: '2031:08:15 12:30:00'}), 'a.jpg', now), null, 'a camera with a wrong clock');
  assert.equal(monthTaken(await dated('jpeg', {}, {DateTimeOriginal: '0000:00:00 00:00:00'}), 'a.jpg', now), null);
  assert.equal(monthTaken(new Uint8Array([0x49, 0x49, 0x2a, 0, 255, 255, 255, 255, 1, 2]), 'a.jpg', now), null, 'bytes that only look like EXIF');
});

test('the name a camera gives is enough when the rest was stripped', async () => {
  const bare = await plain().jpeg().toBuffer();
  for (const name of ['IMG_20260815_123000.jpg', 'PXL_20260815_101112345.jpg', '20260815_123000(0).jpg']) assert.equal(monthTaken(bare, name, now), '2026-08', name);
});

test('a month is written in words', () => {
  assert.equal(monthLabel('2026-08'), 'sie 2026');
  assert.deepEqual([monthLabel(null), monthLabel('2026-13')], ['', '']);
});
