import { say } from './i18n.ts';
import { isHeic, isWholeHeic } from './heic.ts';
import { monthTaken } from './photoDate.ts';

export { looksLikePhoto, PHOTO_ACCEPT } from './heic.ts';

/** The server keeps photos at most this long on the longer side, so nothing bigger is sent. */
const LONGEST_SIDE = 1920;

const QUALITY = 0.88;

/** The picture drawn on a canvas, at most `longest` px on its longer side. Transparent parts come out white. */
function drawn(picture: ImageBitmap | HTMLCanvasElement, longest: number): HTMLCanvasElement {
  const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const paper = canvas.getContext('2d')!;
  paper.fillStyle = '#fff';
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * The whole chosen file, read at once into memory. A device only lends it: some tablets give access
 * to a photo from the gallery for a while and then refuse, so nothing may go back to it later, when
 * the form is sent.
 */
async function held(file: File): Promise<File> {
  const bytes = await file.arrayBuffer().catch(() => {
    throw new Error(say(
      `Urządzenie nie udostępniło zdjęcia „${file.name}”. Jeśli jest tylko w chmurze, pobierz je na urządzenie i wybierz ponownie.`,
      `The device did not hand over the photo “${file.name}”. If it is only in the cloud, download it to the device and choose it again.`,
      `Пристрій не надав фото «${file.name}». Якщо воно лише в хмарі, завантажте його на пристрій і виберіть ще раз.`,
    ));
  });
  return new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
}

const isJpeg = async (file: Blob) => {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return head[0] === 0xff && head[1] === 0xd8;
};

/**
 * The photo opened by the browser, or null. A browser refuses a JPEG without its end mark, though a
 * phone's gallery shows it as if nothing was wrong; with the mark put back it opens. (An <img> loads
 * such a file too, but draws it black.)
 */
async function opened(file: File): Promise<ImageBitmap | null> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (bitmap || !await isJpeg(file)) return bitmap;
  return createImageBitmap(new Blob([file, new Uint8Array([0xff, 0xd9])], { type: 'image/jpeg' })).catch(() => null);
}

/** What a file really is, by its first bytes: the name often says JPG whatever is inside. */
async function kindOf(file: Blob): Promise<string> {
  if (await isJpeg(file)) return 'JPEG';
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer()), text = String.fromCharCode(...head);
  if (text.startsWith('\x89PNG')) return 'PNG';
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return 'WebP';
  if (text.startsWith('II*\0') || text.startsWith('MM\0*')) return 'TIFF/DNG';
  if (text.slice(4, 8) === 'ftyp') return text.slice(8).trim().toUpperCase();
  return [...head.subarray(0, 4)].map(b => b.toString(16).padStart(2, '0')).join(' ');
}

/** The refusal names the format and the size, so a screenshot of it is enough to find the cause. */
async function unreadable(file: File): Promise<Error> {
  const { name } = file;
  const about = `${await kindOf(file).catch(() => '?')}, ${(file.size / 1024 / 1024).toFixed(1)} MB`;
  return new Error(say(
    `Nie udało się otworzyć zdjęcia „${name}” (${about}). Zapisz je jako JPG i wybierz ponownie.`,
    `The photo “${name}” (${about}) could not be opened. Save it as JPG and choose it again.`,
    `Не вдалося відкрити фото «${name}» (${about}). Збережіть його як JPG і виберіть ще раз.`,
  ));
}

/**
 * HEIC from an iPhone, which only Safari opens by itself. The converter for other browsers (about
 * 0.8 MB over the network) is fetched only when it is needed.
 */
async function openedHeic(file: File): Promise<ImageBitmap | null> {
  if (!await isWholeHeic(file)) {
    throw new Error(say(
      `Plik „${file.name}” jest niekompletny. Pobierz go jeszcze raz i wybierz ponownie.`,
      `The file “${file.name}” is incomplete. Download it again and choose it once more.`,
      `Файл «${file.name}» неповний. Завантажте його ще раз і виберіть знову.`,
    ));
  }
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (bitmap) return bitmap;
  const converter = await import('heic-to/csp').catch(() => null);
  if (!converter) {
    throw new Error(say(
      `Nie udało się przygotować zdjęcia „${file.name}”. Sprawdź połączenie, odśwież stronę i spróbuj ponownie.`,
      `The photo “${file.name}” could not be prepared. Check the connection, reload the page and try again.`,
      `Не вдалося підготувати фото «${file.name}». Перевірте з’єднання, оновіть сторінку й спробуйте ще раз.`,
    ));
  }
  return converter.heicTo({ blob: file, type: 'bitmap' }).catch(() => null);
}

/**
 * A chosen photo ready to be sent: a JPEG in memory, no longer than the server keeps, with a small
 * picture of it to show in the form and the month it was taken, if the file says so ("YYYY-MM").
 * Refuses a file that does not open.
 */
export async function choosePhoto(chosen: File, previewSide: number): Promise<{ file: File; preview: string; takenAt: string | null }> {
  const file = await held(chosen);
  // Now, because the JPEG below no longer carries it.
  const takenAt = monthTaken(new Uint8Array(await file.arrayBuffer()), file.name);
  const bitmap = await (await isHeic(file) ? openedHeic(file) : opened(file));
  if (!bitmap) throw await unreadable(file);
  const canvas = drawn(bitmap, LONGEST_SIDE);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
  if (!jpeg) throw await unreadable(file);
  const preview = drawn(canvas, previewSide).toDataURL('image/jpeg', 0.8);
  // Ten photos in a row: the big canvas is given back now, not when the browser gets round to it.
  canvas.width = canvas.height = 0;
  const name = `${file.name.replace(/\.[a-z0-9]{2,5}$/i, '')}.jpg`;
  return { file: new File([jpeg], name, { type: 'image/jpeg', lastModified: file.lastModified }), preview, takenAt };
}

/** A photo from `choosePhoto` as a data URL, the way it travels to the server. */
export const photoDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
