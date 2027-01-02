import { say } from './i18n.ts';
import { slavic } from './formI18n.ts';

/** How many photos can be chosen and sent to a station in one go. */
export const MAX_PHOTOS_AT_ONCE = 10;

/** "1 zdjęcie", "3 zdjęcia", "7 zdjęć" in the language of the page. */
export const photoCount = (n: number) => say(
  `${n} ${slavic(n, ['zdjęcie', 'zdjęcia', 'zdjęć'], false)}`,
  `${n} ${n === 1 ? 'photo' : 'photos'}`,
  `${n} фото`,
);

/** What the author reads after sending: the photos wait for approval, or are on the station already. */
export const sentNote = (n: number, pending: boolean) => pending
  ? say(
    `Wysłano ${photoCount(n)}. Inni zobaczą je po akceptacji administratora.`,
    `${photoCount(n)} sent. Others will see ${n === 1 ? 'it' : 'them'} once an administrator approves ${n === 1 ? 'it' : 'them'}.`,
    `Надіслано ${photoCount(n)}. Інші побачать ${n === 1 ? 'його' : 'їх'} після схвалення адміністратором.`,
  )
  : say(`Dodano ${photoCount(n)} (+${15 * n} pkt).`, `${photoCount(n)} added (+${15 * n} pts).`, `Додано ${photoCount(n)} (+${15 * n} балів).`);
