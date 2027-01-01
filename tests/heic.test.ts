import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isHeic, isWholeHeic, looksLikePhoto} from '../src/lib/heic.ts';

/** The first box of an ISO media file: its main brand, then the compatible ones. */
function head(main: string, ...compatible: string[]) {
  const bytes = Buffer.alloc(16 + compatible.length * 4 + 64);
  bytes.writeUInt32BE(16 + compatible.length * 4, 0);
  bytes.write('ftyp' + main, 4, 'latin1');
  compatible.forEach((brand, i) => bytes.write(brand, 16 + i * 4, 'latin1'));
  return new Blob([bytes]);
}

test('HEIC is recognised by its content, whatever the file is called', async () => {
  assert.equal(await isHeic(head('heic', 'mif1', 'MiHB', 'miaf', 'heic')), true, 'iPhone photo');
  assert.equal(await isHeic(head('mif1', 'mif1', 'heic')), true, 'generic container holding HEIC');
  assert.equal(await isHeic(head('mif1', 'miaf')), true, 'generic container without details');
  assert.equal(await isHeic(head('msf1', 'hevc')), true, 'burst');
});

test('photos browsers open themselves are left alone', async () => {
  assert.equal(await isHeic(head('avif', 'mif1', 'miaf')), false, 'AVIF');
  assert.equal(await isHeic(head('mif1', 'avif', 'miaf')), false, 'AVIF in a generic container');
  assert.equal(await isHeic(head('isom', 'mp41')), false, 'video');
  assert.equal(await isHeic(new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(60).fill(0)])])), false, 'JPEG');
  assert.equal(await isHeic(new Blob([])), false, 'empty file');
});

test('a HEIC file cut short by a broken download is noticed', async () => {
  const part = (kind: string, size: number) => { const b = Buffer.alloc(size); b.writeUInt32BE(size, 0); b.write(kind, 4, 'latin1'); return b; };
  const whole = Buffer.concat([part('ftyp', 32), part('meta', 900), part('mdat', 5000)]);
  assert.equal(await isWholeHeic(new Blob([whole])), true);
  assert.equal(await isWholeHeic(new Blob([whole.subarray(0, 3000)])), false, 'cut inside the picture');
  assert.equal(await isWholeHeic(new Blob([whole.subarray(0, 935)])), false, 'cut inside a header');
  const open = part('mdat', 5000); open.writeUInt32BE(0, 0);
  assert.equal(await isWholeHeic(new Blob([part('ftyp', 32), open])), true, 'last part without a size');
  const long = part('mdat', 5000); long.writeUInt32BE(1, 0); long.writeBigUInt64BE(5000n, 8);
  assert.equal(await isWholeHeic(new Blob([part('ftyp', 32), long])), true, '64-bit size');
});

test('a HEIC file without a type still counts as a photo', () => {
  assert.equal(looksLikePhoto({name: 'IMG_0412.HEIC', type: ''}), true);
  assert.equal(looksLikePhoto({name: 'IMG_0412.heif', type: 'application/octet-stream'}), true);
  assert.equal(looksLikePhoto({name: 'photo', type: 'image/jpeg'}), true);
  assert.equal(looksLikePhoto({name: 'notes.pdf', type: 'application/pdf'}), false);
});
