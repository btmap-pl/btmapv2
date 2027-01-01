import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, UserPlus } from 'lucide-react';
import type { Tower } from '../types';
import { api } from '../lib/api';
import { say, useI18n } from '../lib/i18n';
import { Avatar, ProfileContext } from './Avatar';

/** As the server sends it (server/people.ts). */
interface Helper { nick: string; avatar: string | null; did: Array<'added' | 'cells' | 'photos' | 'links' | 'edited' | 'routes'>; routes?: number; date: string }

const LOCALE = { pl: 'pl-PL', en: 'en-GB', uk: 'uk-UA' } as const;
/** Slavic forms for 1, 2-4 and more. */
const many = (n: number, one: string, few: string, rest: string) => (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : rest);
const what = (p: Helper) => p.did.map(d => ({
  added: say('Dodana stacja', 'Added the station', 'Додано станцію'), cells: say('Dodane komórki', 'Added cells', 'Додано соти'), photos: say('Zdjęcia', 'Photos', 'Фото'),
  links: say('Numer eNB/gNB', 'eNB/gNB number', 'Номер eNB/gNB'), edited: say('Poprawione dane', 'Corrected data', 'Виправлено дані'),
  routes: say(`Pomiary z ${p.routes} ${p.routes === 1 ? 'trasy' : 'tras'}`, `Measurements from ${p.routes} ${p.routes === 1 ? 'route' : 'routes'}`, `Вимірювання з ${p.routes} ${p.routes === 1 ? 'маршруту' : 'маршрутів'}`),
})[d]).map((text, i) => (i ? text.charAt(0).toLowerCase() + text.slice(1) : text)).join(', ');

/** Who added the station and who helped with it, in the place of the plain "added" date. */
/** [fallback] stands there until the list comes, and for a registry entry nobody has worked on. */
export default function StationPeople({ tower, fallback }: { tower: Tower; fallback: ReactNode }) {
  const towerId = tower.id, added = tower.source === 'BTMAP' ? tower.createdAt : null;
  const { lang } = useI18n();
  const [people, setPeople] = useState<Helper[] | null>(null), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  const openProfile = useContext(ProfileContext);
  useEffect(() => {
    const abort = new AbortController();
    api<{ items: Helper[] }>(`/towers/${encodeURIComponent(towerId)}/people`, { signal: abort.signal }).then(r => setPeople(r.items)).catch(() => { /* the plain date stays */ });
    return () => abort.abort();
  }, [towerId]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    // Escape closes the list first, and the station only when pressed again.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true); };
  }, [open]);
  // On a small screen the list ends with the panel and scrolls inside.
  useLayoutEffect(() => {
    const list = box.current?.querySelector<HTMLElement>('.ppl-pop'), sheet = list?.closest('.station-sheet');
    if (list && sheet) list.style.maxHeight = `${Math.max(150, sheet.getBoundingClientRect().bottom - list.getBoundingClientRect().top - 10)}px`;
  }, [open]);
  if (!people || (!people.length && tower.source !== 'BTMAP')) return <>{fallback}</>;

  const day = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat(LOCALE[lang], { day: 'numeric', month: 'short', ...(Date.now() - d.getTime() < 300 * 86_400_000 ? {} : { year: 'numeric' }) }).format(d);
  };
  const more = people.length - 1, title = say('Kto pomógł przy tej stacji', 'Who helped with this station', 'Хто допоміг із цією станцією');
  return (
    <div className="ppl" ref={box}>
      <button type="button" aria-expanded={open} aria-label={title} onClick={() => setOpen(v => !v)}>
        <span className="ppl-faces">{people.length ? people.slice(0, 3).map(p => <Avatar key={p.nick} nick={p.nick} src={p.avatar} className="ppl-face" />) : <span className="ppl-face is-nobody"><UserPlus size={15} /></span>}</span>
        {!people.length ? <span><b>{say('Jeszcze nikt', 'Nobody yet', 'Ще ніхто')}</b><small>{say('nie pomógł przy tej stacji', 'has helped with this station', 'не допоміг із цією станцією')}</small></span>
          : <span><b>{people[0].nick}</b>{more > 0 && say(` i ${more} ${many(more, 'osoba', 'osoby', 'osób')}`, ` and ${more} more`, ` і ще ${more}`)}
          <small>{added && day(added) ? say(`dodano ${day(added)}`, `added ${day(added)}`, `додано ${day(added)}`) : say(`ostatnio ${day(people[0].date)}`, `last ${day(people[0].date)}`, `востаннє ${day(people[0].date)}`)}</small></span>}
        <ChevronDown size={16} className="ppl-more" />
      </button>
      {open && (
        <div className="ppl-pop" role="dialog" aria-label={title}>
          <h3>{title}</h3>
          {people.length ? <><ul>{people.map(p => (
            <li key={p.nick}><button type="button" onClick={() => openProfile(p.nick)}>
              <Avatar nick={p.nick} src={p.avatar} className="ppl-face" /><span><b>{p.nick}</b><small>{what(p)}</small></span><time dateTime={p.date}>{day(p.date)}</time>
            </button></li>
          ))}</ul>
          <p>{say('Pomiary z tras widać tylko u osób, które się na to zgodziły w swoim profilu.', 'Measurements from routes are listed only for people who agreed to it in their profile.', 'Вимірювання з маршрутів видно лише в тих, хто погодився на це у своєму профілі.')}</p></>
            : <p>{say('Dodaj zdjęcie albo komórki, a Twój nick pojawi się tutaj.', 'Add a photo or cells and your nick will appear here.', 'Додайте фото або соти, і ваш нік зʼявиться тут.')}</p>}
        </div>
      )}
    </div>
  );
}
