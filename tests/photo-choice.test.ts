import {test} from 'node:test';
import assert from 'node:assert/strict';
import {choosePhoto} from '../src/lib/photo.ts';
import {dotScale} from '../src/lib/dots.ts';

/** A file from a tablet's gallery: it can be read while it is being chosen, and not a minute later. */
class LentFile extends File {
  open = true; reads = 0;
  override async arrayBuffer() { this.reads++; if (!this.open) throw new DOMException('The requested file could not be read', 'NotReadableError'); return super.arrayBuffer(); }
}

// The few things a browser does here: open the picture, draw it and give back a JPEG.
const sizes: number[][] = [];
Object.assign(globalThis, {
  createImageBitmap: async () => { return {width: 4000, height: 3000, close() {}}; },
  document: {createElement: () => ({
    width: 0, height: 0, getContext: () => ({fillRect() {}, drawImage(_: unknown, __: number, ___: number, w: number, h: number) { sizes.push([w, h]); }}),
    toBlob: (done: (b: Blob) => void, type: string) => done(new Blob(['small jpeg'], {type})), toDataURL: () => 'data:image/jpeg;base64,AA==',
  })},
});

test('a chosen photo no longer needs the file it came from', async () => {
  const lent = new LentFile(['a picture'], 'IMG_20260815_123000.HEIC.JPG', {type: 'image/jpeg', lastModified: 5});
  const {file, preview, takenAt} = await choosePhoto(lent, 320);
  lent.open = false;
  assert.equal(lent.reads, 1, 'the device is asked for it once');
  assert.equal(await file.text(), 'small jpeg');
  assert.deepEqual([file.name, file.type, file.lastModified], ['IMG_20260815_123000.HEIC.jpg', 'image/jpeg', 5]);
  assert.equal(takenAt, '2026-08', 'read while the file was still there');
  assert.match(preview, /^data:image\/jpeg/);
  assert.deepEqual(sizes, [[1920, 1440], [320, 240]], 'no larger than the server keeps');
});

test('a photo the device does not hand over is refused by name', async () => {
  const lent = new LentFile(['x'], 'chmura.jpg'); lent.open = false;
  await assert.rejects(choosePhoto(lent, 320), /chmura\.jpg/);
});

test('dots shrink as the map zooms out', () => {
  const scales = [5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 18].map(dotScale);
  assert.ok(scales.every((s, i) => !i || s >= scales[i - 1]), scales.join());
  assert.equal(scales.at(-1), 1);
  assert.ok(dotScale(8) < 0.4 && dotScale(5) > 0.2);
});
