import { say } from './i18n';
import { isHeic, isWholeHeic } from './heic';

export { looksLikePhoto, PHOTO_ACCEPT } from './heic';

/** The server keeps photos at most this long on the longer side, so nothing bigger is sent. */
const LONGEST_SIDE = 1920;

/** The photo drawn on a canvas, at most `longest` px on its longer side. */
function drawn(photo: ImageBitmap, longest = LONGEST_SIDE): HTMLCanvasElement {
  const scale = Math.min(1, longest / Math.max(photo.width, photo.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(photo.width * scale));
  canvas.height = Math.max(1, Math.round(photo.height * scale));
  canvas.getContext('2d')!.drawImage(photo, 0, 0, canvas.width, canvas.height);
  photo.close();
  return canvas;
}

const isJpeg = async (file: Blob) => {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return head[0] === 0xff && head[1] === 0xd8;
};

/**
 * The photo opened by the browser, with the file it was opened from, or null. A browser refuses a
 * JPEG without its end mark, though a phone's gallery shows it as if nothing was wrong; with the
 * mark put back it opens. (An <img> loads such a file too, but draws it black.)
 */
async function opened(file: File): Promise<{ file: File; bitmap: ImageBitmap } | null> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (bitmap) return { file, bitmap };
  if (!await isJpeg(file)) return null;
  const ended = new File([file, new Uint8Array([0xff, 0xd9])], file.name, { type: 'image/jpeg', lastModified: file.lastModified });
  const mended = await createImageBitmap(ended).catch(() => null);
  return mended && { file: ended, bitmap: mended };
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
async function unreadable(name: string, file: Blob): Promise<Error> {
  const about = `${await kindOf(file).catch(() => '?')}, ${(file.size / 1024 / 1024).toFixed(1)} MB`;
  return new Error(say(
    `Nie udało się otworzyć zdjęcia „${name}” (${about}). Zapisz je jako JPG i wybierz ponownie.`,
    `The photo “${name}” (${about}) could not be opened. Save it as JPG and choose it again.`,
    `Не вдалося відкрити фото «${name}» (${about}). Збережіть його як JPG і виберіть ще раз.`,
  ));
}

/**
 * A photo every browser and the server can read. HEIC from an iPhone opens only in Safari, so it
 * becomes a JPEG here; any other photo is returned as it is. The converter (about 0.8 MB over the
 * network) is fetched only when the browser cannot open such a photo itself.
 */
async function readablePhoto(file: File): Promise<File> {
  // A photo kept only in the cloud, or moved after it was chosen, cannot be read at all.
  const heic = await isHeic(file).catch(() => {
    throw new Error(say(
      `Urządzenie nie udostępniło zdjęcia „${file.name}”. Jeśli jest tylko w chmurze, pobierz je na urządzenie i wybierz ponownie.`,
      `The device did not hand over the photo “${file.name}”. If it is only in the cloud, download it to the device and choose it again.`,
      `Пристрій не надав фото «${file.name}». Якщо воно лише в хмарі, завантажте його на пристрій і виберіть ще раз.`,
    ));
  });
  if (!heic) return file;
  if (!await isWholeHeic(file)) {
    throw new Error(say(
      `Plik „${file.name}” jest niekompletny. Pobierz go jeszcze raz i wybierz ponownie.`,
      `The file “${file.name}” is incomplete. Download it again and choose it once more.`,
      `Файл «${file.name}» неповний. Завантажте його ще раз і виберіть знову.`,
    ));
  }
  let bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    const converter = await import('heic-to/csp').catch(() => null);
    if (!converter) {
      throw new Error(say(
        `Nie udało się przygotować zdjęcia „${file.name}”. Sprawdź połączenie, odśwież stronę i spróbuj ponownie.`,
        `The photo “${file.name}” could not be prepared. Check the connection, reload the page and try again.`,
        `Не вдалося підготувати фото «${file.name}». Перевірте з’єднання, оновіть сторінку й спробуйте ще раз.`,
      ));
    }
    bitmap = await converter.heicTo({ blob: file, type: 'bitmap' }).catch(() => null);
  }
  if (!bitmap) throw await unreadable(file.name, file);
  const jpeg = await new Promise<Blob | null>(resolve => drawn(bitmap).toBlob(resolve, 'image/jpeg', 0.92));
  if (!jpeg) throw await unreadable(file.name, file);
  return new File([jpeg], `${file.name.replace(/\.(heic|heif|hif|jpe?g)$/i, '')}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified });
}

/**
 * A chosen photo ready to be sent, with a small picture of it to show in the form: ten full-size
 * phone photos on a page would take hundreds of megabytes. Refuses a file that does not open.
 */
export async function choosePhoto(chosen: File, previewSide: number): Promise<{ file: File; preview: string }> {
  const readable = await readablePhoto(chosen);
  const photo = await opened(readable);
  if (!photo) throw await unreadable(chosen.name, readable);
  return { file: photo.file, preview: drawn(photo.bitmap, previewSide).toDataURL('image/jpeg', 0.8) };
}

/** A photo as a JPEG data URL at most LONGEST_SIDE px long. */
export async function photoDataUrl(file: File): Promise<string> {
  const photo = await opened(file);
  if (!photo) throw await unreadable(file.name, file);
  return drawn(photo.bitmap).toDataURL('image/jpeg', 0.86);
}
