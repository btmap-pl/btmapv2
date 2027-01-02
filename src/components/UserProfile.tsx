import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeft, ArrowUpRight, Camera, Check, ChevronDown, Facebook, Github, Instagram, Send, Trash2, Youtube } from 'lucide-react';
import type { PublicProfile, User } from '../types';
import { api, del, formatNumber, post } from '../lib/api';
import { say, useI18n, type Lang } from '../lib/i18n';
import { choosePhoto, PHOTO_ACCEPT } from '../lib/photo';
import { cleanNick, COUNTRY_CODES, NICK_MAX, NICK_MIN, SOCIAL_NETWORKS, socialLink, socialName } from '../../shared/profile';
import { Avatar } from './Avatar';
import { CountryFlag } from './CountryFlag';
import Modal from './Modal';
import '../profile.css';

const LOCALE: Record<Lang, string> = { pl: 'pl', en: 'en', uk: 'uk' };
const countryName = (code: string, lang: Lang) => new Intl.DisplayNames([LOCALE[lang]], { type: 'region' }).of(code) ?? code;

function SocialIcon({ id }: { id: string }) {
  const line = { width: 17, height: 17, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
  switch (id) {
    case 'youtube': return <Youtube size={17} aria-hidden />;
    case 'instagram': return <Instagram size={17} aria-hidden />;
    case 'facebook': return <Facebook size={17} aria-hidden />;
    case 'telegram': return <Send size={17} aria-hidden />;
    case 'github': return <Github size={17} aria-hidden />;
    case 'tiktok': return <svg {...line}><path d="M14 3v12.5a4 4 0 1 1-4-4" /><path d="M14 3c.3 3 2.4 5 5.5 5.2" /></svg>;
    default: return <svg {...line}><path d="M4 4l16 16" /><path d="M20 4L4 20" /></svg>;
  }
}

function Country({ code }: { code: string }) {
  const { lang } = useI18n();
  return <span className="up-country">{(code === 'PL' || code === 'RO' || code === 'UA') && <CountryFlag code={code} size={18} />}{countryName(code, lang)}</span>;
}

/**
 * Links a user gave to their profiles elsewhere. They are ordinary web addresses on purpose: a phone
 * opens them in the network's own app, and t.me starts Telegram on a computer too.
 */
function SocialLinks({ links }: { links: Record<string, string> }) {
  // Built again from the stored value: whatever it is, it can only lead to the network it is listed under.
  const shown = SOCIAL_NETWORKS.map(n => ({ ...n, link: socialLink(n.id, links[n.id] ?? '') })).filter(n => n.link);
  if (!shown.length) return null;
  return <ul className="up-links">{shown.map(n => <li key={n.id}>
    <a href={n.link!} target="_blank" rel="noopener noreferrer nofollow ugc" title={say(`Otwórz w ${n.label}`, `Open in ${n.label}`, `Відкрити в ${n.label}`)}><SocialIcon id={n.id} /><span>{socialName(n.link!)}</span><small>{n.label}</small><ArrowUpRight size={15} aria-hidden /></a>
  </li>)}</ul>;
}

/** What anyone sees after clicking a nick. */
export function UserProfileDialog({ nick, onClose }: { nick: string; onClose: () => void }) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setProfile(null); setError('');
    api<PublicProfile>(`/users/${encodeURIComponent(nick)}`).then(p => { if (active) setProfile(p); }).catch(e => { if (active) setError((e as Error).message); });
    return () => { active = false; };
  }, [nick]);
  const counts: Array<[string, number]> = profile ? [
    [say('Stacje', 'Stations', 'Станції'), profile.stations], [say('Zdjęcia', 'Photos', 'Фото'), profile.photos], [say('Komentarze', 'Comments', 'Коментарі'), profile.comments],
  ] : [];
  return <Modal title={say('Profil', 'Profile', 'Профіль')} onClose={onClose}>
    {error ? <p className="muted">{say('Ten profil nie jest dostępny.', 'This profile is not available.', 'Цей профіль недоступний.')}</p>
      : !profile ? <p className="muted">{say('Wczytuję profil…', 'Loading the profile…', 'Завантажую профіль…')}</p>
      : <div className="up-public">
        <Avatar nick={profile.nick} src={profile.avatar} className="avatar up-avatar" />
        <h3>{profile.nick}</h3>
        {profile.country && <Country code={profile.country} />}
        <dl className="up-counts">{counts.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{formatNumber(n)}</dd></div>)}</dl>
        <SocialLinks links={profile.links} />
      </div>}
  </Modal>;
}

const BOX = 232, SENT_SIDE = 512, MAX_ZOOM = 4;

/** Places a chosen photo in the circle: drag it, zoom it, done. */
function AvatarCropper({ picture, busy, onCancel, onDone }: { picture: string; busy: boolean; onCancel: () => void; onDone: (jpeg: string) => void }) {
  const image = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  /** The point of the photo in the middle of the circle, as a part of its width and height. */
  const [middle, setMiddle] = useState({ x: 0.5, y: 0.5 });
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null);
  const scale = size ? (BOX / Math.min(size.w, size.h)) * zoom : 1;
  const w = size ? size.w * scale : BOX, h = size ? size.h * scale : BOX;
  // The photo always fills the whole circle.
  const within = (v: number, length: number) => Math.min(1 - BOX / 2 / length, Math.max(BOX / 2 / length, v));
  const at = { x: within(middle.x, w), y: within(middle.y, h) };
  const move = (e: ReactPointerEvent) => {
    if (!drag.current) return;
    setMiddle({ x: within(drag.current.from.x - (e.clientX - drag.current.x) / w, w), y: within(drag.current.from.y - (e.clientY - drag.current.y) / h, h) });
  };
  const nudge = (dx: number, dy: number) => setMiddle({ x: within(at.x + dx / w, w), y: within(at.y + dy / h, h) });
  const done = () => {
    if (!image.current || !size) return;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SENT_SIDE;
    const side = BOX / scale;
    canvas.getContext('2d')!.drawImage(image.current, at.x * size.w - side / 2, at.y * size.h - side / 2, side, side, 0, 0, SENT_SIDE, SENT_SIDE);
    onDone(canvas.toDataURL('image/jpeg', 0.92));
  };
  return <div className="up-crop">
    <div className="up-crop-box" style={{ width: BOX, height: BOX }} tabIndex={0} role="group" aria-label={say('Przesuń zdjęcie, aby ustawić kadr', 'Move the photo to frame it', 'Перемістіть фото, щоб вибрати кадр')}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, from: at }; }}
      onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
      onKeyDown={e => { const by = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key]; if (by) { e.preventDefault(); nudge(by[0], by[1]); } }}>
      <img ref={image} src={picture} alt="" draggable={false} onLoad={e => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        style={{ width: w, height: h, transform: `translate(${BOX / 2 - at.x * w}px, ${BOX / 2 - at.y * h}px)` }} />
    </div>
    <label className="up-zoom"><span>{say('Powiększenie', 'Zoom', 'Масштаб')}</span><input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label>
    <div className="up-actions">
      <button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>{say('Anuluj', 'Cancel', 'Скасувати')}</button>
      <button type="button" className="primary-button" disabled={busy || !size} onClick={done}><Check size={16} />{busy ? say('Zapisuję…', 'Saving…', 'Зберігаю…') : say('Ustaw zdjęcie', 'Set photo', 'Установити фото')}</button>
    </div>
  </div>;
}

/** The form a user edits their own profile in. */
export function ProfileEditor({ user, onUserChange, onBack }: { user: User; onUserChange: (user: User) => void; onBack: () => void }) {
  const { lang } = useI18n();
  const file = useRef<HTMLInputElement>(null);
  const [picture, setPicture] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [nick, setNick] = useState(user.nick);
  const [country, setCountry] = useState(user.country ?? '');
  const [links, setLinks] = useState<Record<string, string>>(() => Object.fromEntries(SOCIAL_NETWORKS.map(n => [n.id, user.links?.[n.id] ? socialName(user.links[n.id]) : ''])));
  const [showHelp, setShowHelp] = useState(Boolean(user.showHelp)), [shareFound, setShareFound] = useState(Boolean(user.shareFound));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState(false);
  const countries = (() => {
    const named = COUNTRY_CODES.map(code => ({ code, name: countryName(code, lang) })).sort((a, b) => a.name.localeCompare(b.name, LOCALE[lang]));
    const first = ['PL', 'RO', 'UA'];
    return { first: named.filter(c => first.includes(c.code)), rest: named.filter(c => !first.includes(c.code)) };
  })();
  /** A field left as it was keeps the stored link, whose short form may not be a nick ("channel/UC…"). */
  const typedLink = (id: string) => (user.links?.[id] && links[id].trim() === socialName(user.links[id]) ? user.links[id] : links[id]);
  const wrongLink = (id: string) => socialLink(id, typedLink(id)) === null;

  const photo = async (work: () => Promise<User>) => {
    setPhotoBusy(true); setPhotoError('');
    try { onUserChange(await work()); setPicture(''); } catch (e) { setPhotoError((e as Error).message); } finally { setPhotoBusy(false); }
  };
  const choose = async (chosen?: File) => {
    if (!chosen) return;
    setPhotoBusy(true); setPhotoError('');
    try { setPicture((await choosePhoto(chosen, 1280)).preview); } catch (e) { setPhotoError((e as Error).message); } finally { setPhotoBusy(false); }
  };
  const save = async () => {
    setChecked(true);
    setError('');
    if (nick !== user.nick && !cleanNick(nick)) {
      setError(say('Nick może mieć od 2 do 40 znaków: litery, cyfry, spacje, kropki, myślniki i podkreślenia.', 'A nick has 2 to 40 characters: letters, digits, spaces, dots, hyphens and underscores.', 'Нік має від 2 до 40 знаків: літери, цифри, пробіли, крапки, дефіси й підкреслення.'));
      return;
    }
    if (SOCIAL_NETWORKS.some(n => wrongLink(n.id))) return;
    setBusy(true);
    try {
      onUserChange(await post<User>('/my/profile', { nick, country, showHelp, shareFound, links: Object.fromEntries(SOCIAL_NETWORKS.map(n => [n.id, typedLink(n.id)])) }));
      onBack();
    } catch (e) {
      const message = (e as Error).message;
      setError(message.includes('zajęta') ? say('Ten nick jest już zajęty.', 'This nick is already taken.', 'Цей нік уже зайнятий.') : message);
    } finally { setBusy(false); }
  };

  const shownPhoto = user.avatarPending ?? user.avatar;
  return <div className="up-editor">
    <section className="up-photo">
      {picture ? <AvatarCropper picture={picture} busy={photoBusy} onCancel={() => setPicture('')} onDone={jpeg => void photo(() => post<User>('/my/avatar', { imageBase64: jpeg }))} /> : <>
        <Avatar nick={user.nick} src={shownPhoto} className="avatar up-avatar" />
        <div>
          <div className="up-actions">
            <button type="button" className="secondary-button" disabled={photoBusy} onClick={() => file.current?.click()}><Camera size={16} />{photoBusy ? say('Przygotowuję…', 'Preparing…', 'Готую…') : shownPhoto ? say('Zmień zdjęcie', 'Change photo', 'Змінити фото') : say('Dodaj zdjęcie', 'Add a photo', 'Додати фото')}</button>
            {shownPhoto && <button type="button" className="icon-button" disabled={photoBusy} aria-label={say('Usuń zdjęcie', 'Remove photo', 'Видалити фото')} title={say('Usuń zdjęcie', 'Remove photo', 'Видалити фото')} onClick={() => void photo(() => del<User>('/my/avatar'))}><Trash2 size={17} /></button>}
          </div>
          {user.avatarPending && <p className="muted">{say('Zdjęcie czeka na akceptację. Na razie widzisz je tylko Ty.', 'The photo is waiting for approval. For now only you can see it.', 'Фото очікує на схвалення. Поки що його бачите лише ви.')}</p>}
        </div>
      </>}
      <input ref={file} type="file" accept={PHOTO_ACCEPT} hidden onChange={e => { const chosen = e.target.files?.[0]; e.target.value = ''; void choose(chosen); }} />
    </section>
    {photoError && <p className="form-error" role="alert">{photoError}</p>}
    <form className="form-stack" noValidate onSubmit={e => { e.preventDefault(); void save(); }}>
      <label className="field">{say('Nick', 'Nick', 'Нік')}
        <input value={nick} minLength={NICK_MIN} maxLength={NICK_MAX} autoComplete="nickname" onChange={e => setNick(e.target.value)} />
        <small>{say('Pod nowym nickiem pokażą się też Twoje wcześniejsze stacje, zdjęcia i komentarze. Nim też się logujesz.', 'Your earlier stations, photos and comments will show the new nick too. You also sign in with it.', 'Під новим ніком показуватимуться й ваші попередні станції, фото та коментарі. З ним ви також входите.')}</small>
      </label>
      <label className="field">{say('Kraj', 'Country', 'Країна')}
        <span className="up-select"><select value={country} onChange={e => setCountry(e.target.value)}>
          <option value="">{say('Nie podaję', 'Not given', 'Не вказую')}</option>
          <optgroup label="BTMap">{countries.first.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</optgroup>
          <optgroup label={say('Pozostałe', 'Others', 'Інші')}>{countries.rest.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</optgroup>
        </select><ChevronDown size={16} aria-hidden /></span>
      </label>
      <fieldset className="up-socials">
        <legend>{say('Media społecznościowe', 'Social media', 'Соціальні мережі')}</legend>
        {SOCIAL_NETWORKS.map(n => {
          const wrong = checked && wrongLink(n.id);
          return <div key={n.id}>
            <label className={wrong ? 'is-wrong' : ''}>
              <SocialIcon id={n.id} /><span>{n.label}</span>
              <input value={links[n.id]} maxLength={200} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={wrong} placeholder={say('nick albo link', 'nick or link', 'нік або посилання')} onChange={e => setLinks(prev => ({ ...prev, [n.id]: e.target.value }))} />
            </label>
            {wrong && <small role="alert">{say(`Wpisz nick albo link do profilu w ${n.label}.`, `Enter a nick or a link to a ${n.label} profile.`, `Введіть нік або посилання на профіль ${n.label}.`)}</small>}
          </div>;
        })}
      </fieldset>
      <label className="up-check">
        <input type="checkbox" checked={showHelp} onChange={e => setShowHelp(e.target.checked)} />
        <span>{say('Pokazuj mój nick przy stacjach, które zmierzył mój telefon', 'Show my nick at the stations my phone measured', 'Показувати мій нік біля станцій, які виміряв мій телефон')}
          <small>{say('Każdy zobaczy wtedy, że Twoja trasa prowadziła w pobliżu tej stacji.', 'Everyone will then see that your route led near that station.', 'Тоді кожен побачить, що ваш маршрут проходив поблизу цієї станції.')}</small></span>
      </label>
      <label className="up-check">
        <input type="checkbox" checked={shareFound} onChange={e => setShareFound(e.target.checked)} />
        <span>{say('Pokazuj moderatorom stacje z moich tras, których nie ma jeszcze w bazie', 'Show moderators the stations of my routes that are not in the database yet', 'Показувати модераторам станції з моїх маршрутів, яких ще немає в базі')}
          <small>{say('Zobaczą oszacowane miejsce i komórki stacji. Nie zobaczą Twojego nicku ani tras.', 'They will see the estimated place and cells of a station. They will not see your nick or the routes.', 'Вони побачать приблизне місце та соти станції. Вашого ніка та маршрутів вони не побачать.')}</small></span>
      </label>
      <p className="muted up-hint">{say('Nick, zdjęcie, kraj i linki widzi każdy. Adresu e-mail nie pokazujemy.', 'Your nick, photo, country and links are visible to everyone. Your e-mail address is not shown.', 'Нік, фото, країну й посилання бачать усі. Адресу e-mail ми не показуємо.')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="up-actions up-save">
        <button type="button" className="secondary-button" disabled={busy} onClick={onBack}><ArrowLeft size={16} />{say('Wróć', 'Back', 'Назад')}</button>
        <button className="primary-button" disabled={busy}><Check size={16} />{busy ? say('Zapisuję…', 'Saving…', 'Зберігаю…') : say('Zapisz', 'Save', 'Зберегти')}</button>
      </div>
    </form>
  </div>;
}
