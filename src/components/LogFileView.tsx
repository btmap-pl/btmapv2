import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { MapContainer, useMap } from 'react-leaflet';
import L from 'leaflet';
import { FileUp, RefreshCw } from 'lucide-react';
import type { Theme } from '../types';
import { formatNumber, post } from '../lib/api';
import { countryAt, countryByMcc, networksOf } from '../../shared/countries';
import { decodeLogText, LogFileError, MAX_FILE_BYTES, MAX_FILE_CELLS, parseLogFile, type FileCell, type LogFile } from '../../shared/logFiles';
import { say } from '../lib/i18n';
import { isBreak, metres, operatorColour, operatorOf, type AskedCell, type CellCheck, type CellStation, type TrackDetails, type TrackPoint, type TrackStations } from '../lib/track';
import BaseLayer from './BaseLayer';
import { CellList, type CellFilter, type ListedCell } from './CellList';
import { km, RouteDetails, stationPin, type LoadStations } from './RouteDetails';

export type Opened = { name: string; log: LogFile };
/** Cells compared in one request. */
const BATCH = 500;

const problem = (e: unknown): string => {
  if (!(e instanceof LogFileError)) return say('Nie udało się odczytać pliku.', 'The file could not be read.', 'Не вдалося прочитати файл.');
  switch (e.reason) {
    case 'clf2': return say('To plik CLF w wersji 2. Nie ma w nim położenia komórek, więc nie da się ich porównać z bazą. Wyeksportuj go jako CLF 3, CLF 4 albo .ntm.', 'This is a CLF version 2 file. It does not hold the places of the cells, so they cannot be compared with the database. Export it as CLF 3, CLF 4 or .ntm.', 'Це файл CLF версії 2. У ньому немає розташування сот, тож порівняти їх з базою не можна. Експортуйте його як CLF 3, CLF 4 або .ntm.');
    case 'toomany': return say(`Ten plik ma ${formatNumber(e.count ?? 0)} komórek, a najwięcej można wgrać ${formatNumber(MAX_FILE_CELLS)}. Wyeksportuj mniejszy obszar.`, `This file has ${formatNumber(e.count ?? 0)} cells; the most that can be opened is ${formatNumber(MAX_FILE_CELLS)}. Export a smaller area.`, `У цьому файлі ${formatNumber(e.count ?? 0)} сот, а відкрити можна щонайбільше ${formatNumber(MAX_FILE_CELLS)}. Експортуйте меншу територію.`);
    case 'empty': return say('W tym pliku nie ma żadnej komórki.', 'There are no cells in this file.', 'У цьому файлі немає жодної соти.');
    default: return say('Nie znam układu tego pliku. Obsługiwane są pliki .ntm, .clf oraz .csv z nazwami kolumn.', 'The layout of this file is not known. Files that work: .ntm, .clf, and .csv with column names.', 'Формат цього файлу невідомий. Підтримуються файли .ntm, .clf та .csv із назвами стовпців.');
  }
};

const idOf = (c: FileCell) => `${c.plmn}|${c.key}`;
const askOf = (c: FileCell, operator: string | null): AskedCell => ({ key: c.key, plmn: c.plmn, operator, tac: c.tac, band: c.band, lat: c.lat, lng: c.lng, dbm: c.dbm, n: c.n, azimuth: c.azimuth });

/** Asks the server about the cells, those close to each other together. */
async function compare(cells: FileCell[], operator: string | null, signal: AbortSignal, onProgress?: (share: number) => void): Promise<Map<string, CellCheck>> {
  const square = (c: FileCell) => (c.lat === null || c.lng === null ? -1 : Math.floor(c.lat / 2) * 1000 + Math.floor(c.lng / 3));
  // All readings of one cell go together, so that the rarer ones are recognised.
  const number = (c: FileCell) => c.key.split(':').slice(0, 2).join(':');
  const list = [...cells].sort((a, b) => square(a) - square(b) || number(a).localeCompare(number(b)));
  const checks = new Map<string, CellCheck>();
  for (let i = 0; i < list.length; i += BATCH) {
    const part = list.slice(i, i + BATCH);
    const { items } = await post<{ items: CellCheck[] }>('/cells/check', { cells: part.map(c => askOf(c, operator)) });
    if (signal.aborted) throw new DOMException('', 'AbortError');
    part.forEach((c, j) => checks.set(idOf(c), items[j]));
    onProgress?.(Math.min(1, (i + BATCH) / list.length));
  }
  return checks;
}

/** The cells of the file where it puts them, those of the picked one with its station. */
function PlacesLayer({ cells, focus, colour, onPick }: { cells: ListedCell[]; focus: ListedCell | null; colour: string; onPick: (c: ListedCell) => void }) {
  const map = useMap();
  const fitted = useRef(false);
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  useEffect(() => {
    const places = new Map<string, ListedCell[]>();
    for (const c of cells) if (c.asked.lat !== null) { const key = `${c.asked.lat}|${c.asked.lng}`, list = places.get(key); if (list) list.push(c); else places.set(key, [c]); }
    const group = L.layerGroup().addTo(map);
    for (const list of places.values()) {
      const { lat, lng } = list[0].asked;
      L.circleMarker([lat!, lng!], { radius: 5, color: '#0b0c0e', weight: 1.4, fillColor: colour, fillOpacity: 0.95 }).on('click', () => onPick(list[0])).addTo(group);
    }
    if (!fitted.current && places.size) { fitted.current = true; map.fitBounds(L.latLngBounds([...places.values()].map(l => [l[0].asked.lat!, l[0].asked.lng!] as [number, number])), { padding: [28, 28], maxZoom: 15, animate: false }); }
    return () => { group.remove(); };
  }, [map, cells, colour, onPick]);
  useEffect(() => {
    if (!focus || focus.asked.lat === null) return;
    const at: [number, number] = [focus.asked.lat, focus.asked.lng!], group = L.layerGroup().addTo(map);
    if (focus.station) {
      const s = focus.station, label = document.createElement('span');
      label.textContent = [s.stationId, s.address].filter(Boolean).join(' · ');
      L.polyline([at, [s.lat, s.lng]], { color: colour, weight: 2, interactive: false }).addTo(group);
      L.marker([s.lat, s.lng], { icon: stationPin(colour), keyboard: false }).bindTooltip(label, { direction: 'top', offset: [0, -20] }).addTo(group);
    }
    L.circleMarker(at, { radius: 8, color: '#ffffff', weight: 3, fillColor: colour, fillOpacity: 1, interactive: false }).addTo(group);
    if (!map.getBounds().pad(-0.1).contains(at) || map.getZoom() < 12) map.setView(at, Math.max(13, map.getZoom()), { animate: false });
    return () => { group.remove(); };
  }, [map, focus, colour]);
  return null;
}

/** A list of cells without a drive: where they are and how they compare. */
function FileCells({ file, theme, load }: { file: Opened; theme: Theme; load: LoadStations }) {
  const networks = useMemo(() => {
    const n = new Map<string | null, number>();
    for (const c of file.log.cells) n.set(c.plmn, (n.get(c.plmn) ?? 0) + 1);
    // Networks BTMap covers come first: only those can be compared.
    const covered = (plmn: string | null) => Number(!!plmn && !!countryByMcc(Number(plmn.slice(0, 3))) && operatorOf(plmn) !== plmn);
    return [...n].sort((a, b) => covered(b[0]) - covered(a[0]) || b[1] - a[1]);
  }, [file]);
  const [plmn, setPlmn] = useState<string | null>(networks[0][0]);
  const [operator, setOperator] = useState<string | null>(null);
  const [matched, setMatched] = useState<{ of: string; answer: TrackStations } | null>(null);
  const [failed, setFailed] = useState('');
  const [again, setAgain] = useState(0);
  const [filter, setFilter] = useState<CellFilter>(null);
  const [focus, setFocus] = useState<ListedCell | null>(null);
  const mapBox = useRef<HTMLDivElement>(null);
  const wanted = `${plmn}|${plmn ? '' : operator}`;
  useEffect(() => {
    const abort = new AbortController();
    setFailed('');
    load(plmn, plmn ? null : operator, abort.signal).then(answer => { if (!abort.signal.aborted) setMatched({ of: wanted, answer }); })
      .catch(e => { if ((e as Error).name !== 'AbortError') setFailed((e as Error).message); });
    return () => abort.abort();
  }, [load, plmn, operator, wanted, again]);
  const answer = matched?.of === wanted ? matched.answer : null;
  const cells = useMemo(() => file.log.cells.filter(c => c.plmn === plmn).map((c): ListedCell => {
    const check = answer?.cells?.[c.key]?.check;
    return { id: idOf(c), asked: askOf(c, plmn ? null : operator), dbm: c.dbm, meters: null, label: c.label, check, station: check?.station };
  }), [file, plmn, operator, answer]);
  const shown = useMemo(() => cells.filter(c => !filter || c.check?.status === filter), [cells, filter]);
  const colour = operatorColour(operatorOf(plmn) ?? operator);
  const placed = cells.some(c => c.asked.lat !== null);
  const pick = useCallback((c: ListedCell) => {
    setFocus(old => (old?.id === c.id ? null : c));
    mapBox.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, []);
  const start = cells.find(c => c.asked.lat !== null)?.asked;
  const matchedCount = cells.filter(c => c.station).length;
  return <>
    {(networks.length > 1 || !plmn) && <div className="lg-operators">
      {networks.length > 1 && <div className="gr-segmented lg-filter" role="group" aria-label={say('Sieć', 'Network', 'Мережа')}>
        {networks.map(([p, n]) => <button key={p ?? ''} type="button" className={p === plmn ? 'is-active' : ''} aria-pressed={p === plmn} onClick={() => { setPlmn(p); setFocus(null); setFilter(null); }}>
          <span><i style={{ background: operatorColour(operatorOf(p)) }} />{operatorOf(p) ?? say('sieć nieznana', 'unknown network', 'невідома мережа')} {formatNumber(n)}</span></button>)}
      </div>}
      {!plmn && answer && answer.operators.length > 0 && <>
        <div className="gr-segmented" role="group" aria-label={say('Operator', 'Operator', 'Оператор')}>
          {answer.operators.map(o => <button key={o} type="button" className={o === operator ? 'is-active' : ''} aria-pressed={o === operator} onClick={() => setOperator(o)}><span><i style={{ background: operatorColour(o) }} />{o}</span></button>)}
        </div>
        <p className="lg-muted">{say('Plik nie podaje sieci. Wskaż ją, aby porównać komórki.', 'The file does not name the network. Pick it to compare the cells.', 'Файл не вказує мережу. Виберіть її, щоб порівняти соти.')}</p>
      </>}
    </div>}
    {placed && start && <div className="lg-map" ref={mapBox}>
      <MapContainer key={wanted} center={[start.lat!, start.lng!]} zoom={11} zoomControl preferCanvas scrollWheelZoom>
        <BaseLayer basemap="osm" theme={theme} onError={() => {}} />
        <PlacesLayer cells={shown} focus={focus} colour={colour} onPick={pick} />
      </MapContainer>
    </div>}
    {failed && <div className="gr-notice" role="alert"><span>{failed}</span><button type="button" className="st-btn" onClick={() => setAgain(n => n + 1)}>{say('Spróbuj ponownie', 'Try again', 'Спробувати ще раз')}</button></div>}
    <CellList key={wanted} cells={cells} filter={filter} onFilter={setFilter} focus={focus?.id ?? null} onPick={pick} source={{ kind: 'file', name: file.name }} km={km} onSent={() => {}}
      title={say('Komórki z pliku', 'Cells from the file', 'Соти з файлу')}
      summary={failed ? '' : !answer ? say('Porównuję z bazą…', 'Comparing with the database…', 'Порівнюю з базою…')
        : cells.every(c => c.check?.status === 'none') ? (plmn && operatorOf(plmn) === plmn ? say('Tej sieci nie ma jeszcze w BTMap, więc nie ma z czym porównać komórek.', 'BTMap does not cover this network yet, so there is nothing to compare the cells with.', 'Цієї мережі ще немає в BTMap, тож порівнювати соти немає з чим.') : '')
        : `${say('Stacje znalezione po numerze', 'Stations found by number', 'Станції, знайдені за номером')}: ${formatNumber(matchedCount)} / ${formatNumber(cells.length)}. ${placed ? say('Wybierz komórkę, aby pokazać ją na mapie.', 'Pick a cell to show it on the map.', 'Виберіть соту, щоб показати її на мапі.') : say('Ten plik nie podaje położenia komórek.', 'This file does not give the places of the cells.', 'Цей файл не вказує розташування сот.')}`}
      action={focus && <button type="button" className="st-btn" onClick={() => setFocus(null)}>{say('Usuń wskazanie', 'Clear the pick', 'Скасувати вибір')}</button>} />
  </>;
}

/** A drive from a file, in the form of a route from the app. */
function routeOf(file: Opened): TrackDetails {
  const track = file.log.track as TrackPoint[], signal = track.map(p => p[4]).filter((v): v is number => v !== null);
  let meters = 0;
  for (let i = 1; i < track.length; i++) if (!isBreak(track[i - 1], track[i])) meters += metres(track[i - 1][1], track[i - 1][2], track[i][1], track[i][2]);
  return {
    id: file.name, startedAt: track[0][0], endedAt: track[track.length - 1][0], points: track.length, meters, avgDbm: signal.length ? Math.round(signal.reduce((a, b) => a + b, 0) / signal.length) : null,
    cells: file.log.cells.length, rats: [...new Set(track.map(p => p[3]).filter((r): r is string => !!r))], plmns: [...new Set(track.map(p => p[9]).filter((p): p is string => !!p))], track,
  };
}

/** Opens a log or a cell list of another app instead of a route. The file stays in the browser. */
export function LogFileView({ theme, file, onFile: setFile }: { theme: Theme; file: Opened | null; onFile: (file: Opened) => void }) {
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const open = async (picked: File | undefined) => {
    if (!picked) return;
    setError('');
    if (picked.size > MAX_FILE_BYTES) { setError(say(`Plik może mieć najwyżej ${MAX_FILE_BYTES / 1024 / 1024} MB.`, `A file can have at most ${MAX_FILE_BYTES / 1024 / 1024} MB.`, `Файл може мати щонайбільше ${MAX_FILE_BYTES / 1024 / 1024} МБ.`)); return; }
    setReading(true);
    // A moment for the page to show that it works before a large file keeps it busy.
    await new Promise(done => setTimeout(done, 30));
    try { setFile({ name: picked.name, log: parseLogFile(decodeLogText(await picked.arrayBuffer())) }); } catch (e) { setError(problem(e)); }
    setReading(false);
  };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void open(e.dataTransfer.files[0]); };
  const load = useCallback<LoadStations>(async (plmn, operator, signal) => {
    const cells = file!.log.cells.filter(c => c.plmn === plmn), first = cells.find(c => c.lat !== null);
    const country = plmn ? countryByMcc(Number(plmn.slice(0, 3))) : first ? countryAt(first.lat!, first.lng!) : null;
    setProgress(cells.length > BATCH ? 0 : null);
    try {
      const checks = await compare(cells, operator, signal, share => { if (!signal.aborted) setProgress(p => (p === null ? p : share)); });
      const stations: Record<string, CellStation> = {}, answers: NonNullable<TrackStations['cells']> = {};
      for (const c of cells) { const check = checks.get(idOf(c))!; answers[c.key] = { ...askOf(c, operator), check }; if (check.station) stations[c.key] = check.station; }
      return { country: country?.code ?? null, operators: country ? networksOf(country).map(n => n.name) : [], operator: plmn ? operatorOf(plmn) : operator, networkUnknown: !plmn, stations, cells: answers };
    } finally { if (!signal.aborted) setProgress(null); }
  }, [file]);
  const route = useMemo(() => (file?.log.track ? routeOf(file) : null), [file]);
  const source = useMemo(() => ({ kind: 'file' as const, name: file?.name ?? '' }), [file]);
  // Phones do not know these file types and would not let them be picked, and nothing can be dropped there.
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const chooser = <input ref={input} type="file" accept={touch ? undefined : '.ntm,.clf,.csv,.txt,.tsv'} hidden onChange={e => { void open(e.target.files?.[0]); e.target.value = ''; }} />;
  const notice = error && <div className="gr-notice" role="alert"><span>{error}</span></div>;

  if (!file) return <>
    {notice}
    <div className={`lg-drop${over ? ' is-over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      {chooser}
      {reading ? <RefreshCw className="spin" size={26} aria-hidden="true" /> : <FileUp size={26} aria-hidden="true" />}
      <h2>{reading ? say('Czytam plik…', 'Reading the file…', 'Читаю файл…') : touch ? say('Otwórz plik z komórkami', 'Open a file with cells', 'Відкрийте файл із сотами') : say('Upuść tu plik z komórkami', 'Drop a file with cells here', 'Перетягніть сюди файл із сотами')}</h2>
      <button type="button" className="primary-button" disabled={reading} onClick={() => input.current?.click()}>{say('Wybierz plik', 'Choose a file', 'Вибрати файл')}</button>
      <dl>
        <div><dt>.ntm</dt><dd>{say('NetMonster i BTMap Mobile', 'NetMonster and BTMap Mobile', 'NetMonster і BTMap Mobile')}</dd></div>
        <div><dt>.clf</dt><dd>{say('wersja 3 i 4; bez PCI i kanału, porównujemy sam numer', 'versions 3 and 4; no PCI or channel, only the number is compared', 'версії 3 і 4; без PCI та каналу, порівнюємо лише номер')}</dd></div>
        <div><dt>.csv</dt><dd>{say('Netmonitor, CellMapper, BTMap oraz inne z nazwami kolumn', 'Netmonitor, CellMapper, BTMap, and others with column names', 'Netmonitor, CellMapper, BTMap та інші з назвами стовпців')}</dd></div>
      </dl>
      <p>{say('Plik zostaje w przeglądarce. Do porównania z bazą wysyłamy numery komórek i ich położenie, niczego nie zapisujemy.', 'The file stays in the browser. To compare it we send the cell numbers and their places, and keep nothing.', 'Файл залишається у браузері. Для порівняння надсилаємо номери сот та їхнє розташування і нічого не зберігаємо.')}</p>
    </div>
  </>;
  return <div className="lg-main" onDragOver={e => e.preventDefault()} onDrop={drop}>
    {chooser}{notice}
    <div className="lg-file">
      <div>
        <h2>{file.name}</h2>
        <p>{[file.log.format, `${say('komórki', 'cells', 'соти')}: ${formatNumber(file.log.cells.length)}`,
          file.log.skipped ? `${say('pominięte wiersze bez komórki', 'rows without a cell left out', 'пропущені рядки без соти')}: ${formatNumber(file.log.skipped)}` : '',
          progress !== null ? `${say('porównuję z bazą', 'comparing with the database', 'порівнюю з базою')}: ${Math.round(progress * 100)}%` : ''].filter(Boolean).join(' · ')}</p>
      </div>
      <button type="button" className="st-btn" disabled={reading} onClick={() => input.current?.click()}><FileUp size={15} /><span>{reading ? say('Czytam plik…', 'Reading the file…', 'Читаю файл…') : say('Inny plik', 'Another file', 'Інший файл')}</span></button>
    </div>
    {route ? <RouteDetails key={file.name} route={route} theme={theme} operatorFilter={null} load={load} source={source} /> : <FileCells key={file.name} file={file} theme={theme} load={load} />}
  </div>;
}
