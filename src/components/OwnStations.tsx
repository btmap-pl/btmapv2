import { Fragment, useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { Circle, CircleMarker, Marker, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { MapPinPlus, Route, Users, X } from 'lucide-react';
import type { Theme, Tower } from '../types';
import type { FoundStation } from '../hooks/useOwnStations';
import { DEFAULT_SETTINGS, type AppSettings } from '../lib/settings';
import { formatNumber } from '../lib/api';
import { say, useI18n } from '../lib/i18n';
import { bandCode } from '../../shared/radioBands';
import { bySector, type RouteCell } from '../../shared/routeStations';
import { carriersOf, declutterSigns, getSignIcon, stateName, type Carrier } from './signIcon';
import { dotScale } from '../lib/dots';
import { OperatorTile } from './StationSheetParts';
import { away } from './RouteDetails';

/**
 * Stations not everybody sees: red ones their phone used on a route and BTMap does not have, with the
 * circle they should stand in (moderators also get those of users who agreed), and yellow ones waiting for approval.
 */
export interface OwnStationsProps {
  found: FoundStation[]; waiting: Tower[];
  /** The opened station of a route, and the sector picked on its card. */
  picked: FoundStation | null; sector: number | null; onPick: (s: FoundStation) => void;
  /** The opened waiting station. */
  selected?: string; onSelect: (t: Tower) => void;
}

const DOTS_BELOW = 11, CIRCLES_FROM = 12;
const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_195, (a.lng - b.lng) * 111_195 * Math.cos((a.lat * Math.PI) / 180));
const SAME_MAST = 12;
const codeOf = (c: RouteCell) => bandCode('LTE', c.band, c.earfcn);
const order = (a: string, b: string) => Number(a.slice(1)) - Number(b.slice(1));
const bandsOf = (cells: RouteCell[]) => [...new Set(cells.map(codeOf).filter((b): b is string => !!b))].sort(order);
const DOT_LOOK = { log: 'is-log', wait: 'is-wait', users: 'is-log is-users' };
/** One icon per look and size: a new one would make the map build every marker again. */
const dots = new Map<string, L.DivIcon>();
function dot(state: keyof typeof DOT_LOOK, zoom: number): L.DivIcon {
  const side = Math.round(18 * dotScale(zoom)), key = state + side;
  if (!dots.has(key)) dots.set(key, L.divIcon({ className: 'bts-sign-leaflet-icon', html: `<span class="own-dot ${DOT_LOOK[state]}" style="--dot:${side}px"></span>`, iconSize: [0, 0] }));
  return dots.get(key)!;
}
const stateOf = (s: FoundStation) => (s.shared ? 'users' : 'log');

/** Directions of the sectors around the mast, drawn in pixels: [ring] is the circle's radius there. */
function rays(s: FoundStation, ring: number, sector: number | null): L.DivIcon {
  const reach = Math.max(92, Math.min(150, ring + 26)), at = (deg: number, r: number) => { const a = (deg * Math.PI) / 180; return `${(r * Math.sin(a)).toFixed(1)},${(-r * Math.cos(a)).toFixed(1)}`; };
  const html = bySector(s, s.estimate).flatMap((g, i) => {
    if (g.azimuth === null || g.within === null) return [];
    const look = `${sector === i ? ' is-on' : ''}${sector !== null && sector !== i ? ' is-dim' : ''}`, line = (d: string) => `<path class="own-casing${look}" d="${d}"/><path class="own-ray${look}" d="${d}"/>`;
    const text = bandsOf(g.cells).join(' '), width = 46 + text.length * 7, a = (g.azimuth * Math.PI) / 180;
    const [x, y] = at(g.azimuth, reach + 9 + (Math.abs(Math.sin(a)) * width) / 2 + Math.abs(Math.cos(a)) * 11).split(',').map(Number);
    return [`${line(`M${at(g.azimuth, 20)}L${at(g.azimuth, reach)}`)}${line(`M${at(g.azimuth - g.within, reach)}A${reach},${reach} 0 0 1 ${at(g.azimuth + g.within, reach)}`)}
      <g class="own-tag${look}"><rect x="${x - width / 2}" y="${y - 11}" width="${width}" height="22" rx="7"/><text x="${x}" y="${y + 4.2}">${g.azimuth}°<tspan dx="6">${text}</tspan></text></g>`];
  }).join('');
  return L.divIcon({ className: 'own-rays', html: `<svg width="1" height="1" aria-hidden="true">${html}<circle class="own-mast" r="3.4"/></svg>`, iconSize: [0, 0] });
}

export function OwnStations({ found, waiting, picked, sector, onPick, selected, onSelect, renderer, theme, settings = DEFAULT_SETTINGS, neighbours }: OwnStationsProps & { renderer: L.Canvas; theme: Theme; settings?: AppSettings; /** Stations everybody sees: one on the same mast moves aside. */ neighbours: Tower[] }) {
  const map = useMap(), { lang } = useI18n();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const plate = zoom > 12, small = zoom < 14, signs = settings.markerShape === 'signs';
  // Operators sent together on one mast share a sign.
  const masts = useMemo(() => waiting.reduce<Tower[][]>((list, t) => { const mast = list.find(g => metres(g[0], t) < SAME_MAST); if (mast) mast.push(t); else list.push([t]); return list; }, []), [waiting]);
  const beside = useMemo(() => new Map(masts.map(g => [g[0].id, neighbours.filter(t => metres(t, g[0]) < SAME_MAST).reduce((n, t) => n + Math.max(1, t.operators.length), 0)])), [masts, neighbours]);
  useEffect(() => {
    // Plates of ordinary stations exist in the "signs" style only; these two kinds always have them.
    const frame = requestAnimationFrame(() => declutterSigns(map.getPane('markerPane')!));
    return () => cancelAnimationFrame(frame);
  }, [map, zoom, found, masts, picked, selected, settings, neighbours, lang]);
  const ring = picked ? picked.estimate.radiusM / ((40_075_017 * Math.cos((picked.estimate.lat * Math.PI) / 180)) / 2 ** (zoom + 8)) : 0;
  const cellSector = useMemo(() => new Map(picked ? bySector(picked, picked.estimate).flatMap((g, i) => g.cells.map(c => [c.cell, i] as const)) : []), [picked]);

  const ink = theme === 'light' ? '#222f2b' : '#f4f4f5', line = theme === 'light' ? '#c9353a' : '#ff8a8e';

  return <>
    {zoom >= CIRCLES_FROM && found.flatMap(s => [s.estimate, ...(s.estimate.other ? [s.estimate.other] : [])].map((e, i) => {
      const on = picked?.id === s.id;
      return <Circle key={`${s.id}${i}${on}`} center={[e.lat, e.lng]} radius={e.radiusM} renderer={renderer} interactive={false}
        pathOptions={on ? { color: ink, opacity: 0.65, weight: 1.4, fillColor: ink, fillOpacity: 0.08 } : { color: line, opacity: 0.75, weight: 1.3, dashArray: '5 6', fillColor: ink, fillOpacity: 0.04 }} />;
    }))}
    {picked && zoom >= CIRCLES_FROM && picked.points.map(([lat, lng, , cell], i) => {
      const dim = sector !== null && cellSector.get(cell) !== sector;
      return <CircleMarker key={i} center={[lat, lng]} radius={3.4} renderer={renderer} interactive={false} pathOptions={{ color: '#0b0c0e', weight: 1.4, opacity: dim ? 0.2 : 1, fillColor: '#f4f4f5', fillOpacity: dim ? 0.2 : 1 }} />;
    })}
    {picked && zoom >= CIRCLES_FROM && <Marker position={[picked.estimate.lat, picked.estimate.lng]} icon={rays(picked, ring, sector)} interactive={false} keyboard={false} zIndexOffset={-1000} />}
    {found.map(s => {
      const on = picked?.id === s.id, carrier: Carrier = { name: s.operator, number: String(s.node), bands: bandsOf(s.cells) };
      return <Marker key={s.id} position={[s.estimate.lat, s.estimate.lng]} zIndexOffset={on ? 1200 : 400} alt={`${s.operator} ${s.node}, ${stateName(stateOf(s))}`}
        icon={zoom < DOTS_BELOW ? dot(stateOf(s), zoom) : getSignIcon([carrier], stateOf(s), settings, { selected: on, plate: plate && !on, small })}
        eventHandlers={{ click: e => { L.DomEvent.stopPropagation(e); onPick(s); } }}>
        {!on && <Tooltip direction="top"><strong>{s.operator} {s.node}</strong><br />{stateName(stateOf(s))}, {say('do', 'within', 'до')} {away(s.estimate.radiusM)}</Tooltip>}
      </Marker>;
    })}
    {masts.map(group => {
      const head = group[0], at = group.findIndex(t => t.id === selected), carriers = group.flatMap(carriersOf);
      return <Fragment key={head.id}><Marker position={[head.lat, head.lng]} zIndexOffset={at >= 0 ? 1200 : 300} alt={`${carriers.map(c => `${c.name} ${c.number}`).join(', ')}, ${stateName('wait')}`}
        icon={zoom < DOTS_BELOW ? dot('wait', zoom) : getSignIcon(carriers, 'wait', settings, { selected: at >= 0, row: group.length > 1 ? at : -1, plate, small, aside: signs ? beside.get(head.id) : Math.min(1, beside.get(head.id) ?? 0) })}
        eventHandlers={{ click: e => { L.DomEvent.stopPropagation(e); onSelect(group[(at + 1) % group.length]); } }}>
        <Tooltip direction="top"><strong>{head.address}</strong><br />{stateName('wait')}{head.waiting && !head.waiting.mine ? ` · ${head.waiting.nick}` : ''}</Tooltip>
      </Marker></Fragment>;
    })}
  </>;
}

/** What the routes say about the chosen station, and the way to add it. */
export function FoundStationCard({ station: s, sector, onSector, onAdd, onClose, showsModerators, onShowModerators }: {
  station: FoundStation; sector: number | null; onSector: (i: number | null) => void; onAdd: () => void; onClose: () => void;
  /** Whether the user lets moderators see the stations of their routes, and the way to start. */
  showsModerators: boolean; onShowModerators: () => Promise<void>;
}) {
  useI18n();
  const [asking, setAsking] = useState(false);
  const radius = away(s.estimate.radiusM).replace(' ', '\u00a0');
  const e = s.estimate, groups = bySector(s, e), two = !!e.other;
  const routes = say(`${s.routes} ${s.routes === 1 ? 'trasie' : 'trasach'}`, `${s.routes} ${s.routes === 1 ? 'route' : 'routes'}`, `${s.routes} ${s.routes === 1 ? 'маршруті' : 'маршрутах'}`), places = formatNumber(e.used);
  const row = (c: RouteCell) => { const band = codeOf(c); return <span className="own-cell" key={c.cell}><em>{band ?? '?'}</em><span>CID {c.cell}</span><span>{c.pci === null ? '' : `PCI ${c.pci}`}</span><b title={say('Najmocniejszy pomiar', 'The strongest reading', 'Найсильніше вимірювання')}>{String(c.dbm).replace('-', '−')} dBm</b></span>; };
  return <aside className="own-card" aria-labelledby="own-card-title">
    <div className="own-card-scroll">
      <header>
        <OperatorTile name={s.operator} size={44} />
        <div>
          <p>{s.operator} <span>{s.node}</span></p>
          <h2 id="own-card-title">{two ? say('Stoi w jednym z dwóch miejsc', 'It is at one of two places', 'Стоїть в одному з двох місць') : say('Stoi mniej więcej tutaj', 'It is about here', 'Стоїть приблизно тут')}</h2>
          <p className="own-state">{s.shared ? <Users size={15} aria-hidden="true" /> : <Route size={15} aria-hidden="true" />}{stateName(stateOf(s))}</p>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label={say('Zamknij', 'Close', 'Закрити')}><X size={19} /></button>
      </header>
      <p className="own-lead">{s.shared ? say(`Nie ma jej jeszcze w bazie. Złapał ją telefon użytkownika, który zgodził się pokazać ją moderatorom, w ${places} ${e.used === 1 ? 'miejscu' : 'miejscach'}. Powinna stać w promieniu ${radius}.`,
        `It is not in the database yet. The phone of a user who agreed to show it to moderators used it in ${places} ${e.used === 1 ? 'place' : 'places'}. It should be within ${radius}.`,
        `Її ще немає в базі. Телефон користувача, який погодився показати її модераторам, ловив її у ${places} ${e.used === 1 ? 'місці' : 'місцях'}. Вона має стояти в радіусі ${radius}.`) : say(`Nie ma jej jeszcze w bazie. Złapał ją twój telefon w ${places} ${e.used === 1 ? 'miejscu' : 'miejscach'} na ${routes} i powinna stać w promieniu ${radius}.`,
        `It is not in the database yet. Your phone used it in ${places} ${e.used === 1 ? 'place' : 'places'} on ${routes} and it should be within ${radius}.`,
        `Її ще немає в базі. Ваш телефон ловив її у ${places} ${e.used === 1 ? 'місці' : 'місцях'} на ${routes}, і вона має стояти в радіусі ${radius}.`)}
        {two && ` ${say('Z jednej drogi obie jej strony wyglądają tak samo, dlatego są dwa miejsca.', 'From one road both of its sides look the same, so there are two places.')}`}</p>
      <section>
        <h3>{e.sectors.length ? say('Sektory i komórki', 'Sectors and cells', 'Сектори та соти') : say('Komórki', 'Cells', 'Соти')} <small>{s.cells.length}</small>{s.tac !== null && <span>TAC <b>{s.tac}</b></span>}</h3>
        <div className="own-sectors">{groups.map((g, i) => (g.azimuth === null
          ? <div className="own-sector" key="rest">{e.sectors.length > 0 && <small>{say('Kierunek nieznany', 'Direction unknown', 'Напрямок невідомий')}</small>}{g.cells.map(row)}</div>
          : <button type="button" className="own-sector" key={g.azimuth} aria-pressed={sector === i} onClick={() => onSector(sector === i ? null : i)}>
              <span className="own-dir"><svg viewBox="-12 -12 24 24" aria-hidden="true"><circle r="11" /><path d="M0-8L4 4 0 1.5-4 4Z" transform={`rotate(${g.azimuth})`} /></svg><b>{g.azimuth}°</b><small>± {g.within}°</small></span>{g.cells.map(row)}
            </button>))}</div>
        {!e.sectors.length && <p className="own-fine">{say('Na kierunki sektorów jest za mało pomiarów. Przejedź obok jeszcze raz inną drogą.', 'There are too few measurements for the sector directions. Drive past once more by another road.', 'Для напрямків секторів замало вимірювань. Проїдьте повз ще раз іншою дорогою.')}</p>}
      </section>
    </div>
    <footer><button type="button" className="own-add" onClick={onAdd}><MapPinPlus size={17} />{say('Dodaj tę stację', 'Add this station', 'Додати цю станцію')}</button>
      <p className="own-fine">{say('Otworzy się formularz wypełniony tymi danymi.', 'A form filled in with these data will open.', 'Відкриється форма, заповнена цими даними.')} {s.shared
        ? say('Widzą ją moderatorzy i administracja.', 'Moderators and the administration can see it.', 'Її бачать модератори й адміністрація.')
        : showsModerators ? say('Widzisz ją ty i moderatorzy.', 'You and the moderators can see it.', 'Її бачите ви та модератори.') : say('Widzisz ją tylko ty.', 'Only you can see it.', 'Бачите її лише ви.')}</p>
      {!s.shared && !showsModerators && <button type="button" className="own-share" disabled={asking} onClick={() => { setAsking(true); void onShowModerators().finally(() => setAsking(false)); }}
        title={say('Moderatorzy zobaczą oszacowane miejsca i komórki stacji ze wszystkich twoich tras. Nie zobaczą twojego nicku ani tras.', 'Moderators will see the estimated places and cells of the stations from all your routes. They will not see your nick or the routes.', 'Модератори побачать приблизні місця та соти станцій з усіх ваших маршрутів. Вашого ніка та маршрутів вони не побачать.')}>
        <Users size={15} aria-hidden="true" />{say('Pokaż stacje z moich tras moderatorom', 'Show the stations of my routes to moderators', 'Показати станції з моїх маршрутів модераторам')}</button>}</footer>
  </aside>;
}

/** Switches the stations of the user's routes on and off, and says how many there are. */
export function FoundToggle({ count, on, onChange }: { count: number; on: boolean; onChange: (on: boolean) => void }) {
  useI18n();
  return <button type="button" role="switch" aria-checked={on} className="own-toggle" onClick={() => onChange(!on)} title={say('Stacje, których używał twój telefon, a których nie ma jeszcze w bazie.', 'Stations your phone used that are not in the database yet.', 'Станції, якими користувався ваш телефон і яких ще немає в базі.')}>
    <Route size={17} aria-hidden="true" /><span>{say('Z twoich tras', 'From your routes', 'З ваших маршрутів')}</span><b>{count}</b><i aria-hidden="true" />
  </button>;
}
