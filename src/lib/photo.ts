import { say } from './i18n';
import { isHeic, isWholeHeic } from './heic';

export { looksLikePhoto, PHOTO_ACCEPT } from './heic';

/** The server keeps photos at most this long on the longer side, so nothing bigger is sent. */
const LONGEST_SIDE = 1920;

/** The photo drawn on a canvas, at most `longest` px on its longer side. */
function drawn(bitmap: ImageBitmap, longest = LONGEST_SIDE): HTMLCanvasElement {
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

const unreadable = (name: string) => new Error(say(
  `Nie udało się otworzyć zdjęcia „${name}”. Zapisz je jako JPG i wybierz ponownie.`,
  `The photo “${name}” could not be opened. Save it as JPG and choose it again.`,
  `Не вдалося відкрити фото «${name}». Збережіть його як JPG і виберіть ще раз.`,
));

/**
 * A photo every browser and the server can read. HEIC from an iPhone opens only in Safari, so it
 * becomes a JPEG here; any other photo is returned as it is. The converter (about 0.8 MB over the
 * network) is fetched only when the browser cannot open such a photo itself.
 */
async function readablePhoto(file: File): Promise<File> {
  if (!await isHeic(file)) return file;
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
  if (!bitmap) throw unreadable(file.name);
  const jpeg = await new Promise<Blob | null>(resolve => drawn(bitmap).toBlob(resolve, 'image/jpeg', 0.92));
  if (!jpeg) throw unreadable(file.name);
  return new File([jpeg], `${file.name.replace(/\.(heic|heif|hif|jpe?g)$/i, '')}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified });
}

/**
 * A chosen photo ready to be sent, with a small picture of it to show in the form: ten full-size
 * phone photos on a page would take hundreds of megabytes. Refuses a file that does not open.
 */
export async function choosePhoto(chosen: File, previewSide: number): Promise<{ file: File; preview: string }> {
  const file = await readablePhoto(chosen);
  const bitmap = await createImageBitmap(file).catch(() => { throw unreadable(chosen.name); });
  return { file, preview: drawn(bitmap, previewSide).toDataURL('image/jpeg', 0.8) };
}

/** A photo as a JPEG data URL at most LONGEST_SIDE px long. */
export async function photoDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => { throw unreadable(file.name); });
  return drawn(bitmap).toDataURL('image/jpeg', 0.86);
}
