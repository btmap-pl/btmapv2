import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ChevronLeft, ChevronRight, ImagePlus, Loader2, Pencil, Star, Trash2, X } from 'lucide-react';
import type { Photo, Tower, User } from '../types';
import { api, del, post } from '../lib/api';
import { useI18n, say } from '../lib/i18n';
import { PHOTO_ACCEPT, choosePhoto, looksLikePhoto } from '../lib/photo';
import { MAX_PHOTOS_AT_ONCE, photoCount, sentNote } from '../lib/photoBatch';
import { monthLabel } from '../lib/photoDate';
import { useEscape } from '../lib/useEscape';
import { MAX_PHOTO_BYTES } from '../../shared/uploadLimits';
import { Avatar, UserLink } from './Avatar';
import { MonthField, PhotoUpload, thisMonth, type NewPhoto } from './PhotoUpload';

interface Props {
  tower: Tower;
  user: User | null;
  onRequireAuth: () => void;
  onNotice: (msg: string) => void;
  /** "hero": the main photo only, across the top of the card; "gallery": every photo, for the Photos tab. */
  variant?: 'hero' | 'gallery';
}

/** Tells every photo view of a station (the hero and the gallery tab) to reload. */
const PHOTOS_CHANGED = 'btmap:photos-changed';
const announce = (towerId: string) => window.dispatchEvent(new CustomEvent(PHOTOS_CHANGED, { detail: towerId }));

/** The month a photo was taken; the upload month when the author gave none. */
const photoMonth = (p: Photo) => monthLabel(p.takenAt || p.createdAt.slice(0, 7));

/**
 * Photos of a BTMap station: the main one large, the others as thumbnails, a full-screen viewer
 * with the caption, author, month taken and the main-photo star, and adding up to ten at once, each
 * with a caption and the month taken. Authors and administrators edit, delete or promote photos.
 */
export default function StationPhotos({ tower, user, onRequireAuth, onNotice, variant = 'gallery' }: Props) {
  const { lang } = useI18n();
  const isPl = lang === 'pl';
  const L = say;
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);
  /** The photo whose caption and month are being changed. */
  const [editing, setEditing] = useState<Photo | null>(null);
  const [chosen, setChosen] = useState<NewPhoto[]>([]);
  /** Chosen files still being read, and those left out. */
  const [waiting, setWaiting] = useState(0);
  const [problems, setProblems] = useState<string[]>([]);
  /** Goes up when the form is closed, so that files still being read are dropped. */
  const round = useRef(0), lastId = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const towerPath = `/towers/${encodeURIComponent(tower.id)}/photos`;

  const load = useCallback(() => {
    api<Photo[]>(towerPath).then(setPhotos).catch(() => setPhotos([]));
  }, [towerPath]);
  useEffect(() => { setPhotos(null); load(); }, [load, user?.nick]);
  useEffect(() => {
    const onChange = (e: Event) => { if ((e as CustomEvent).detail === tower.id) load(); };
    window.addEventListener(PHOTOS_CHANGED, onChange);
    return () => window.removeEventListener(PHOTOS_CHANGED, onChange);
  }, [load, tower.id]);
  /** After a change: what the server said (it may wait for an administrator) and a reload everywhere. */
  const done = (reply: { note?: string; pending?: boolean; message?: string } | null | undefined, ok: string) => {
    onNotice(reply?.note || reply?.message || ok);
    announce(tower.id);
  };

  const canEdit = (p: Photo) => Boolean(user && (user.nick === p.userNick || user.role === 'ADMIN'));
  const setMain = async (p: Photo) => {
    try { const r = await post<{ note?: string }>(`${towerPath}/${encodeURIComponent(p.id)}/main`, {}); done(r, L('Ustawiono jako zdjęcie główne.', 'Set as the main photo.')); }
    catch (e) { onNotice((e as Error).message); }
  };

  const pick = () => {
    if (!user) { onRequireAuth(); return; }
    fileInput.current?.click();
  };
  const closeUpload = useCallback(() => { round.current++; setChosen([]); setWaiting(0); setProblems([]); }, []);
  useEffect(() => closeUpload, [closeUpload, tower.id]);
  const onFiles = async (list: FileList | null) => {
    const all = Array.from(list ?? []), files = all.slice(0, MAX_PHOTOS_AT_ONCE - chosen.length - waiting), now = round.current;
    if (fileInput.current) fileInput.current.value = '';
    if (!files.length) return;
    const left = all.length - files.length, refused: string[] = [];
    const tooMany = left ? [L(`Naraz można dodać ${MAX_PHOTOS_AT_ONCE} zdjęć. Pominięto: ${left}.`, `Up to ${MAX_PHOTOS_AT_ONCE} photos can be added at once. Left out: ${left}.`, `За раз можна додати ${MAX_PHOTOS_AT_ONCE} фото. Пропущено: ${left}.`)] : [];
    setProblems(tooMany); setWaiting(n => n + files.length);
    let ready = chosen.length;
    // One at a time: a converted phone photo takes up to 200 MB of memory for a moment.
    for (const original of files) {
      try {
        if (!looksLikePhoto(original)) throw new Error(L(`„${original.name}” to nie jest zdjęcie.`, `“${original.name}” is not a photo.`, `«${original.name}» — це не фото.`));
        const { file, preview, takenAt } = await choosePhoto(original, 960);
        if (round.current !== now) return;
        if (file.size > MAX_PHOTO_BYTES) throw new Error(L(`Zdjęcie „${original.name}” przekracza 15 MB.`, `The photo “${original.name}” is over 15 MB.`, `Фото «${original.name}» більше за 15 МБ.`));
        ready++;
        // Without a month in the file, the day it was saved is a start; the author corrects it.
        const photo = { id: ++lastId.current, file, preview, caption: '', month: takenAt ?? thisMonth(new Date(file.lastModified || Date.now())), fromFile: Boolean(takenAt) };
        setChosen(before => [...before, photo]);
      } catch (e) {
        if (round.current !== now) return;
        refused.push((e as Error).message);
        setProblems([...tooMany, ...refused]);
      }
      setWaiting(n => n - 1);
    }
    // No photo opened, so there is no form to say it in.
    if (!ready) { onNotice(refused.join(' ')); setProblems([]); }
  };

  if (photos === null) return variant === 'hero' ? <section className="station-photos is-loading"><div className="sp-hero sp-skeleton" /></section> : <p className="sp-loading">{L('Wczytuję zdjęcia…', 'Loading photos…')}</p>;
  const published = photos.filter(p => p.status !== 'PENDING');
  const main = published[0];
  // The hero shows the published main photo; nothing when the station has none yet.
  if (variant === 'hero' && !main) return null;

  return (
    <section className={`station-photos ${variant === 'gallery' ? 'is-gallery' : ''}`} aria-label={L('Zdjęcia stacji', 'Station photos')}>
      <input ref={fileInput} type="file" accept={PHOTO_ACCEPT} multiple hidden onChange={e => void onFiles(e.target.files)} />
      {variant === 'hero' && main && (
        <button type="button" className="sp-hero" onClick={() => setViewer(photos.indexOf(main))} aria-label={L('Otwórz zdjęcia stacji', 'Open station photos')}>
          <img src={main.url} alt={main.caption || L('Zdjęcie stacji', 'Station photo')} loading="lazy" />
          <span className="sp-hero-shade" />
          <span className="sp-hero-info">
            {main.caption && <strong>{main.caption}</strong>}
            <small>@{main.userNick} · {photoMonth(main)}</small>
          </span>
          {published.length > 1 && <span className="sp-hero-count">{photoCount(published.length)}</span>}
        </button>
      )}
      {variant === 'gallery' && (
        <>
          <div className="sp-grid">
            <button type="button" className="sp-card sp-card-add" onClick={pick} disabled={waiting > 0}>
              {waiting ? <Loader2 size={24} className="spin" /> : <ImagePlus size={24} />}
              <strong>{waiting ? L('Przygotowuję zdjęcia…', 'Preparing the photos…', 'Готую фото…') : L('Dodaj zdjęcia', 'Add photos', 'Додати фото')}</strong>
              <small>{L(`Do ${MAX_PHOTOS_AT_ONCE} naraz`, `Up to ${MAX_PHOTOS_AT_ONCE} at once`, `До ${MAX_PHOTOS_AT_ONCE} за раз`)}</small>
              <small>{L('Po akceptacji +15 pkt za każde', '+15 pts each once approved', '+15 балів за кожне після схвалення')}</small>
            </button>
            {photos.map((p, i) => (
              <button type="button" key={p.id} className={`sp-card ${p.status === 'PENDING' ? 'is-pending' : ''}`} onClick={() => setViewer(i)} title={p.caption || undefined}>
                <img src={p.url} alt={p.caption || L('Zdjęcie stacji', 'Station photo')} loading="lazy" />
                <span className="sp-card-shade" />
                {p.isMain && p.status !== 'PENDING' && <span className="sp-badge sp-badge-main"><Star size={12} fill="currentColor" /> {L('Główne', 'Main')}</span>}
                {!p.isMain && p.status !== 'PENDING' && (
                  <span
                    role="button"
                    tabIndex={0}
                    className="sp-card-star"
                    title={L('Ustaw jako zdjęcie główne', 'Set as the main photo')}
                    onClick={e => { e.stopPropagation(); if (!user) { onRequireAuth(); return; } void setMain(p); }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); if (user) void setMain(p); else onRequireAuth(); } }}
                  ><Star size={15} /></span>
                )}
                {p.status === 'PENDING' && <span className="sp-badge sp-badge-pending">{L('Czeka na akceptację', 'Awaiting approval')}</span>}
                <span className="sp-card-info">
                  {p.caption && <strong>{p.caption}</strong>}
                  <small>@{p.userNick} · {photoMonth(p)}</small>
                </span>
              </button>
            ))}
          </div>
          {photos.length === 0 && <p className="sp-note">{L('Ta stacja nie ma jeszcze zdjęć. Dodaj pierwsze: po akceptacji administratora zostanie zdjęciem głównym.', 'This station has no photos yet. Add the first: once an administrator approves it, it becomes the main photo.')}</p>}
          {user && user.role !== 'ADMIN' && photos.length > 0 && <p className="sp-note">{L('Nowe zdjęcia, zmiany opisu i usunięcia sprawdza administrator, zanim zobaczą je inni.', 'New photos, caption changes and deletions are checked by an administrator before others see them.')}</p>}
        </>
      )}

      {viewer !== null && photos[viewer] && createPortal(
        <PhotoViewer
          photos={photos}
          index={viewer}
          isPl={isPl}
          canEdit={canEdit}
          signedIn={Boolean(user)}
          onSignIn={onRequireAuth}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
          onEdit={setEditing}
          onMain={async p => { setViewer(null); await setMain(p); }}
          onDelete={async p => {
            if (!window.confirm(L('Usunąć to zdjęcie na stałe?', 'Delete this photo for good?'))) return;
            try { const r = await del<{ message?: string }>(`${towerPath}/${encodeURIComponent(p.id)}`); setViewer(null); done(r, L('Zdjęcie usunięte.', 'Photo deleted.')); }
            catch (e) { onNotice((e as Error).message); }
          }}
        />,
        document.body,
      )}

      {chosen.length > 0 && createPortal(
        <PhotoUpload
          towerPath={towerPath}
          photos={chosen}
          waiting={waiting}
          problems={problems}
          onChange={setChosen}
          onAddMore={pick}
          onClose={closeUpload}
          onSent={(count, pending, all) => {
            if (all) { closeUpload(); onNotice(sentNote(count, pending)); }
            announce(tower.id);
          }}
        />,
        document.body,
      )}

      {editing && createPortal(
        <PhotoForm
          photo={editing}
          onClose={() => setEditing(null)}
          onSave={async changes => {
            const reply = await post<{ note?: string }>(`${towerPath}/${encodeURIComponent(editing.id)}`, changes);
            setEditing(null);
            done(reply, L('Zapisano opis zdjęcia.', 'Photo details saved.'));
          }}
        />,
        document.body,
      )}
    </section>
  );
}

function PhotoViewer({ photos, index, isPl, canEdit, signedIn, onSignIn, onIndex, onClose, onEdit, onMain, onDelete }: {
  photos: Photo[]; index: number; isPl: boolean; canEdit: (p: Photo) => boolean; signedIn: boolean; onSignIn: () => void;
  onIndex: (i: number) => void; onClose: () => void; onEdit: (p: Photo) => void; onMain: (p: Photo) => void; onDelete: (p: Photo) => void;
}) {
  const L = say;
  const p = photos[index];
  const prev = () => onIndex((index - 1 + photos.length) % photos.length);
  const next = () => onIndex((index + 1) % photos.length);
  useEscape(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The arrows belong to a caption being written over the photo.
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowLeft') prev();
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
          {p.status !== 'PENDING' && !p.isMain && (
            <button type="button" className="sp-viewer-main" onClick={() => (signedIn ? onMain(p) : onSignIn())}>
              <Star size={16} />{L('Ustaw jako główne', 'Set as main')}
            </button>
          )}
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
          <UserLink nick={p.userNick}>
            <Avatar nick={p.userNick} src={p.userAvatar} className="sp-avatar" />
            <span>@{p.userNick}</span>
          </UserLink>
          <span className="sp-sep">·</span>
          <Camera size={15} />
          <span>{photoMonth(p)}</span>
          <span className="sp-sep">·</span>
          {p.status === 'PENDING'
            ? <span className="sp-main is-muted">{L('Czeka na akceptację administratora', 'Awaiting approval')}</span>
            : p.isMain
            ? <span className="sp-main"><Star size={15} fill="currentColor" /> {L('Główne zdjęcie', 'Main photo')}</span>
            : <button type="button" className="sp-main" onClick={() => (signedIn ? onMain(p) : onSignIn())}><Star size={15} /> {L('Ustaw jako główne', 'Set as main')}</button>}
        </div>
      </div>
    </div>
  );
}

/** Changes the caption and the month of a photo that is on the station already. */
function PhotoForm({ photo, onClose, onSave }: {
  photo: Photo; onClose: () => void; onSave: (v: { caption: string; takenAt: string }) => Promise<void>;
}) {
  const L = say;
  const [caption, setCaption] = useState(photo.caption || '');
  const [month, setMonth] = useState(photo.takenAt || thisMonth());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEscape(() => { if (!busy) onClose(); });

  const save = async () => {
    setBusy(true); setError('');
    try { await onSave({ caption: caption.trim(), takenAt: month }); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <div className="sp-form-backdrop" role="dialog" aria-modal="true" aria-label={L('Opis zdjęcia', 'Photo details')} onClick={() => { if (!busy) onClose(); }}>
      <div className="sp-form" onClick={e => e.stopPropagation()}>
        <header>
          <h3>{L('Opis zdjęcia', 'Photo details')}</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label={L('Zamknij', 'Close')}><X size={18} /></button>
        </header>
        <img className="sp-form-preview" src={photo.url} alt="" />
        <label className="sp-field">
          <span>{L('Opis', 'Caption')}</span>
          <textarea value={caption} maxLength={500} rows={2} onChange={e => setCaption(e.target.value)} placeholder={L('np. wieża przed dowieszeniem Plusa', 'e.g. the mast before Plus was added')} />
        </label>
        <MonthField month={month} onChange={setMonth} />
        {error && <p className="sp-error">{error}</p>}
        <footer>
          <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>{L('Anuluj', 'Cancel')}</button>
          <button type="button" className="primary-button" onClick={save} disabled={busy || month > thisMonth()}>
            {busy ? <Loader2 size={16} className="spin" /> : null}
            {L('Zapisz', 'Save')}
          </button>
        </footer>
      </div>
    </div>
  );
}
