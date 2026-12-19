import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ChevronLeft, ChevronRight, ImagePlus, Loader2, Pencil, Star, Trash2, X } from 'lucide-react';
import type { Photo, Tower, User } from '../types';
import { api, del, post } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { MAX_PHOTO_BYTES } from '../../shared/uploadLimits';

interface Props {
  tower: Tower;
  user: User | null;
  onRequireAuth: () => void;
  onNotice: (msg: string) => void;
}

const MONTHS_PL = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL_PL = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
const MONTHS_FULL_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "sie 2026" from "2026-08"; the upload month when the author gave none. */
function photoMonth(p: Photo, isPl: boolean) {
  const ym = p.takenAt || p.createdAt.slice(0, 7);
  const m = Number(ym.slice(5, 7));
  return m >= 1 && m <= 12 ? `${(isPl ? MONTHS_PL : MONTHS_EN)[m - 1]} ${ym.slice(0, 4)}` : ym;
}

/** The month a photo was taken from its EXIF date ("YYYY:MM:DD hh:mm:ss" in the file's first bytes). */
async function exifMonth(file: File): Promise<string | null> {
  try {
    const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    const text = new TextDecoder('latin1').decode(head);
    const match = text.match(/((?:19|20)\d{2}):(0[1-9]|1[0-2]):([0-2]\d|3[01]) [0-2]\d:[0-5]\d:[0-5]\d/);
    return match ? `${match[1]}-${match[2]}` : null;
  } catch {
    return null;
  }
}

const readDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

/**
 * Photos of a BTMap station: the main one large, the others as thumbnails, a full-screen viewer
 * with the caption, author, month taken and the main-photo star, and adding with a caption and
 * the month taken. Authors and administrators edit, delete or promote photos.
 */
export default function StationPhotos({ tower, user, onRequireAuth, onNotice }: Props) {
  const { lang } = useI18n();
  const isPl = lang === 'pl';
  const L = (pl: string, en: string) => (isPl ? pl : en);
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);
  const [form, setForm] = useState<{ file?: File; preview?: string; photo?: Photo } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const towerPath = `/towers/${encodeURIComponent(tower.id)}/photos`;

  const load = useCallback(() => {
    api<Photo[]>(towerPath).then(setPhotos).catch(() => setPhotos([]));
  }, [towerPath]);
  useEffect(() => { setPhotos(null); load(); }, [load]);

  const canEdit = (p: Photo) => Boolean(user && (user.nick === p.userNick || user.role === 'ADMIN'));

  const pick = () => {
    if (!user) { onRequireAuth(); return; }
    fileInput.current?.click();
  };
  const onFile = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { onNotice(L('Wybierz plik ze zdjęciem.', 'Choose an image file.')); return; }
    if (file.size > MAX_PHOTO_BYTES) { onNotice(L('Zdjęcie przekracza 15 MB.', 'The photo is over 15 MB.')); return; }
    setForm({ file, preview: URL.createObjectURL(file) });
    if (fileInput.current) fileInput.current.value = '';
  };

  if (photos === null) return <section className="station-photos is-loading"><div className="sp-hero sp-skeleton" /></section>;
  const main = photos[0];

  return (
    <section className="station-photos" aria-label={L('Zdjęcia stacji', 'Station photos')}>
      <input ref={fileInput} type="file" accept="image/*" hidden onChange={e => onFile(e.target.files?.[0])} />
      {main ? (
        <button type="button" className="sp-hero" onClick={() => setViewer(0)} aria-label={L('Otwórz zdjęcia stacji', 'Open station photos')}>
          <img src={main.url} alt={main.caption || L('Zdjęcie stacji', 'Station photo')} loading="lazy" />
          <span className="sp-hero-shade" />
          <span className="sp-hero-info">
            {main.caption && <strong>{main.caption}</strong>}
            <small>@{main.userNick} · {photoMonth(main, isPl)}</small>
          </span>
          {photos.length > 1 && <span className="sp-hero-count">{L(`${photos.length} zdjęć`, `${photos.length} photos`)}</span>}
        </button>
      ) : (
        <button type="button" className="sp-empty" onClick={pick}>
          <ImagePlus size={22} />
          <span>
            <strong>{L('Dodaj pierwsze zdjęcie stacji', 'Add the first photo of the station')}</strong>
            <small>{L('Zostanie zdjęciem głównym · +15 pkt', 'It becomes the main photo · +15 pts')}</small>
          </span>
        </button>
      )}
      {main && (
        <div className="sp-strip">
          {photos.slice(1).map((p, i) => (
            <button type="button" key={p.id} className="sp-thumb" onClick={() => setViewer(i + 1)} title={p.caption || undefined}>
              <img src={p.url} alt={p.caption || L('Zdjęcie stacji', 'Station photo')} loading="lazy" />
              <span>{photoMonth(p, isPl)}</span>
            </button>
          ))}
          <button type="button" className="sp-thumb sp-add" onClick={pick}>
            <ImagePlus size={20} />
            <span>{L('Dodaj', 'Add')}</span>
          </button>
        </div>
      )}

      {viewer !== null && photos[viewer] && createPortal(
        <PhotoViewer
          photos={photos}
          index={viewer}
          isPl={isPl}
          canEdit={canEdit}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
          onEdit={p => setForm({ photo: p })}
          onMain={async p => {
            try { await post(`${towerPath}/${encodeURIComponent(p.id)}/main`, {}); onNotice(L('Ustawiono jako zdjęcie główne.', 'Set as the main photo.')); setViewer(0); load(); }
            catch (e) { onNotice((e as Error).message); }
          }}
          onDelete={async p => {
            if (!window.confirm(L('Usunąć to zdjęcie na stałe?', 'Delete this photo for good?'))) return;
            try { await del(`${towerPath}/${encodeURIComponent(p.id)}`); setViewer(null); load(); onNotice(L('Zdjęcie usunięte.', 'Photo deleted.')); }
            catch (e) { onNotice((e as Error).message); }
          }}
        />,
        document.body,
      )}

      {form && createPortal(
        <PhotoForm
          isPl={isPl}
          file={form.file}
          preview={form.preview}
          photo={form.photo}
          onClose={() => { if (form.preview) URL.revokeObjectURL(form.preview); setForm(null); }}
          onSave={async ({ caption, takenAt, main: makeMain }) => {
            if (form.photo) {
              await post(`${towerPath}/${encodeURIComponent(form.photo.id)}`, { caption, takenAt });
              onNotice(L('Zapisano opis zdjęcia.', 'Photo details saved.'));
            } else if (form.file) {
              const added = await post<Photo>(towerPath, { imageBase64: await readDataUrl(form.file), caption, takenAt });
              if (makeMain && !added.isMain) await post(`${towerPath}/${encodeURIComponent(added.id)}/main`, {});
              onNotice(L('Dodano zdjęcie! (+15 pkt)', 'Photo added! (+15 pts)'));
            }
            if (form.preview) URL.revokeObjectURL(form.preview);
            setForm(null);
            load();
          }}
        />,
        document.body,
      )}
    </section>
  );
}

function PhotoViewer({ photos, index, isPl, canEdit, onIndex, onClose, onEdit, onMain, onDelete }: {
  photos: Photo[]; index: number; isPl: boolean; canEdit: (p: Photo) => boolean;
  onIndex: (i: number) => void; onClose: () => void; onEdit: (p: Photo) => void; onMain: (p: Photo) => void; onDelete: (p: Photo) => void;
}) {
  const L = (pl: string, en: string) => (isPl ? pl : en);
  const p = photos[index];
  const prev = () => onIndex((index - 1 + photos.length) % photos.length);
  const next = () => onIndex((index + 1) % photos.length);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const editable = canEdit(p);
  return (
    <div className="sp-viewer" role="dialog" aria-modal="true" aria-label={L('Zdjęcia stacji', 'Station photos')} onClick={onClose}>
      <div className="sp-viewer-top" onClick={e => e.stopPropagation()}>
        <span>{index + 1} / {photos.length}</span>
        <div>
          {editable && <button type="button" onClick={() => onEdit(p)} aria-label={L('Edytuj opis', 'Edit details')}><Pencil size={18} /></button>}
          {editable && <button type="button" onClick={() => onDelete(p)} aria-label={L('Usuń zdjęcie', 'Delete photo')}><Trash2 size={18} /></button>}
          <button type="button" onClick={onClose} aria-label={L('Zamknij', 'Close')}><X size={20} /></button>
        </div>
      </div>
      {photos.length > 1 && <button type="button" className="sp-nav sp-prev" onClick={e => { e.stopPropagation(); prev(); }} aria-label={L('Poprzednie', 'Previous')}><ChevronLeft size={28} /></button>}
      <img className="sp-viewer-img" src={p.url} alt={p.caption || L('Zdjęcie stacji', 'Station photo')} onClick={e => e.stopPropagation()} />
      {photos.length > 1 && <button type="button" className="sp-nav sp-next" onClick={e => { e.stopPropagation(); next(); }} aria-label={L('Następne', 'Next')}><ChevronRight size={28} /></button>}
      <div className="sp-viewer-info" onClick={e => e.stopPropagation()}>
        {p.caption && <p>{p.caption}</p>}
        <div className="sp-viewer-meta">
          <span className="sp-avatar">{p.userNick.slice(0, 1).toUpperCase()}</span>
          <span>@{p.userNick}</span>
          <span className="sp-sep">·</span>
          <Camera size={15} />
          <span>{photoMonth(p, isPl)}</span>
          <span className="sp-sep">·</span>
          {p.isMain
            ? <span className="sp-main"><Star size={15} fill="currentColor" /> {L('Główne zdjęcie', 'Main photo')}</span>
            : editable
              ? <button type="button" className="sp-main" onClick={() => onMain(p)}><Star size={15} /> {L('Ustaw jako główne', 'Set as main')}</button>
              : <span className="sp-main is-muted"><Star size={15} /> {L('Zdjęcie', 'Photo')}</span>}
        </div>
      </div>
    </div>
  );
}

function PhotoForm({ isPl, file, preview, photo, onClose, onSave }: {
  isPl: boolean; file?: File; preview?: string; photo?: Photo; onClose: () => void;
  onSave: (v: { caption: string; takenAt: string; main: boolean }) => Promise<void>;
}) {
  const L = (pl: string, en: string) => (isPl ? pl : en);
  const now = new Date();
  const [caption, setCaption] = useState(photo?.caption || '');
  const [year, setYear] = useState(Number(photo?.takenAt?.slice(0, 4)) || now.getFullYear());
  const [month, setMonth] = useState(Number(photo?.takenAt?.slice(5, 7)) || now.getMonth() + 1);
  const [fromFile, setFromFile] = useState(false);
  const [main, setMain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!file) return;
    let active = true;
    exifMonth(file).then(ym => {
      if (!active) return;
      if (ym) { setYear(Number(ym.slice(0, 4))); setMonth(Number(ym.slice(5, 7))); setFromFile(true); }
      else if (file.lastModified) { const d = new Date(file.lastModified); setYear(d.getFullYear()); setMonth(d.getMonth() + 1); }
    });
    return () => { active = false; };
  }, [file]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  const years = useMemo(() => Array.from({ length: now.getFullYear() - 1999 }, (_, i) => now.getFullYear() - i), [now.getFullYear()]);
  const future = year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth() + 1);

  const save = async () => {
    setBusy(true); setError('');
    try { await onSave({ caption: caption.trim(), takenAt: `${year}-${String(month).padStart(2, '0')}`, main }); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="sp-form-backdrop" role="dialog" aria-modal="true" aria-label={L('Zdjęcie stacji', 'Station photo')} onClick={() => { if (!busy) onClose(); }}>
      <div className="sp-form" onClick={e => e.stopPropagation()}>
        <header>
          <h3>{photo ? L('Opis zdjęcia', 'Photo details') : L('Nowe zdjęcie stacji', 'New station photo')}</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label={L('Zamknij', 'Close')}><X size={18} /></button>
        </header>
        <img className="sp-form-preview" src={preview || photo?.url} alt="" />
        <label className="sp-field">
          <span>{L('Opis', 'Caption')}</span>
          <textarea value={caption} maxLength={500} rows={2} onChange={e => setCaption(e.target.value)} placeholder={L('np. wieża przed dowieszeniem Plusa', 'e.g. the mast before Plus was added')} />
        </label>
        <div className="sp-field">
          <span><Camera size={14} /> {L('Kiedy zrobione', 'When it was taken')} {fromFile && <em>{L('z pliku', 'from the file')}</em>}</span>
          <div className="sp-date">
            <select value={month} onChange={e => { setMonth(Number(e.target.value)); setFromFile(false); }}>
              {(isPl ? MONTHS_FULL_PL : MONTHS_FULL_EN).map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            <select value={year} onChange={e => { setYear(Number(e.target.value)); setFromFile(false); }}>
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          {future && <small className="sp-error">{L('Ta data jest w przyszłości.', 'This date is in the future.')}</small>}
        </div>
        {!photo && (
          <label className="sp-switch">
            <input type="checkbox" checked={main} onChange={e => setMain(e.target.checked)} />
            <span><strong>{L('Zdjęcie główne', 'Main photo')}</strong><small>{L('Pokazywane jako pierwsze na karcie stacji', 'Shown first on the station card')}</small></span>
          </label>
        )}
        {error && <p className="sp-error">{error}</p>}
        <footer>
          <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>{L('Anuluj', 'Cancel')}</button>
          <button type="button" className="primary-button" onClick={save} disabled={busy || future}>
            {busy ? <Loader2 size={16} className="spin" /> : null}
            {photo ? L('Zapisz', 'Save') : L('Dodaj zdjęcie', 'Add photo')}
          </button>
        </footer>
      </div>
    </div>
  );
}
