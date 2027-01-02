import { say } from './i18n.ts';

const MONTHS = {
  pl: ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  uk: ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'],
};
const SHORT = {
  pl: ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  uk: ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'],
};

/** The twelve months in the language of the page. */
export const monthNames = () => MONTHS.pl.map((_, i) => say(MONTHS.pl[i], MONTHS.en[i], MONTHS.uk[i]));

/** "sie 2026" from "2026-08"; '' when there is no month. */
export function monthLabel(ym?: string | null): string {
  const i = Number(ym?.slice(5, 7)) - 1;
  return ym && i >= 0 && i < 12 ? `${say(SHORT.pl[i], SHORT.en[i], SHORT.uk[i])} ${ym.slice(0, 4)}` : '';
}

const TAKEN = 0x9003, DIGITISED = 0x9004, CHANGED = 0x0132, EXIF_PART = 0x8769;

/** The month from an EXIF block that begins at `start`, or null when nothing readable begins there. */
function exifMonth(bytes: Uint8Array, start: number): string | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset + start), little = bytes[start] === 0x49;
  const entries = (at: number) => {
    const found = new Map<number, number>();
    for (let i = 0, n = view.getUint16(at, little); i < n && i < 200; i++) found.set(view.getUint16(at + 2 + i * 12, little), at + 10 + i * 12);
    return found;
  };
  // A date is 20 characters, so the entry holds the place where it is written: "2026:08:15 12:30:00".
  const month = (entry?: number) => {
    if (entry === undefined) return null;
    const at = start + view.getUint32(entry, little);
    return String.fromCharCode(...bytes.subarray(at, at + 19)).match(/^((?:19|20)\d{2}):(0[1-9]|1[0-2]):\d{2} \d{2}:\d{2}:\d{2}$/)?.slice(1).join('-') ?? null;
  };
  try {
    const main = entries(view.getUint32(4, little)), part = main.get(EXIF_PART);
    const exif = part === undefined ? new Map<number, number>() : entries(view.getUint32(part, little));
    return month(exif.get(TAKEN)) ?? month(exif.get(DIGITISED)) ?? month(main.get(CHANGED));
  } catch {
    return null; // Points outside the file: these bytes only looked like EXIF.
  }
}

/**
 * The month a photo was taken ("YYYY-MM"), as the camera wrote it: in the EXIF block of a JPEG, HEIC,
 * PNG or WebP, in an editor's notes, or in a name such as IMG_20260815_123000. Null when the file does
 * not say; the day it was saved on this device is not an answer, and neither is a date yet to come.
 */
export function monthTaken(bytes: Uint8Array, name: string, now = new Date()): string | null {
  const past = (ym: string | null | undefined) => ym && ym <= `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}` ? ym : null;
  for (let i = 0; i + 8 < bytes.length; i++) {
    const a = bytes[i];
    if (!(a === 0x49 && bytes[i + 1] === 0x49 && bytes[i + 2] === 0x2a && bytes[i + 3] === 0) && !(a === 0x4d && bytes[i + 1] === 0x4d && bytes[i + 2] === 0 && bytes[i + 3] === 0x2a)) continue;
    const found = past(exifMonth(bytes, i));
    if (found) return found;
  }
  const notes = new TextDecoder('latin1').decode(bytes.subarray(0, 256 * 1024)).match(/(?:DateTimeOriginal|DateCreated)(?:="|>)((?:19|20)\d{2}-(?:0[1-9]|1[0-2]))-/);
  if (past(notes?.[1])) return notes![1];
  const named = /screen|zrzut/i.test(name) ? null : name.match(/(?:^|\D)((?:19|20)\d{2})(0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[_-](?:[01]\d|2[0-3])[0-5]\d[0-5]\d/);
  return past(named && `${named[1]}-${named[2]}`);
}
