import { useCallback, useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, CircleMarker, Tooltip } from 'react-leaflet';
import { Check, ClipboardList, Forward, History, Lock, RefreshCw, RotateCcw, ScrollText, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import type { Band, Theme, Tower, User } from '../types';
import { MODERATOR_RULES as RULES, REASONS, type ModAction, type ModCheck, type ModDecision, type ModItem, type ModKind, type ReasonCode } from '../../shared/moderation';
import { api, formatNumber, post } from '../lib/api';
import { say, useI18n } from '../lib/i18n';
import { monthLabel } from '../lib/photoDate';
import { setFormLang, tmsg, tp } from '../lib/formI18n';
import { operatorColor } from '../lib/constants';
import { modError, reasonLabel, reasonOf } from '../lib/moderation';
import { dayAndTime } from '../lib/when';
import BaseLayer from './BaseLayer';
import { CellDetailsBlock } from './DetailsPanel';
import '../logs.css';
import '../moderation.css';

const KINDS: ModKind[] = ['station', 'cell', 'photo', 'comment'];
const kindName = (k: ModKind) => ({ station: say('Stacje', 'Stations', 'Станції'), cell: say('Komórki', 'Cells', 'Соти'), photo: say('Zdjęcia', 'Photos', 'Фото'), comment: say('Komentarze', 'Comments', 'Коментарі') })[k];
const newOf = (k: ModKind) => ({
  station: say('Nowa stacja', 'New station', 'Нова станція'), cell: say('Nowa komórka na znanej stacji', 'New cell on a known station', 'Нова сота на відомій станції'),
  photo: say('Nowe zdjęcie', 'New photo', 'Нове фото'), comment: say('Nowy komentarz', 'New comment', 'Новий коментар'),
})[k];
const RESULT = (d: ModDecision): [string, string] => d.takenBack ? [say('Cofnięte przez administratora', 'Taken back by the administrator', 'Скасовано адміністратором'), 'is-back']
  : d.action === 'APPROVE' ? [say('Zatwierdzone', 'Approved', 'Схвалено'), 'is-ok'] : d.action === 'REJECT' ? [say('Odrzucone', 'Rejected', 'Відхилено'), 'is-no'] : [say('Przekazane administratorowi', 'Passed to the administrator', 'Передано адміністратору'), ''];
const far = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', say(',', '.', ','))} km`).replace('km', say('km', 'km', 'км')).replace(/ m$/, say(' m', ' m', ' м'));

const checkText = (c: ModCheck): string => {
  switch (c.code) {
    case 'number': return c.ok ? say('Tego numeru nie ma jeszcze w bazie', 'This number is not in the database yet', 'Цього номера ще немає в базі') : say('Stacja o tym numerze już jest w bazie', 'A station with this number is in the database already', 'Станція з цим номером уже є в базі');
    case 'registry': return c.ok ? say('Stacja jest w rejestrze UKE, w tym samym miejscu', 'The station is in the UKE registry, at the same place', 'Станція є в реєстрі UKE, у тому самому місці') : say(`W rejestrze UKE ta stacja stoi ${far(c.meters)} dalej`, `In the UKE registry this station is ${far(c.meters)} away`, `У реєстрі UKE ця станція стоїть за ${far(c.meters)} звідси`);
    case 'nearest': return c.ok ? say(`Najbliższa stacja tej sieci stoi ${far(c.meters)} dalej`, `The nearest station of this network is ${far(c.meters)} away`, `Найближча станція цієї мережі стоїть за ${far(c.meters)}`)
      : say(`Inna stacja tej sieci stoi ${far(c.meters)} dalej. Sprawdź, czy to nie ta sama`, `Another station of this network is ${far(c.meters)} away. Check that it is not the same one`, `Інша станція цієї мережі стоїть за ${far(c.meters)}. Перевірте, чи це не та сама`);
    case 'nobodyNear': return say('W pobliżu nie ma innej stacji tej sieci', 'There is no other station of this network nearby', 'Поблизу немає іншої станції цієї мережі');
    case 'noCells': return say('Bez komórek: tylko miejsce i adres. Komórki można dodać później', 'No cells: only the place and address. Cells can be added later', 'Без сот: лише місце й адреса. Соти можна додати пізніше');
    case 'cells': return say('PCI i EARFCN pasują do pasm', 'PCI and EARFCN fit the bands', 'PCI та EARFCN відповідають діапазонам');
    case 'cell': return `${c.cell}: ${tmsg(c.error)}`;
    case 'node': return say('Numer stacji w tej komórce pasuje do tej stacji', 'The station number in this cell is this station’s', 'Номер станції в цій соті відповідає цій станції');
    case 'heard': {
      const times = `${formatNumber(c.times)} ${tp(c.times, ['raz', 'razy', 'razy'], ['time', 'times'], ['раз', 'рази', 'разів'])}`;
      return say(`Odebrana ${times} w jednym logu`, `Received ${times} in one log`, `Прийнята ${times} в одному лозі`);
    }
    case 'noPlace': return say('Plik nie zawiera danych o miejscu', 'The file holds no location data', 'Файл не містить даних про місце');
    case 'photoNew': return c.ok ? say('Takiego zdjęcia nie ma jeszcze na stronie', 'This photo is not on the site yet', 'Такого фото ще немає на сайті') : say('To samo zdjęcie jest już na stronie', 'The same photo is on the site already', 'Таке саме фото вже є на сайті');
  }
};

const PIN = L.divIcon({ className: 'md-pin', iconSize: [28, 34], iconAnchor: [14, 33], html: '<svg viewBox="0 0 28 34" width="28" height="34"><path d="M14 33S26 21.6 26 13A12 12 0 0 0 2 13c0 8.6 12 20 12 20Z"/><circle cx="14" cy="13" r="4.5"/></svg>' });
/** Where the station is to stand, with the stations of the same network around it. */
function Place({ item, theme }: { item: ModItem; theme: Theme }) {
  const [near, setNear] = useState<Tower[]>([]);
  const at: [number, number] = [item.lat!, item.lng!];
  useEffect(() => {
    const abort = new AbortController();
    api<{ items: Tower[] }>(`/towers/nearest?${new URLSearchParams({ lat: String(item.lat), lng: String(item.lng), operators: item.operator, limit: '8', radiusKm: '3' })}`, { signal: abort.signal }).then(r => setNear(r.items)).catch(() => { /* the map works without them */ });
    return () => abort.abort();
  }, [item.lat, item.lng, item.operator]);
  return <div className="md-map">
    <MapContainer center={at} zoom={15} zoomControl scrollWheelZoom={false} attributionControl={false}>
      <BaseLayer basemap="osm" theme={theme} onError={() => {}} />
      {near.map(t => <CircleMarker key={t.id} center={[t.lat, t.lng]} radius={6} pathOptions={{ color: '#fff', weight: 1.5, fillColor: operatorColor(item.operator), fillOpacity: 1 }}><Tooltip>{[t.stationId, t.address].filter(Boolean).join(' · ')}</Tooltip></CircleMarker>)}
      <Marker position={at} icon={PIN} interactive={false} />
    </MapContainer>
  </div>;
}

const Photo = ({ photo, title }: { photo: NonNullable<ModItem['photos']>[number]; title: string }) => <a className="md-photo" href={photo.url} target="_blank" rel="noreferrer" title={say('Otwórz w pełnym rozmiarze', 'Open in full size', 'Відкрити в повному розмірі')}><img src={photo.url} alt={photo.caption || say(`Zdjęcie: ${title}`, `Photo: ${title}`, `Фото: ${title}`)} /></a>;

function Item({ item, theme, full, busy, onDecide }: { item: ModItem; theme: Theme; /** Why nothing can be decided. */ full: string; busy: boolean; onDecide: (action: ModAction, more?: { reasonCode?: ReasonCode; text?: string }) => void }) {
  const [step, setStep] = useState<'' | 'REJECT' | 'FORWARD'>(''), [reason, setReason] = useState<ReasonCode | ''>(''), [text, setText] = useState('');
  const title = item.title || say('Stacja bez adresu', 'Station without an address', 'Станція без адреси'), photos = item.photos ?? [], big = item.kind !== 'station' && photos[0];
  const facts = [item.operator, item.mastType && item.mastType !== 'Nieznany' ? item.mastType : '', item.height ? `${item.height} m` : '', big && big.takenAt ? say(`Zrobione: ${monthLabel(big.takenAt)}`, `Taken: ${monthLabel(big.takenAt)}`, `Знято: ${monthLabel(big.takenAt)}`) : ''].filter(Boolean);
  const quote = item.kind === 'photo' ? photos[0]?.caption : item.kind === 'comment' ? item.text : item.notes;
  const close = () => { setStep(''); setReason(''); setText(''); };
  return <article className="moderation-item md-item" data-id={item.id}>
    <div className="section-label"><span>{newOf(item.kind)}</span><span>{dayAndTime(item.createdAt)}</span></div>
    <div className={item.kind === 'station' || big ? 'md-two' : ''}>
      <div>
        <h2>{title}</h2>
        <p className="md-by">{item.stationId && <b>{item.stationId}</b>}{facts.map(f => <span key={f}>{f}</span>)}</p>
        <p className="md-by">{say('Od', 'From', 'Від')}: <b>{item.author.nick}</b><span>{item.author.decided ? say(`${item.author.accepted} z ${item.author.decided} przyjętych`, `${item.author.accepted} of ${item.author.decided} accepted`, `${item.author.accepted} з ${item.author.decided} прийнято`) : say('Bez rozpatrzonych zgłoszeń', 'No decided submissions yet', 'Ще без розглянутих заявок')}</span></p>
        {quote && <p className="moderation-quote">{quote}</p>}
        {!!item.checks.length && <ul className="md-checks">{item.checks.map((c, i) => <li key={i} className={c.ok ? '' : 'is-warn'}>{c.ok ? <Check size={15} /> : <TriangleAlert size={15} />}{checkText(c)}</li>)}</ul>}
      </div>
      {item.kind === 'station' && <Place item={item} theme={theme} />}
      {big && <Photo photo={big} title={title} />}
    </div>
    {item.kind === 'station' && photos.length > 0 && <div className="moderation-photos">{photos.map(p => <a key={p.url} href={p.url} target="_blank" rel="noreferrer" title={p.caption ?? undefined}><img src={p.url} alt={p.caption || say('Zdjęcie ze zgłoszenia', 'Photo from the submission', 'Фото із заявки')} />{p.takenAt && <small>{monthLabel(p.takenAt)}</small>}</a>)}</div>}
    {!!item.cells?.length && <div className="details-panel station-sheet md-cells"><CellDetailsBlock op={{ name: item.operator, stationIds: [item.stationId], bands: item.cells.map(c => ({ ...c, band: String(c.band ?? '') })) as unknown as Band[] }} /></div>}
    {step ? <form className="md-form" onSubmit={e => { e.preventDefault(); onDecide(step, { ...(step === 'REJECT' ? { reasonCode: reason as ReasonCode } : {}), text: text.trim() }); }}>
      <h3>{step === 'REJECT' ? say('Dlaczego odrzucasz?', 'Why are you rejecting it?', 'Чому ви відхиляєте?') : say('Co ma sprawdzić administrator?', 'What should the administrator check?', 'Що має перевірити адміністратор?')}</h3>
      {step === 'REJECT' && <div className="lg-chips" role="radiogroup" aria-label={say('Powód', 'Reason', 'Причина')}>{REASONS[item.kind].map(r => <button key={r} type="button" role="radio" aria-checked={reason === r} className={reason === r ? 'is-active' : ''} onClick={() => setReason(r)}>{reasonLabel(r)}</button>)}</div>}
      <textarea rows={2} maxLength={RULES.textMax} value={text} onChange={e => setText(e.target.value)} aria-label={say('Opis', 'Description', 'Опис')}
        placeholder={step === 'REJECT' ? say('Dopisz szczegóły, jeśli trzeba', 'Add details if needed', 'Додайте подробиці, якщо потрібно') : say('Na przykład: dwa różne numery na jednym maszcie', 'For example: two different numbers on one mast', 'Наприклад: два різні номери на одній щоглі')} />
      <p className="muted">{step === 'REJECT' ? say(`Autor zobaczy powód w swoim profilu. Administrator może przywrócić zgłoszenie przez ${RULES.restoreDays} dni.`, `The author will see the reason in their profile. The administrator can bring the submission back for ${RULES.restoreDays} days.`, `Автор побачить причину у своєму профілі. Адміністратор може відновити заявку протягом ${RULES.restoreDays} днів.`)
        : say('Zgłoszenie zniknie z twojej listy i trafi do administratora.', 'The submission will leave your list and go to the administrator.', 'Заявка зникне з вашого списку й потрапить до адміністратора.')}</p>
      <div className="moderation-actions"><button type="button" className="secondary-button" disabled={busy} onClick={close}>{say('Anuluj', 'Cancel', 'Скасувати')}</button>
        <button className="primary-button" disabled={busy || (step === 'REJECT' ? !reason : text.trim().length < RULES.noteMin)}>{step === 'REJECT' ? <><X size={16} />{say('Odrzuć zgłoszenie', 'Reject submission', 'Відхилити заявку')}</> : <><Forward size={16} />{say('Przekaż', 'Pass on', 'Передати')}</>}</button></div>
    </form> : full ? <p className="md-full"><Lock size={15} />{full}</p> : <div className="moderation-actions">
      <button className="secondary-button" disabled={busy} onClick={() => setStep('FORWARD')}><Forward size={16} />{say('Przekaż administratorowi', 'Pass to the administrator', 'Передати адміністратору')}</button>
      <button className="secondary-button" disabled={busy} onClick={() => setStep('REJECT')}><X size={16} />{say('Odrzuć', 'Reject', 'Відхилити')}</button>
      <button className="primary-button" disabled={busy} onClick={() => onDecide('APPROVE')}><Check size={16} />{say('Zatwierdź', 'Approve', 'Схвалити')}</button>
    </div>}
  </article>;
}

function Rules() {
  const can = [
    say('Zatwierdzasz i odrzucasz nowe stacje, komórki, zdjęcia i komentarze innych osób', 'You approve and reject new stations, cells, photos and comments of other people', 'Ви схвалюєте й відхиляєте нові станції, соти, фото та коментарі інших людей'),
    say('Widzisz na mapie stacje z tras osób, które się na to zgodziły, bez ich nicku i tras', 'On the map you see the stations of the routes of people who agreed to it, without their nick or the routes', 'На карті ви бачите станції з маршрутів людей, які на це погодилися, без їхнього ніка та маршрутів'),
    say('Przekazujesz trudne sprawy administratorowi', 'You pass hard cases to the administrator', 'Ви передаєте складні випадки адміністратору'),
    say(`Cofasz własną decyzję przez ${RULES.undoMinutes} minut`, `You can undo your own decision for ${RULES.undoMinutes} minutes`, `Ви можете скасувати власне рішення протягом ${RULES.undoMinutes} хвилин`),
    say(`Podejmujesz do ${RULES.decisionsPerDay} decyzji dziennie, najwyżej ${RULES.perAuthorPerDay} dla jednej osoby`, `You make up to ${RULES.decisionsPerDay} decisions a day, at most ${RULES.perAuthorPerDay} about one person`, `Ви приймаєте до ${RULES.decisionsPerDay} рішень на день, не більше ${RULES.perAuthorPerDay} щодо однієї особи`),
  ], cannot = [
    say('Twoje zgłoszenia i zgłoszenia innych moderatorów', 'Your own submissions and those of other moderators', 'Ваші заявки та заявки інших модераторів'),
    say('Zmiany stacji, które już są w bazie', 'Changes of stations that are in the database already', 'Зміни станцій, які вже є в базі'),
    say('Usuwanie zdjęć, komentarzy i komórek', 'Deleting photos, comments and cells', 'Видалення фото, коментарів і сот'),
    say(`Zgłoszenia z kont młodszych niż ${RULES.authorDays} dni`, `Submissions from accounts younger than ${RULES.authorDays} days`, `Заявки з облікових записів, молодших за ${RULES.authorDays} днів`),
    say('Konta, e-maile, role, punkty i blokady', 'Accounts, e-mails, roles, points and blocks', 'Облікові записи, e-mail, ролі, бали та блокування'),
    say('Trasy, zasięg, dziennik i serwer', 'Routes, coverage, the log and the server', 'Маршрути, покриття, журнал і сервер'),
  ];
  return <div className="md-rules">
    <section><h2><ShieldCheck size={18} />{say('Co robisz', 'What you do', 'Що ви робите')}</h2><ul>{can.map(t => <li key={t}><Check size={16} />{t}</li>)}</ul></section>
    <section><h2><Lock size={18} />{say('Tylko administrator', 'Only the administrator', 'Лише адміністратор')}</h2><ul className="is-locked">{cannot.map(t => <li key={t}><X size={16} />{t}</li>)}</ul></section>
    <p className="muted">{say(`Za decyzje nie ma punktów. Trzy decyzje cofnięte w ciągu ${RULES.takenBackDays} dni zawieszają rolę do czasu rozmowy z administratorem.`, `There are no points for decisions. Three decisions taken back within ${RULES.takenBackDays} days suspend the role until a talk with the administrator.`, `За рішення балів не дають. Три рішення, скасовані протягом ${RULES.takenBackDays} днів, призупиняють роль до розмови з адміністратором.`)}</p>
  </div>;
}

interface Queue { items: ModItem[]; total: number; others: number; used: number }
interface Mine { items: ModDecision[]; decisions: number; takenBack: number }

/** What a moderator gets: a queue of other people's new things, their own decisions and the rules. Nothing of the admin panel. */
export function ModeratorPanel({ user, theme, onCount, onUpdate }: { user: User; theme: Theme; onCount: (n: number) => void; /** Something on the map has changed. */ onUpdate: () => void }) {
  const { lang } = useI18n();
  setFormLang(lang);
  const [tab, setTab] = useState<'queue' | 'mine' | 'rules'>('queue'), [group, setGroup] = useState<ModKind | ''>(''), [limit, setLimit] = useState(20);
  const [queue, setQueue] = useState<Queue | null>(null), [mine, setMine] = useState<Mine | null>(null), [last, setLast] = useState<ModDecision | null>(null);
  const [error, setError] = useState(''), [stopped, setStopped] = useState(Boolean(user.modSuspended)), [busy, setBusy] = useState(''), [, tick] = useState(0);
  const load = useCallback(async () => {
    try {
      const [q, m] = await Promise.all([api<Queue>('/mod/queue'), api<Mine>('/mod/decisions')]);
      setQueue(q); setMine(m); setStopped(false); onCount(q.total);
    } catch (e) { if ((e as { code?: string }).code === 'suspended') { setStopped(true); onCount(0); } setError(modError(e)); }
  }, [onCount]);
  useEffect(() => { void load(); }, [load]);
  // "Undo" goes away when its time is over.
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 15_000); return () => clearInterval(t); }, []);
  const run = async (key: string, work: () => Promise<void>) => { setBusy(key); setError(''); try { await work(); onUpdate(); } catch (e) { setError(modError(e)); } finally { await load(); setBusy(''); } };
  const decide = (item: ModItem, action: ModAction, more = {}) => run(item.id, async () => { setLast((await post<{ decision: ModDecision }>('/mod/decide', { id: item.id, rev: item.rev, action, ...more })).decision); });
  const undo = (d: ModDecision) => run(d.id, async () => { await post('/mod/undo', { id: d.id }); setLast(null); });

  const items = queue?.items ?? [], shown = items.filter(i => !group || i.kind === group), list = shown.length || !group ? shown : items;
  const groups = useMemo(() => KINDS.map(k => [k, items.filter(i => i.kind === k).length] as const).filter(([, n]) => n), [items]);
  const canUndo = (d: ModDecision) => Boolean(d.undoUntil && Date.parse(d.undoUntil) > Date.now());
  const row = (d: ModDecision) => {
    const [label, tone] = RESULT(d), why = d.takenBack ? d.takenBack.why : reasonOf(d.reasonCode, d.reason);
    return <div key={d.id} className="admin-row md-row"><div className="admin-row-main"><strong>{d.title || d.stationId || newOf(d.kind)}</strong><small>{[newOf(d.kind), d.author, dayAndTime(d.createdAt)].join(', ')}</small>{why && <p>{why}</p>}</div>
      <span className={`md-result ${tone}`}>{label}</span>{canUndo(d) && <button className="secondary-button" disabled={!!busy} onClick={() => void undo(d)}><RotateCcw size={14} />{say('Cofnij', 'Undo', 'Скасувати')}</button>}</div>;
  };
  const full = (i: ModItem) => queue && queue.used >= RULES.decisionsPerDay ? modError({ code: 'dayLimit' }) : i.author.full ? modError({ code: 'authorLimit' }) : '';

  return <section className="content-view admin-panel md-panel">
    <div className="page-heading"><div><h1>{say('Panel moderatora', 'Moderator panel', 'Панель модератора')}</h1>
      <p>{user.nick}{queue && !stopped ? `, ${say(`dziś ${queue.used} z ${RULES.decisionsPerDay} decyzji`, `${queue.used} of ${RULES.decisionsPerDay} decisions today`, `сьогодні ${queue.used} з ${RULES.decisionsPerDay} рішень`)}` : ''}</p></div>
      <button className="secondary-button" disabled={!!busy} onClick={() => { setError(''); void load(); }}><RefreshCw size={15} />{say('Odśwież', 'Refresh', 'Оновити')}</button></div>
    {stopped ? <><div className="empty-state spacious"><Lock size={36} /><h2>{say('Rola jest zawieszona', 'The role is suspended', 'Роль призупинено')}</h2><p>{say('Porozmawiaj z administratorem, żeby ją przywrócić.', 'Talk to the administrator to get it back.', 'Поговоріть з адміністратором, щоб її відновити.')}</p></div><Rules /></> : <>
      <nav className="admin-tabs" aria-label={say('Sekcje panelu', 'Panel sections', 'Розділи панелі')}>
        {([['queue', say('Do sprawdzenia', 'To check', 'На перевірку'), <ClipboardList size={15} key="i" />, queue?.total ?? 0], ['mine', say('Moje decyzje', 'My decisions', 'Мої рішення'), <History size={15} key="i" />, 0], ['rules', say('Zasady', 'Rules', 'Правила'), <ScrollText size={15} key="i" />, 0]] as const)
          .map(([id, label, icon, n]) => <button key={id} className={tab === id ? 'selected' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => { setTab(id); setError(''); }}>{icon}<span>{label}</span>{n > 0 && <b>{n}</b>}</button>)}
      </nav>
      {error && <p className="form-error" role="alert">{error}</p>}
      {tab === 'queue' && (!queue ? !error && <p className="muted">{say('Wczytywanie…', 'Loading…', 'Завантаження…')}</p> : <div className="moderation-queue">
        {last && <div className="admin-list md-last" role="status">{row(last)}</div>}
        {items.length > 0 && <div className="lg-chips" role="group" aria-label={say('Rodzaj zgłoszeń', 'Kind of submissions', 'Вид заявок')}>{([['', items.length], ...groups] as Array<readonly [ModKind | '', number]>).map(([k, n]) => <button key={k} type="button" className={(list === shown ? group : '') === k ? 'is-active' : ''} aria-pressed={(list === shown ? group : '') === k} onClick={() => { setGroup(k); setLimit(20); }}>{k ? kindName(k) : say('Wszystkie', 'All', 'Усі')} <span>{formatNumber(n)}</span></button>)}</div>}
        {list.slice(0, limit).map(i => <Item key={`${i.id}:${i.rev}`} item={i} theme={theme} full={full(i)} busy={!!busy} onDecide={(action, more) => void decide(i, action, more)} />)}
        {list.length > limit && <button type="button" className="secondary-button" onClick={() => setLimit(n => n + 20)}>{say(`Pokaż kolejne (zostało ${formatNumber(list.length - limit)})`, `Show more (${formatNumber(list.length - limit)} left)`, `Показати ще (залишилося ${formatNumber(list.length - limit)})`)}</button>}
        {!items.length && <div className="empty-state spacious"><ShieldCheck size={36} /><h2>{say('Wszystko sprawdzone', 'Everything is checked', 'Усе перевірено')}</h2><p>{say('Nowe zgłoszenia pojawią się tutaj.', 'New submissions will appear here.', 'Нові заявки з’являться тут.')}</p></div>}
        {queue.others > 0 && <div className="md-else"><Lock size={18} /><div><strong>{formatNumber(queue.others)} {tp(queue.others, ['zgłoszenie czeka na administratora', 'zgłoszenia czekają na administratora', 'zgłoszeń czeka na administratora'], ['submission waits for the administrator', 'submissions wait for the administrator'], ['заявка очікує на адміністратора', 'заявки очікують на адміністратора', 'заявок очікують на адміністратора'])}</strong>
          <p>{say('To między innymi twoje zgłoszenia, zmiany istniejących stacji, usunięcia i zgłoszenia z nowych kont. Nie masz do nich dostępu.', 'Among them are your own submissions, changes of existing stations, deletions and submissions from new accounts. You have no access to them.', 'Серед них ваші власні заявки, зміни наявних станцій, видалення та заявки з нових облікових записів. Ви не маєте до них доступу.')}</p></div></div>}
      </div>)}
      {tab === 'mine' && mine && <><div className="admin-grid md-stats">
        <div className="admin-card"><span>{say('Decyzje w 30 dni', 'Decisions in 30 days', 'Рішення за 30 днів')}</span><strong>{formatNumber(mine.decisions)}</strong></div>
        <div className="admin-card"><span>{say('Cofnięte przez administratora', 'Taken back by the administrator', 'Скасовано адміністратором')}</span><strong>{say(`${mine.takenBack} z ${RULES.takenBackMax}`, `${mine.takenBack} of ${RULES.takenBackMax}`, `${mine.takenBack} з ${RULES.takenBackMax}`)}</strong><small>{say('Przy trzech rola jest zawieszana', 'At three the role is suspended', 'За трьох роль призупиняють')}</small></div></div>
        {mine.items.length ? <div className="admin-list">{mine.items.map(row)}</div> : <p className="muted">{say('Nie masz jeszcze żadnych decyzji.', 'You have no decisions yet.', 'У вас ще немає рішень.')}</p>}</>}
      {tab === 'rules' && <Rules />}
    </>}
  </section>;
}
