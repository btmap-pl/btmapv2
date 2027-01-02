import { useMemo, useState } from 'react';
import { Camera, Check, Loader2, Plus, Star, Trash2, X } from 'lucide-react';
import type { Photo } from '../types';
import { post } from '../lib/api';
import { say } from '../lib/i18n';
import { photoDataUrl } from '../lib/photo';
import { monthNames } from '../lib/photoDate';
import { MAX_PHOTOS_AT_ONCE, photoCount } from '../lib/photoBatch';
import { useEscape } from '../lib/useEscape';

/** A chosen photo with what its author says about it. */
export interface NewPhoto {
  id: number;
  file: File;
  preview: string;
  caption: string;
  /** "YYYY-MM" */
  month: string;
  /** The month was read from the file and nobody changed it. */
  fromFile: boolean;
  sent?: boolean;
}

export const thisMonth = (at = new Date()) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`;

/** The month and the year a photo was taken. */
export function MonthField({ month, fromFile = false, disabled = false, onChange, children }: {
  month: string; fromFile?: boolean; disabled?: boolean; onChange: (month: string) => void; children?: React.ReactNode;
}) {
  const thisYear = new Date().getFullYear(), year = month.slice(0, 4), part = month.slice(5, 7);
  const years = useMemo(() => Array.from({ length: thisYear - 1999 }, (_, i) => String(thisYear - i)), [thisYear]);
  return (
    <div className="sp-field">
      <span><Camera size={14} /> {say('Kiedy zrobione', 'When it was taken')} {fromFile && <em>{say('z pliku', 'from the file')}</em>}{children}</span>
      <div className="sp-date">
        <select value={part} disabled={disabled} aria-label={say('Miesiąc', 'Month', 'Місяць')} onChange={e => onChange(`${year}-${e.target.value}`)}>
          {monthNames().map((m, i) => <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>)}
        </select>
        <select value={year} disabled={disabled} aria-label={say('Rok', 'Year', 'Рік')} onChange={e => onChange(`${e.target.value}-${part}`)}>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      {month > thisMonth() && <small className="sp-error">{say('Ta data jest w przyszłości.', 'This date is in the future.')}</small>}
    </div>
  );
}

/**
 * The chosen photos before they are sent, up to ten at once: one large, all of them in a strip, each
 * with its own caption and month. They go to the server one after another; if one fails, the sent
 * ones are kept and the rest stay here to be tried again.
 */
export function PhotoUpload({ towerPath, photos, waiting, problems, onChange, onAddMore, onClose, onSent }: {
  towerPath: string;
  photos: NewPhoto[];
  /** Files still being read. */
  waiting: number;
  /** Files that were left out, and why. */
  problems: string[];
  onChange: (change: (photos: NewPhoto[]) => NewPhoto[]) => void;
  onAddMore: () => void;
  onClose: () => void;
  /** Called with the number of photos the server took and whether they wait for approval; `all` closes the form. */
  onSent: (count: number, pending: boolean, all: boolean) => void;
}) {
  const [shownId, setShownId] = useState(photos[0]?.id);
  const [mainId, setMainId] = useState<number | null>(null);
  /** The number of the photo on its way, counted from 1. */
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState('');
  const busy = sending !== null, several = photos.length > 1;
  const shown = photos.find(p => p.id === shownId) ?? photos[0];
  const inFuture = photos.find(p => p.month > thisMonth());

  useEscape(() => { if (!busy) onClose(); });

  const edit = (change: Partial<NewPhoto>) => onChange(all => all.map(p => p.id === shown.id ? { ...p, ...change } : p));
  const remove = () => {
    const i = photos.indexOf(shown), next = photos[i + 1] ?? photos[i - 1];
    if (!next) { onClose(); return; }
    setShownId(next.id);
    onChange(all => all.filter(p => p.id !== shown.id));
  };

  const send = async () => {
    setError('');
    let sent = 0, pending = false;
    for (const p of photos) {
      setSending(sent + 1); setShownId(p.id);
      try {
        // The main-photo wish travels with the photo and is applied when it is approved.
        const saved = await post<Photo>(towerPath, { imageBase64: await photoDataUrl(p.file), caption: p.caption.trim(), takenAt: p.month, makeMain: p.id === mainId });
        pending ||= saved.status === 'PENDING';
      } catch (e) {
        const why = (e as Error).message;
        setError(sent ? say(`Wysłano ${sent} z ${photos.length}, reszta czeka tutaj. ${why}`, `${sent} of ${photos.length} sent, the rest are still here. ${why}`, `Надіслано ${sent} з ${photos.length}, решта чекає тут. ${why}`) : why);
        setSending(null);
        if (sent) { onChange(all => all.filter(q => !q.sent)); onSent(sent, pending, false); }
        return;
      }
      sent++;
      onChange(all => all.map(q => q.id === p.id ? { ...q, sent: true } : q));
    }
    onSent(sent, pending, true);
  };

  if (!shown) return null;
  const sameForAll = (differs: boolean, change: Partial<NewPhoto>) => several && differs && !busy && (
    <button type="button" className="sp-same" onClick={() => onChange(all => all.map(p => ({ ...p, ...change })))}>{say('Tak samo dla wszystkich', 'Same for all', 'Так само для всіх')}</button>
  );

  return (
    <div className="sp-form-backdrop" role="dialog" aria-modal="true" aria-label={say('Nowe zdjęcia stacji', 'New station photos', 'Нові фото станції')}>
      <div className="sp-form sp-upload">
        <header>
          <h3>{several || waiting ? say('Nowe zdjęcia stacji', 'New station photos', 'Нові фото станції') : say('Nowe zdjęcie stacji', 'New station photo')}</h3>
          <span className="sp-upload-count">{photos.length + waiting}/{MAX_PHOTOS_AT_ONCE}</span>
          <button type="button" onClick={onClose} disabled={busy} aria-label={say('Zamknij', 'Close')}><X size={18} /></button>
        </header>
        <div className="sp-upload-shown">
          <img src={shown.preview} alt={shown.file.name} />
          {!busy && <button type="button" onClick={remove} aria-label={say('Usuń to zdjęcie', 'Remove this photo', 'Прибрати це фото')} title={say('Usuń to zdjęcie', 'Remove this photo', 'Прибрати це фото')}><Trash2 size={18} /></button>}
        </div>
        <div className="sp-upload-strip">
          {photos.map((p, i) => (
            <button
              type="button" key={p.id} className={p.id === shown.id ? 'is-shown' : ''} aria-pressed={p.id === shown.id} disabled={busy}
              onClick={() => setShownId(p.id)} aria-label={say(`Zdjęcie ${i + 1} z ${photos.length}`, `Photo ${i + 1} of ${photos.length}`, `Фото ${i + 1} з ${photos.length}`)}
            >
              <img src={p.preview} alt="" />
              {p.sent ? <span className="sp-upload-sent"><Check size={18} /></span> : p.id === mainId && <span className="sp-upload-main"><Star size={11} fill="currentColor" /></span>}
            </button>
          ))}
          {Array.from({ length: waiting }, (_, i) => <span key={`waiting-${i}`} className="sp-upload-waiting" role="status" aria-label={say('Przygotowuję zdjęcie…', 'Preparing the photo…', 'Готую фото…')}><Loader2 size={18} className="spin" /></span>)}
          {!busy && photos.length + waiting < MAX_PHOTOS_AT_ONCE && <button type="button" className="sp-upload-more" onClick={onAddMore} aria-label={say('Dodaj kolejne zdjęcia', 'Add more photos', 'Додати ще фото')} title={say('Dodaj kolejne zdjęcia', 'Add more photos', 'Додати ще фото')}><Plus size={20} /></button>}
        </div>
        {problems.map((text, i) => <p key={i} className="sp-error" role="alert">{text}</p>)}
        <label className="sp-field">
          <span>{say('Opis', 'Caption')}{sameForAll(Boolean(shown.caption.trim()) && photos.some(p => p.caption !== shown.caption), { caption: shown.caption })}</span>
          <textarea value={shown.caption} maxLength={500} rows={2} disabled={busy} onChange={e => edit({ caption: e.target.value })} placeholder={say('np. wieża przed dowieszeniem Plusa', 'e.g. the mast before Plus was added')} />
        </label>
        <MonthField month={shown.month} fromFile={shown.fromFile} disabled={busy} onChange={month => edit({ month, fromFile: false })}>
          {sameForAll(photos.some(p => p.month !== shown.month), { month: shown.month, fromFile: false })}
        </MonthField>
        <label className="sp-switch">
          <input type="checkbox" checked={mainId === shown.id} disabled={busy} onChange={e => setMainId(e.target.checked ? shown.id : null)} />
          <span><strong>{say('Zdjęcie główne', 'Main photo')}</strong><small>{say('Pokazywane jako pierwsze na karcie stacji', 'Shown first on the station card')}</small></span>
        </label>
        {error && <p className="sp-error" role="alert">{error}</p>}
        {inFuture && inFuture.id !== shown.id && <p className="sp-error">{say(`Zdjęcie ${photos.indexOf(inFuture) + 1} ma datę w przyszłości.`, `Photo ${photos.indexOf(inFuture) + 1} has a date in the future.`, `Фото ${photos.indexOf(inFuture) + 1} має дату в майбутньому.`)}</p>}
        <footer>
          <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>{say('Anuluj', 'Cancel')}</button>
          <button type="button" className="primary-button" onClick={() => void send()} disabled={busy || waiting > 0 || Boolean(inFuture)}>
            {busy && <Loader2 size={16} className="spin" />}
            {busy
              ? several ? say(`Wysyłam ${sending} z ${photos.length}…`, `Sending ${sending} of ${photos.length}…`, `Надсилаю ${sending} з ${photos.length}…`) : say('Wysyłam…', 'Sending…', 'Надсилаю…')
              : several ? say(`Dodaj ${photoCount(photos.length)}`, `Add ${photoCount(photos.length)}`, `Додати ${photoCount(photos.length)}`) : say('Dodaj zdjęcie', 'Add photo')}
          </button>
        </footer>
      </div>
    </div>
  );
}
