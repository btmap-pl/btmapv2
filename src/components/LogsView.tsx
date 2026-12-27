import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { MapContainer, useMap } from 'react-leaflet';
import L from 'leaflet';
import { ArrowDownToLine, Lock, MapPinPlus, RefreshCw, Route, Trash2, X } from 'lucide-react';
import type { Theme, User } from '../types';
import { api, del, formatNumber } from '../lib/api';
import { COUNTRIES, countryByMcc, type CountryCode } from '../../shared/countries';
import { estimateStation, type Estimate, type Sector } from '../../shared/locate';
import { say, useI18n } from '../lib/i18n';
import {
  analyse, isBreak, metres, namesStation, operatorColour, operatorOf, QUALITY_COLOR, RAT_NAME, SIGNAL_STEPS, signalQuality, trackCsv, trackOfNetwork,
  type CellStation, type Quality, type TrackDetails, type TrackPoint, type TrackStations, type TrackSummary,
} from '../lib/track';
import BaseLayer from './BaseLayer';
import '../logs.css';

const LOCALE = { pl: 'pl-PL', en: 'en-GB', uk: 'uk-UA' } as const;
const qualityName = (q: Quality) => ({
  good: say('dobry', 'good', 'добрий'), fair: say('średni', 'fair', 'середній'), poor: say('słaby', 'weak', 'слабкий'), none: say('brak danych', 'no data', 'немає даних'),
})[q];
const km = (m: number) => `${new Intl.NumberFormat('pl-PL', { maximumFractionDigits: m < 100_000 ? 1 : 0 }).format(m / 1000)} km`;
const away = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : km(m));
const duration = (ms: number) => { const min = Math.max(1, Math.round(ms / 60_000)); return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`; };

/** The pin of the main map, so a station does not look like a point of the route; hollow when uncertain. */
const stationPin = (colour: string) => L.divIcon({
  className: 'lg-pin', iconSize: [15, 21], iconAnchor: [7.5, 21],
  html: `<svg width="15" height="21" viewBox="0 0 22 31"><path d="M11 1.2C5.6 1.2 1.5 5.3 1.5 10.6c0 6.1 7.1 16.1 8.8 19.1.35.6 1.05.6 1.4 0 1.7-3 8.8-13 8.8-19.1 0-5.3-4.1-9.4-9.5-9.4Z" fill="${colour}" stroke="#0b0c0e" stroke-width="1.6"/></svg>`,
});

/** An estimated mast as it is from above: its antennas, a line the way each points and an arc as wide as the
 *  direction is uncertain. Without sectors a dot in its circle ([ring], pixels). Colours come from logs.css. */
const mastIcon = (sectors: Sector[], ring: number) => {
  const reach = Math.min(230, Math.max(72, ring + 36)), size = Math.round(Math.max(sectors.length ? reach + 36 : 0, ring + 4));
  const at = (deg: number, r: number) => { const a = (deg * Math.PI) / 180; return `${(r * Math.sin(a)).toFixed(1)},${(-r * Math.cos(a)).toFixed(1)}`; };
  // Every line has a wider one below it, so it reads on any background.
  const line = (d: string, name = '') => `<path class="is-casing" d="${d}"/><path class="${name}" d="${d}"/>`;
  const each = (draw: (s: Sector) => string) => sectors.map(draw).join('');
  return L.divIcon({
    className: 'lg-mast', iconSize: [size * 2, size * 2], iconAnchor: [size, size],
    html: `<svg width="${size * 2}" height="${size * 2}" viewBox="${-size} ${-size} ${size * 2} ${size * 2}">
      ${ring > (sectors.length ? 28 : 8) ? `<circle class="is-ring" r="${ring.toFixed(1)}"/>` : ''}
      ${each(s => line(`M${at(s.azimuth, 25)} L${at(s.azimuth, reach)}`, 'is-bearing') + line(`M${at(s.azimuth - s.within, reach)} A${reach},${reach} 0 0 1 ${at(s.azimuth + s.within, reach)}`))}
      ${each(s => line(`M0,0 L${at(s.azimuth, 13)}`))}
      ${each(s => `<rect x="-9" y="-18.8" width="18" height="5.5" rx="1.6" transform="rotate(${s.azimuth})"/>`)}
      <circle class="is-mast" r="${sectors.length ? 3.2 : 4.5}"/>
      ${each(s => { const [x, y] = at(s.azimuth, reach + 17).split(','); return `<text x="${x}" y="${y}">${s.azimuth}°</text>`; })}</svg>`,
  });
};

/** The route coloured by signal; everything outside the picked cell is dimmed. */
function RouteLayer({ track, focus, hover, onHover, stations, colour, estimate }: { estimate: Estimate | null; track: TrackPoint[]; focus: string | null; hover: number | null; onHover: (i: number | null) => void; stations: Record<string, CellStation>; colour: string }) {
  const map = useMap();
  const marker = useRef<L.CircleMarker | null>(null);
  useEffect(() => {
    // The map is created before its panel has its final size.
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  useEffect(() => {
    map.fitBounds(L.latLngBounds(track.map(p => [p[1], p[2]] as [number, number])), { padding: [28, 28], maxZoom: 16, animate: false });
  }, [map, track]);
  useEffect(() => {
    const renderer = L.canvas({ padding: 0.3 });
    const group = L.layerGroup().addTo(map);
    const casing: L.LatLngExpression[][] = [];
    // Neighbouring steps of one colour are drawn as one line.
    type Run = { color: string; dim: boolean; line: Array<[number, number]> };
    const runs: Run[] = [];
    let run: Run | null = null;
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1], b = track[i];
      if (isBreak(a, b)) { run = null; continue; }
      const color = QUALITY_COLOR[signalQuality(b[3], b[4])], dim = focus !== null && b[6] !== focus;
      if (!run || run.color !== color || run.dim !== dim) { run = { color, dim, line: [[a[1], a[2]]] }; runs.push(run); }
      run.line.push([b[1], b[2]]);
    }
    for (const r of runs) if (!r.dim) casing.push(r.line);
    L.polyline(casing, { renderer, color: '#0b0c0e', opacity: 0.55, weight: 8, interactive: false }).addTo(group);
    for (const dim of [true, false]) for (const r of runs) if (r.dim === dim) {
      L.polyline(r.line, { renderer, color: r.color, weight: dim ? 3 : 5, opacity: dim ? 0.3 : 1, interactive: false }).addTo(group);
    }
    // Where the phone changed its cell.
    for (let i = 1; i < track.length; i++) {
      const from = track[i - 1][6], to = track[i][6];
      if (from && to && from !== to && (!focus || from === focus || to === focus)) {
        L.circleMarker([track[i][1], track[i][2]], { renderer, radius: 3.5, color: '#0b0c0e', weight: 1.5, fillColor: '#ffffff', fillOpacity: 1, interactive: false }).addTo(group);
      }
    }
    return () => { group.remove(); renderer.remove(); };
  }, [map, track, focus]);
  // Stations of the cells, in the operator's colour.
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    const seen = new Set<string>();
    for (const [key, s] of Object.entries(stations)) {
      if ((focus && key !== focus) || seen.has(s.id)) continue;
      seen.add(s.id);
      const label = document.createElement('span');
      label.textContent = [s.stationId, s.address].filter(Boolean).join(' · ');
      L.marker([s.lat, s.lng], { icon: stationPin(colour), keyboard: false }).bindTooltip(label, { direction: 'top', offset: [0, -20] }).addTo(group);
    }
    return () => { group.remove(); };
  }, [map, stations, focus, colour]);
  // Where a station outside the database may stand: a circle, not a pin of a known place.
  useEffect(() => {
    if (!estimate) return;
    const group = L.layerGroup().addTo(map);
    const places = estimate.other ? [estimate, estimate.other] : [estimate];
    const bounds = L.latLngBounds(track.filter(p => p[6] === focus).map(p => [p[1], p[2]] as [number, number]));
    const masts = places.map((p, i) => {
      const circle = L.latLng(p.lat, p.lng).toBounds(p.radiusM * 2);
      bounds.extend(circle);
      return { circle, sectors: i ? [] : estimate.sectors, marker: L.marker([p.lat, p.lng], { interactive: false, keyboard: false, zIndexOffset: 500 }) };
    });
    const draw = () => masts.forEach(m => {
      const middle = map.latLngToLayerPoint(m.marker.getLatLng()), edge = map.latLngToLayerPoint([m.circle.getNorth(), m.marker.getLatLng().lng]);
      m.marker.setIcon(mastIcon(m.sectors, middle.y - edge.y));
    });
    map.on('zoomend', draw);
    map.fitBounds(bounds, { padding: [28, 28], maxZoom: 16, animate: false });
    draw();
    masts.forEach(m => m.marker.addTo(group));
    return () => { map.off('zoomend', draw); group.remove(); };
  }, [map, track, focus, estimate]);
  // The point nearest to the pointer, within reach of a finger.
  useEffect(() => {
    const move = (e: L.LeafletMouseEvent) => {
      let best = -1, distance = 24 ** 2;
      track.forEach((p, i) => {
        const c = map.latLngToContainerPoint([p[1], p[2]]);
        const d = (c.x - e.containerPoint.x) ** 2 + (c.y - e.containerPoint.y) ** 2;
        if (d < distance) { distance = d; best = i; }
      });
      onHover(best < 0 ? null : best);
    };
    const leave = () => onHover(null);
    map.on('mousemove', move); map.on('click', move); map.on('mouseout', leave);
    return () => { map.off('mousemove', move); map.off('click', move); map.off('mouseout', leave); };
  }, [map, track, onHover]);
  useEffect(() => {
    const p = hover === null ? null : track[hover];
    if (!p) { marker.current?.remove(); marker.current = null; return; }
    if (!marker.current) marker.current = L.circleMarker([p[1], p[2]], { radius: 8, color: '#ffffff', weight: 3, fillOpacity: 1, interactive: false }).addTo(map);
    marker.current.setLatLng([p[1], p[2]]).setStyle({ fillColor: QUALITY_COLOR[signalQuality(p[3], p[4])] });
  }, [map, track, hover]);
  useEffect(() => () => { marker.current?.remove(); marker.current = null; }, [map]);
  // From the picked point to the station that served it.
  useEffect(() => {
    const p = hover === null ? null : track[hover], s = p?.[6] ? stations[p[6]] : undefined;
    if (!p || !s) return;
    const line = L.polyline([[p[1], p[2]], [s.lat, s.lng]], { color: colour, weight: 2, opacity: 0.9, dashArray: s.kind === 'exact' ? undefined : '4 6', interactive: false }).addTo(map);
    return () => { line.remove(); };
  }, [map, track, hover, stations, colour]);
  return null;
}

type Metric = 'signal' | 'rsrq' | 'snr';
const METRIC_INDEX: Record<Metric, 4 | 7 | 8> = { signal: 4, rsrq: 7, snr: 8 };

/** One measure along the way, with a crosshair shared with the map. */
function SignalChart({ track, distance, metric, hover, onHover }: { track: TrackPoint[]; distance: number[]; metric: Metric; hover: number | null; onHover: (i: number | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const height = 180, left = 44, right = 8, top = 10, bottom = 24;
  const index = METRIC_INDEX[metric];
  const values = track.map(p => p[index]);
  const known = values.filter((v): v is number => v !== null);
  const total = Math.max(1, distance[distance.length - 1]);
  const step = metric === 'signal' ? 20 : metric === 'rsrq' ? 5 : 10;
  const lo = Math.floor((Math.min(...known) - 1) / step) * step, hi = Math.max(lo + step, Math.ceil((Math.max(...known) + 1) / step) * step);
  const x = (i: number) => left + (distance[i] / total) * (width - left - right);
  const y = (v: number) => top + ((hi - v) / (hi - lo)) * (height - top - bottom);
  const path = useMemo(() => {
    let d = '', pen = false;
    values.forEach((v, i) => {
      if (v === null || (i > 0 && isBreak(track[i - 1], track[i]))) pen = false;
      if (v !== null) { d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; }
    });
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, metric, width]);
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const kmStep = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find(s => total / 1000 / s <= Math.max(2, width / 110)) ?? 1000;
  const kmTicks = Array.from({ length: Math.floor(total / 1000 / kmStep) + 1 }, (_, i) => i * kmStep);
  const onlyLte = metric === 'signal' && track.every(p => !p[3] || p[3] === 'LTE' || p[3] === 'NR');
  const pointAt = (clientX: number) => {
    const rect = box.current!.getBoundingClientRect();
    const target = ((clientX - rect.left - left) / (width - left - right)) * total;
    let a = 0, b = distance.length - 1;
    while (a < b) { const mid = (a + b) >> 1; if (distance[mid] < target) a = mid + 1; else b = mid; }
    return a > 0 && target - distance[a - 1] < distance[a] - target ? a - 1 : a;
  };
  const hovered = hover === null ? null : values[hover];
  return (
    <div className="lg-chart" ref={box} onPointerMove={e => onHover(pointAt(e.clientX))} onPointerDown={e => onHover(pointAt(e.clientX))} onPointerLeave={() => onHover(null)}>
      <svg width={width} height={height} role="img" aria-label={say('Wykres wzdłuż trasy', 'Chart along the route', 'Графік уздовж маршруту')}>
        {ticks.map(v => <g key={v}><line x1={left} x2={width - right} y1={y(v)} y2={y(v)} className="lg-grid" /><text x={left - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        {onlyLte && SIGNAL_STEPS.LTE.map((v, i) => v > lo && v < hi && <line key={v} x1={left} x2={width - right} y1={y(v)} y2={y(v)} className="lg-step" style={{ stroke: i === 0 ? QUALITY_COLOR.good : QUALITY_COLOR.fair }} />)}
        {kmTicks.map(v => <text key={v} x={left + ((v * 1000) / total) * (width - left - right)} y={height - 6} textAnchor={v === 0 ? 'start' : 'middle'}>{v === 0 ? '0 km' : `${new Intl.NumberFormat('pl-PL').format(v)}`}</text>)}
        <path d={path} className="lg-line" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={top} y2={height - bottom} className="lg-cross" />}
        {hover !== null && hovered !== null && <circle cx={x(hover)} cy={y(hovered)} r={5} className="lg-dot" />}
      </svg>
    </div>
  );
}

const NO_STATIONS: Record<string, CellStation> = {};
/** The station's own number, without the cell: "eNB 24102"; 5G numbers are split differently by each network. */
const nodeName = (key: string) => { const [rat, cid] = key.split(':'); return rat === 'LTE' ? `eNB ${Math.floor(Number(cid) / 256)}` : `5G ${cid}`; };
/** The operator last named by hand, for routes that do not know their network. */
const rememberedOperator = () => { try { return localStorage.getItem('btmap.logs.operator'); } catch { return null; } };

function StationName({ station }: { station: CellStation }) {
  return <span className="lg-station">
    <a href={`/btmap?station=${encodeURIComponent(station.id)}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} title={say('Pokaż stację na mapie', 'Show the station on the map', 'Показати станцію на мапі')}>{[station.stationId, station.address].filter(Boolean).join(' · ')}</a>
    {station.host && <em>{say(`maszt ${station.host}`, `${station.host} mast`, `вежа ${station.host}`)}</em>}
    {station.kind !== 'exact' && <em>{say('prawdopodobnie', 'probably', 'імовірно')}</em>}
  </span>;
}

type StationDraft = { lat: number; lng: number; operator: string | null; notes: string };
type Located = { key: string; state: 'loading' | 'failed' | 'none' } | { key: string; state: 'found'; estimate: Estimate };

/** What the measurements say about where the station stands, and how sure that is. */
function LocatedCard({ located, name, onAdd, onClose }: { located: Located; name: string; onAdd: (e: Estimate) => void; onClose: () => void }) {
  const e = located.state === 'found' ? located.estimate : null;
  return <section className="lg-card lg-located" aria-live="polite">
    <header>
      <div>
        <h2>{e?.other ? say(`${name} stoi w jednym z tych miejsc`, `${name} is at one of these places`, `${name} стоїть в одному з цих місць`) : e && e.radiusM > 1000 ? say(`${name} jest gdzieś w tym okręgu`, `${name} is somewhere in this circle`, `${name} десь у цьому колі`) : e ? say(`${name} stoi mniej więcej tutaj`, `${name} is roughly here`, `${name} стоїть приблизно тут`) : name}</h2>
        <p>{located.state === 'loading' ? say('Liczę z Twoich pomiarów…', 'Working it out from your measurements…')
          : located.state === 'failed' ? say('Nie udało się pobrać pomiarów. Spróbuj ponownie.', 'The measurements could not be loaded. Try again.')
          : !e ? say('Za mało pomiarów, aby wskazać miejsce. Przejedź obok tej stacji jeszcze raz, najlepiej inną drogą.', 'Too few measurements to point to a place. Drive past this station again, best by another road.')
          : `${say(`Szacunek z ${formatNumber(e.used)} miejsc na Twoich trasach. Stacja powinna być w promieniu ${away(e.radiusM)}.`, `An estimate from ${formatNumber(e.used)} places on your routes. The station should be within ${away(e.radiusM)}.`, `Оцінка за ${formatNumber(e.used)} місцями на ваших маршрутах. Станція має бути в радіусі ${away(e.radiusM)}.`)} ${
            e.other ? say('Z jednej drogi obie jej strony wyglądają tak samo, dlatego są dwa miejsca.', 'From one road both of its sides look the same, so there are two places.')
              : e.withDistance ? '' : say('Drugi przejazd inną drogą zmniejszy okrąg.', 'A second drive by another road will make the circle smaller.')}`}</p>
      </div>
      <button type="button" className="gr-icon-btn" onClick={onClose} aria-label={say('Zamknij', 'Close', 'Закрити')}><X size={16} /></button>
    </header>
    {e && e.sectors.length > 0 && <div className="lg-sectors">
      <h3>{say('Kierunki sektorów', 'Sector directions')}</h3>
      <ul>{e.sectors.map(s => <li key={s.azimuth}>
        <strong>{s.azimuth}°</strong><span>± {s.within}°</span>
        <small>{s.cells.length > 1 ? say('komórki', 'cells', 'соти') : say('komórka', 'cell', 'сота')} {[...s.cells].sort((a, b) => Number(a) - Number(b)).join(', ')}</small>
      </li>)}</ul>
    </div>}
    {e && e.withDistance > 0 && e.sectors.length === 0 && <p className="lg-sectors-none">{e.other
      ? say('Przejedź jeszcze inną ulicą obok tej stacji, a zostanie jedno miejsce i policzymy kierunki sektorów.', 'Drive past this station by another street too: one place will remain and the sector directions can be worked out.')
      : say('Na kierunki sektorów pomiarów jest jeszcze za mało.', 'There are too few measurements yet for the sector directions.')}</p>}
    {e && <button type="button" className="st-btn" onClick={() => onAdd(e)}><MapPinPlus size={15} /><span>{say('Dodaj tę stację', 'Add this station')}</span></button>}
  </section>;
}

function RouteDetails({ route, theme, operatorFilter, exporter, onAddStation }: { onAddStation: (draft: StationDraft) => void; route: TrackDetails; theme: Theme; operatorFilter: string | null; exporter: MutableRefObject<(() => string) | null> }) {
  const { lang } = useI18n();
  // A phone with two SIMs: one network at a time.
  const [plmn, setPlmn] = useState<string | null>(route.plmns.find(p => operatorOf(p) === operatorFilter) ?? route.plmns[0] ?? null);
  const track = useMemo(() => trackOfNetwork(route.track, plmn), [route, plmn]);
  const [matched, setMatched] = useState<TrackStations | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [matching, setMatching] = useState(true);
  // Shown for the operator picked on an earlier route, because this one could not be recognised.
  const [guessed, setGuessed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    const load = (operator: string | null) => api<TrackStations>(`/tracks/${encodeURIComponent(route.id)}/stations?${new URLSearchParams({ ...(plmn ? { plmn } : {}), ...(operator ? { operator } : {}) })}`, { signal: abort.signal });
    setMatching(true);
    load(chosen).then(async r => {
      const remembered = r.operator ? null : rememberedOperator();
      const use = remembered && r.operators.includes(remembered) ? remembered : null;
      setMatched(use ? await load(use) : r);
      setGuessed(!!use);
      setMatching(false);
    }).catch(e => { if ((e as Error).name !== 'AbortError') { setMatched(null); setMatching(false); } });
    return () => abort.abort();
  }, [route.id, plmn, chosen]);
  const stations = matched?.stations ?? NO_STATIONS;
  const operator = matched?.operator ?? operatorOf(plmn);
  useEffect(() => { exporter.current = () => trackCsv(track, stations, operator); return () => { exporter.current = null; }; }, [exporter, track, stations, operator]);
  const choices: Array<{ key: string; label: string; active: boolean; pick: () => void }> = route.plmns.length > 1
    ? route.plmns.map(p => ({ key: p, label: operatorOf(p) ?? p, active: p === plmn, pick: () => { setPlmn(p); setFocus(null); setHover(null); } }))
    : matched?.networkUnknown
      ? matched.operators.map(o => ({ key: o, label: o, active: o === matched.operator, pick: () => { setChosen(o); try { localStorage.setItem('btmap.logs.operator', o); } catch { /* private mode */ } } }))
      : [];
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [metric, setMetric] = useState<Metric>('signal');
  const mapBox = useRef<HTMLDivElement>(null);
  const [located, setLocated] = useState<Located | null>(null);
  const asked = useRef('');
  // The estimate belongs to the picked cell and leaves with it.
  useEffect(() => { if (located && located.key !== focus) { setLocated(null); asked.current = ''; } }, [focus, located]);
  // Where a registry lists the stations with their coordinates, as in Poland, there is nothing to estimate.
  const listed = (key: string) => {
    const network = track.find(p => p[6] === key)?.[9];
    return !!(network ? countryByMcc(Number(network.slice(0, 3))) : COUNTRIES[matched?.country as CountryCode])?.registry;
  };
  const locate = (key: string) => {
    asked.current = key;
    setFocus(key);
    setLocated({ key, state: 'loading' });
    const answer = (l: Located) => { if (asked.current === key) setLocated(l); };
    api<{ points: Array<[number, number, number, number, number | null, number | null]>; elsewhere: Array<[number, number, number]> }>(`/tracks/heard?${new URLSearchParams({ cell: key, ...(track.find(p => p[6] === key)?.[9] ? { plmn: track.find(p => p[6] === key)![9]! } : {}) })}`)
      // A moment for the panel to show up before the browser gets busy.
      .then(r => new Promise<typeof r>(done => setTimeout(() => done(r), 30)))
      .then(r => { const estimate = estimateStation(r.points.map(([lat, lng, dbm, cell, taM, pci]) => ({ lat, lng, dbm, cell: String(cell), taM, pci })), r.elsewhere.map(([lat, lng, dbm]) => ({ lat, lng, dbm }))); answer(estimate ? { key, state: 'found', estimate } : { key, state: 'none' }); })
      .catch(() => answer({ key, state: 'failed' }));
    mapBox.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  // The table is below the map: bring the map back so the picked cell is seen on it.
  const pick = (key: string) => {
    setFocus(focus === key ? null : key);
    if (focus !== key) mapBox.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const stats = useMemo(() => analyse(track), [track]);
  const has = useMemo(() => ({ signal: track.some(p => p[4] !== null), rsrq: track.some(p => p[7] !== null), snr: track.some(p => p[8] !== null) }), [track]);
  const measured = Object.values(stats.quality).reduce((a, b) => a + b, 0) || 1;
  // A few points without a reading are not worth a legend entry.
  const rows = (Object.keys(stats.quality) as Quality[]).filter(q => stats.quality[q] / measured > (q === 'none' ? 0.005 : 0));
  const cellMeters = stats.cells.reduce((s, c) => s + c.meters, 0) || 1;
  const p = hover === null ? null : track[hover];
  const cell = p?.[6] ? stats.cells.find(c => c.key === p[6]) : undefined;
  const station = p?.[6] ? stations[p[6]] : undefined;
  const withStation = stats.cells.filter(c => stations[c.key]).length;
  const pct = (v: number) => (v > 0 && v < 0.01 ? '<1%' : `${Math.round(v * 100)}%`);
  const metrics: Array<[Metric, string]> = [['signal', 'RSRP'], ['rsrq', 'RSRQ'], ['snr', 'SNR']];
  return (
    <>
      {choices.length > 0 && <div className="lg-operators">
        <div className="gr-segmented" role="group" aria-label={say('Operator', 'Operator', 'Оператор')}>
          {choices.map(c => <button key={c.key} type="button" className={c.active ? 'is-active' : ''} aria-pressed={c.active} onClick={c.pick}><span><i style={{ background: operatorColour(c.label) }} />{c.label}</span></button>)}
        </div>
        {matched?.networkUnknown && <p className="lg-muted">{!matched.operator
          ? say('Ta trasa nie ma zapisanego operatora. Wskaż, z której sieci korzystał telefon.', 'This route has no operator saved. Pick the network the phone was using.', 'Цей маршрут не має збереженого оператора. Укажіть мережу, якою користувався телефон.')
          : chosen || guessed
            ? say('Ta trasa nie ma zapisanego operatora, nagrała ją starsza wersja aplikacji. Pokazujemy ją dla wybranej sieci.', 'This route has no operator saved: an older app version recorded it. It is shown for the network you picked.', 'Цей маршрут не має збереженого оператора: його записала старіша версія застосунку. Показуємо його для вибраної мережі.')
            : say('Ta trasa nie ma zapisanego operatora, nagrała ją starsza wersja aplikacji. Rozpoznaliśmy go po numerach stacji.', 'This route has no operator saved: an older app version recorded it. We recognised it by the station numbers.', 'Цей маршрут не має збереженого оператора: його записала старіша версія застосунку. Ми визначили його за номерами станцій.')}</p>}
      </div>}
      <div className="lg-map" ref={mapBox}>
        <MapContainer center={[track[0][1], track[0][2]]} zoom={13} zoomControl preferCanvas scrollWheelZoom>
          <BaseLayer basemap="osm" theme={theme} onError={() => {}} />
          <RouteLayer track={track} focus={focus} hover={hover} onHover={setHover} stations={stations} colour={operatorColour(operator)} estimate={located?.state === 'found' ? located.estimate : null} />
        </MapContainer>
        <ul className="lg-legend">
          {rows.map(q => <li key={q}><i style={{ background: QUALITY_COLOR[q] }} />{qualityName(q)} <strong>{pct(stats.quality[q] / measured)}</strong></li>)}
        </ul>
      </div>

      {located && <LocatedCard located={located} name={nodeName(located.key)} onClose={() => setFocus(null)} onAdd={e => onAddStation({
        lat: e.lat, lng: e.lng, operator,
        notes: `${nodeName(located.key)}. ${say(`Położenie oszacowane z pomiarów na trasie, w promieniu ${away(e.radiusM)}.`, `Place estimated from measurements along a route, within ${away(e.radiusM)}.`, `Розташування оцінено за вимірюваннями на маршруті, у радіусі ${away(e.radiusM)}.`)}${e.sectors.length ? ` ${say('Oszacowane kierunki sektorów', 'Estimated sector directions')}: ${e.sectors.map(s => `${s.azimuth}° (±${s.within}°)`).join(', ')}.` : ''}`,
      })} />}

      <dl className="lg-facts">
        <div><dt>{say('Dystans', 'Distance', 'Відстань')}</dt><dd>{km(route.meters)}</dd></div>
        <div><dt>{say('Czas', 'Time', 'Час')}</dt><dd>{duration(route.endedAt - route.startedAt)}</dd></div>
        <div><dt>{say('Średni sygnał', 'Average signal', 'Середній сигнал')}</dt><dd>{stats.avg ?? '—'}{stats.avg != null && <small> dBm</small>}</dd></div>
        <div><dt>{say('Najsłabszy / najlepszy', 'Weakest / best', 'Найслабший / найкращий')}</dt><dd>{stats.min ?? '—'} / {stats.max ?? '—'}{stats.min != null && <small> dBm</small>}</dd></div>
        <div><dt>{say('Zmiany komórki', 'Cell changes', 'Зміни соти')}</dt><dd>{formatNumber(stats.changes)}</dd></div>
      </dl>

      <section className="lg-card">
        <header>
          <h2>{say('Sygnał wzdłuż trasy', 'Signal along the route', 'Сигнал уздовж маршруту')}</h2>
          <div className="gr-segmented" role="group" aria-label={say('Wielkość na wykresie', 'Measure in the chart', 'Показник на графіку')}>
            {metrics.filter(([m]) => has[m]).map(([m, label]) => <button key={m} type="button" className={metric === m ? 'is-active' : ''} aria-pressed={metric === m} onClick={() => setMetric(m)}><span>{label}</span></button>)}
          </div>
        </header>
        {has[metric] ? <SignalChart track={track} distance={stats.distance} metric={metric} hover={hover} onHover={setHover} />
          : <p className="lg-muted">{say('Ta trasa nie ma pomiarów sygnału.', 'This route has no signal measurements.', 'Цей маршрут не має вимірювань сигналу.')}</p>}
        {/* One fixed line instead of a floating tooltip: it reads the same from the chart and from the map. */}
        <p className="lg-readout" aria-live="off">
          {p ? <>
            <strong><i style={{ background: QUALITY_COLOR[signalQuality(p[3], p[4])] }} />{p[4] ?? '—'} dBm</strong>
            {p[7] !== null && <span>RSRQ {p[7]} dB</span>}{p[8] !== null && <span>SNR {p[8]} dB</span>}
            <span>{[operatorOf(p[9]) ?? operator, p[3] && RAT_NAME[p[3]], p[5]].filter(Boolean).join(' ')}</span>
            {cell && <span>{[cell.node, cell.pci && `PCI ${cell.pci}`].filter(Boolean).join(' · ')}</span>}
            <span>{new Date(p[0]).toLocaleTimeString(LOCALE[lang])}</span>
            {station && <span className="lg-readout-station"><StationName station={station} /> · {away(metres(p[1], p[2], station.lat, station.lng))}</span>}
          </> : <span>{say('Wskaż miejsce na wykresie lub trasie, aby odczytać pomiar.', 'Point at the chart or the route to read a measurement.', 'Наведіть на графік або маршрут, щоб побачити вимірювання.')}</span>}
        </p>
      </section>

      {stats.cells.length > 0 && <section className="lg-card">
        <header>
          <div>
            <h2>{say('Komórki na trasie', 'Cells on the route', 'Соти на маршруті')} <span className="lg-muted">{stats.cells.length}</span></h2>
            <p>{matching ? say('Dopasowuję stacje…', 'Matching stations…', 'Підбираю станції…')
              : operator ? `${matched?.country === 'PL' ? say('Stacje z rejestru UKE', 'Stations from the UKE registry', 'Станції з реєстру UKE') : say('Stacje dodane do BTMap', 'Stations added to BTMap', 'Станції, додані до BTMap')}: ${withStation} / ${stats.cells.length}. ` : ''}
              {say('Wybierz komórkę, aby pokazać ją na mapie.', 'Pick a cell to show it on the map.', 'Виберіть соту, щоб показати її на мапі.')}</p>
          </div>
          {focus && <button type="button" className="st-btn" onClick={() => setFocus(null)}>{say('Pokaż całą trasę', 'Show the whole route', 'Показати весь маршрут')}</button>}
        </header>
        <div className="lg-table-wrap"><table className="lg-table">
          <thead><tr><th>{say('Komórka', 'Cell', 'Сота')}</th><th>{say('Pasmo', 'Band', 'Діапазон')}</th><th className="is-num">PCI</th><th className="is-num">{say('Kanał', 'Channel', 'Канал')}</th><th className="is-num">{say('Średnio', 'Average', 'Середнє')}</th><th className="is-num">{say('Dystans', 'Distance', 'Відстань')}</th></tr></thead>
          <tbody>{stats.cells.slice(0, 200).map(c => <tr key={c.key} className={focus === c.key ? 'is-active' : ''} onClick={() => pick(c.key)}>
            <td><button type="button" aria-pressed={focus === c.key}>{c.node || say('bez numeru', 'no number', 'без номера')}</button>{stations[c.key] ? <StationName station={stations[c.key]} />
              : !matching && namesStation(c.key) && !listed(c.key) && <button type="button" className="lg-locate" onClick={e => { e.stopPropagation(); locate(c.key); }}>{say('Oszacuj położenie', 'Estimate its place')}</button>}</td>
            <td>{RAT_NAME[c.rat] ?? c.rat} {c.band}</td><td className="is-num">{c.pci || '—'}</td><td className="is-num">{c.channel || '—'}</td>
            <td className="is-num"><i style={{ background: QUALITY_COLOR[signalQuality(c.rat, c.avgDbm)] }} />{c.avgDbm ?? '—'}</td>
            <td className="is-num">{km(c.meters)} <small>{pct(c.meters / cellMeters)}</small></td>
          </tr>)}</tbody>
        </table></div>
      </section>}
    </>
  );
}

/** The user's own routes sent from the app: map, signal chart and cells. Nobody else can open them. */
export function LogsView({ user, theme, onSignIn, onAddStation }: { onAddStation: (draft: StationDraft) => void; user: User | null; theme: Theme; onSignIn: () => void }) {
  const { lang } = useI18n();
  const [routes, setRoutes] = useState<TrackSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [route, setRoute] = useState<TrackDetails | null>(null);
  const [error, setError] = useState('');
  const [operator, setOperator] = useState<string | null>(null);
  const exporter = useRef<(() => string) | null>(null);
  const load = useCallback(() => {
    setError('');
    api<{ items: TrackSummary[] }>('/tracks').then(r => {
      setRoutes(r.items);
      setSelected(current => (r.items.some(i => i.id === current) ? current : r.items[0]?.id ?? null));
    }).catch(e => setError((e as Error).message));
  }, []);
  useEffect(() => { setRoutes(null); setRoute(null); setSelected(null); if (user) load(); }, [user?.id, load]);
  useEffect(() => {
    if (!selected) { setRoute(null); return; }
    const abort = new AbortController();
    setRoute(null);
    api<TrackDetails>(`/tracks/${encodeURIComponent(selected)}`, { signal: abort.signal }).then(setRoute).catch(e => { if ((e as Error).name !== 'AbortError') setError((e as Error).message); });
    return () => abort.abort();
  }, [selected]);

  const day = (t: number) => new Date(t).toLocaleDateString(LOCALE[lang], { weekday: 'short', day: 'numeric', month: 'short', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  const time = (t: number) => new Date(t).toLocaleTimeString(LOCALE[lang], { hour: '2-digit', minute: '2-digit' });
  const remove = async (path: string, question: string) => {
    if (!window.confirm(question)) return;
    try { await del(path); load(); } catch (e) { setError((e as Error).message); }
  };
  const download = () => {
    if (!route) return;
    const url = URL.createObjectURL(new Blob([exporter.current?.() ?? trackCsv(route.track)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `btmap-trasa-${new Date(route.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`; a.click();
    URL.revokeObjectURL(url);
  };
  const operatorsOf = (r: TrackSummary) => r.plmns.map(operatorOf).filter((o): o is string => !!o);
  const operators = [...new Set((routes ?? []).flatMap(operatorsOf))];
  const shown = (routes ?? []).filter(r => !operator || operatorsOf(r).includes(operator));
  const pickOperator = (o: string | null) => {
    setOperator(o);
    const list = (routes ?? []).filter(r => !o || operatorsOf(r).includes(o));
    if (!list.some(r => r.id === selected)) setSelected(list[0]?.id ?? null);
  };
  const steps = <ol className="lg-steps">
    <li>{say('W aplikacji BTMap Mobile otwórz Ustawienia → Pomiary.', 'In BTMap Mobile open Settings → Measurements.', 'У BTMap Mobile відкрийте Налаштування → Вимірювання.')}</li>
    <li>{say('Włącz „Wysyłaj trasy na btmap.pl” i zaloguj się na to samo konto.', 'Turn on “Send routes to btmap.pl” and sign in to the same account.', 'Увімкніть «Надсилати маршрути на btmap.pl» і ввійдіть у той самий обліковий запис.')}</li>
    <li>{say('Przejedź się. Trasa pojawi się tutaj kilkanaście minut po jej zakończeniu.', 'Go for a drive. The route appears here a dozen or so minutes after it ends.', 'Проїдьтеся. Маршрут з’явиться тут за десяток хвилин після завершення.')}</li>
  </ol>;

  return (
    <section className="gr-view lg-view">
      <header className="gr-header">
        <div className="gr-heading">
          <h1>{say('Analizator logów', 'Log analyser', 'Аналізатор журналів')}</h1>
          <p className="gr-meta"><Lock size={14} aria-hidden="true" /><span>{say('Twoje trasy z aplikacji. Widzisz je tylko Ty.', 'Your routes from the app. Only you can see them.', 'Ваші маршрути із застосунку. Їх бачите лише ви.')}</span></p>
        </div>
        {user && <div className="gr-actions">
          {route && <button type="button" className="st-btn" onClick={download}><ArrowDownToLine size={15} /><span>CSV</span></button>}
          {route && <button type="button" className="st-btn" onClick={() => remove(`/tracks/${route.id}`, say('Usunąć tę trasę z konta? Tego nie da się cofnąć.', 'Delete this route from your account? This cannot be undone.', 'Видалити цей маршрут з облікового запису? Цю дію не можна скасувати.'))}><Trash2 size={15} /><span>{say('Usuń trasę', 'Delete route', 'Видалити маршрут')}</span></button>}
          <button type="button" className="gr-icon-btn" onClick={load} aria-label={say('Odśwież', 'Refresh', 'Оновити')} title={say('Odśwież', 'Refresh', 'Оновити')}><RefreshCw size={16} /></button>
        </div>}
      </header>
      {error && <div className="gr-notice" role="alert"><span>{error}</span></div>}
      {!user ? <div className="lg-empty">
        <Route size={30} aria-hidden="true" />
        <h2>{say('Zaloguj się, aby zobaczyć swoje trasy', 'Sign in to see your routes', 'Увійдіть, щоб побачити свої маршрути')}</h2>
        {steps}
        <button type="button" className="primary-button" onClick={onSignIn}>{say('Zaloguj się', 'Sign in', 'Увійти')}</button>
      </div> : !routes ? !error && <div className="gr-loading"><RefreshCw className="spin" size={20} /></div> : !routes.length ? <div className="lg-empty">
        <Route size={30} aria-hidden="true" />
        <h2>{say('Nie masz jeszcze tras', 'No routes yet', 'Маршрутів ще немає')}</h2>
        {steps}
      </div> : <div className="lg-body">
        <aside className="lg-routes" aria-label={say('Trasy', 'Routes', 'Маршрути')}>
          {operators.length > 1 && <div className="gr-segmented lg-filter" role="group" aria-label={say('Trasy operatora', 'Routes of an operator', 'Маршрути оператора')}>
            {[null, ...operators].map(o => <button key={o ?? ''} type="button" className={operator === o ? 'is-active' : ''} aria-pressed={operator === o} onClick={() => pickOperator(o)}><span>{o ?? say('Wszystkie', 'All', 'Усі')}</span></button>)}
          </div>}
          <ul>{shown.map(r => <li key={r.id}><button type="button" className={selected === r.id ? 'is-active' : ''} aria-current={selected === r.id ? 'true' : undefined} onClick={() => setSelected(r.id)}>
            <strong>{day(r.startedAt)}, {time(r.startedAt)}</strong>
            <span className="lg-route-dbm"><i style={{ background: QUALITY_COLOR[signalQuality(r.rats[0] ?? null, r.avgDbm)] }} />{r.avgDbm ?? '—'} dBm</span>
            <span className="lg-route-meta">{[km(r.meters), duration(r.endedAt - r.startedAt), r.plmns.map(operatorOf).join(', ')].filter(Boolean).join(' · ')}</span>
          </button></li>)}</ul>
          <button type="button" className="lg-delete-all" onClick={() => remove('/tracks', say(`Usunąć z konta wszystkie trasy (${routes.length})? Tego nie da się cofnąć.`, `Delete all routes (${routes.length}) from your account? This cannot be undone.`, `Видалити з облікового запису всі маршрути (${routes.length})? Цю дію не можна скасувати.`))}>{say('Usuń wszystkie trasy', 'Delete all routes', 'Видалити всі маршрути')}</button>
        </aside>
        <div className="lg-main">{route ? <RouteDetails key={`${route.id}|${operator ?? ''}`} route={route} theme={theme} operatorFilter={operator} exporter={exporter} onAddStation={onAddStation} /> : <div className="gr-loading"><RefreshCw className="spin" size={20} /></div>}</div>
      </div>}
    </section>
  );
}
