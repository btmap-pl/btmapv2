/** HEIC brands: still pictures, bursts and the variants cameras write. */
const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs']);
/** Brands of the container alone; AVIF uses it too, and browsers open AVIF. */
const CONTAINER_BRANDS = new Set(['mif1', 'mif2', 'msf1', 'miaf']);

/**
 * Whether a file is HEIC, the format iPhones save photos in. Read from the first bytes: after a
 * messenger or a cable the name and the type are often missing or say JPG.
 */
export async function isHeic(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 128).arrayBuffer());
  if (head.length < 16) return false;
  const word = (at: number) => String.fromCharCode(...head.subarray(at, at + 4));
  if (word(4) !== 'ftyp') return false;
  const end = Math.min(head.length, new DataView(head.buffer).getUint32(0));
  const brands = [word(8)];
  for (let at = 16; at + 4 <= end; at += 4) brands.push(word(at));
  if (brands.some(b => HEIC_BRANDS.has(b))) return true;
  return CONTAINER_BRANDS.has(brands[0]) && !brands.some(b => b === 'avif' || b === 'avis');
}

/**
 * Whether the whole HEIC file is there. A download cut short still opens, with green blocks in
 * place of the missing part, so its parts are checked against the size of the file.
 */
export async function isWholeHeic(file: Blob): Promise<boolean> {
  for (let at = 0; at < file.size;) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    if (head.byteLength < 8) return false;
    let size = head.getUint32(0);
    if (size === 0) return true; // the last part, up to the end of the file
    if (size === 1) size = head.byteLength === 16 ? Number(head.getBigUint64(8)) : 0;
    if (size < 8 || at + size > file.size) return false;
    at += size;
  }
  return true;
}

/** Whether a chosen file is meant to be a photo. Many systems give HEIC files no type at all. */
export const looksLikePhoto = (file: { type: string; name: string }) =>
  file.type.startsWith('image/') || /\.(heic|heif|hif)$/i.test(file.name);

/** What the file pickers offer: the extensions are for systems that do not know the HEIC type. */
export const PHOTO_ACCEPT = 'image/*,.heic,.heif';
