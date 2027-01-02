import { useEffect, useState } from 'react';
import { Check, ExternalLink, MapPinPlus, X } from 'lucide-react';
import type { Submission, Tower } from '../types';
import { api, formatDate } from '../lib/api';
import { say } from '../lib/i18n';
import { RAT_NAME, type CellCheck, type CellDiff, type CellStation } from '../lib/track';
import { RejectReason } from './RejectReason';
import { PassedOn } from './ModeratorRole';
import type { StationDraft } from '../lib/routeDraft';
import '../logs.css';

/** What the queue keeps about a cell sent from the log analyser (server/cellCheck.ts), compared again when the queue is read. */
interface CellData {
  operator: string; heardIn: string; lat: number | null; lng: number | null;
  cell: { tech: string; band: string; nodeId?: number; cellId?: number; rnc?: number; pci?: number; earfcn?: number; tac?: number; lac?: number; azimuth?: number };
  asked: { key: string; dbm: number | null; n: number };
  source: { kind: 'route' | 'file'; name: string };
  likely: CellStation | null; now: CellCheck; warnings?: string[];
}

const kind = (now: CellCheck) => ({
  new: say('Nowa komórka na znanej stacji', 'New cell on a known station', 'Нова сота на відомій станції'), missing: say('Komórka bez stacji w bazie', 'Cell without a station in the database', 'Сота без станції в базі'),
  pci: say('Zmiana PCI', 'PCI change', 'Зміна PCI'), changed: say('Zmiana danych komórki', 'Change of the cell’s data', 'Зміна даних соти'),
  known: say('Komórka jest już w bazie', 'The cell is already in the database', 'Сота вже є в базі'), none: say('Komórka z logu', 'Cell from a log', 'Сота з логу'),
})[now.status];

const stationName = (s: { stationId?: string | null; address?: string | null }) => [s.stationId, s.address].filter(Boolean).join(' · ') || say('stacja bez adresu', 'station without an address', 'станція без адреси');
const onMap = (id: string) => `/?station=${encodeURIComponent(id)}`;
const distance = (km: number) => (km < 1 ? `${Math.round(km * 100) * 10} m` : `${km.toFixed(1).replace('.', ',')} km`);

/** Stations of the network around the place where the cell was heard. */
function StationPicker({ data, picked, onPick, stamp }: { data: CellData; picked: string | null; onPick: (id: string) => void; stamp: number }) {
  const [near, setNear] = useState<Array<Tower & { distanceKm: number }> | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (data.lat === null || data.lng === null) { setNear([]); return; }
    const abort = new AbortController();
    api<{ items: Array<Tower & { distanceKm: number }> }>(`/towers/nearest?${new URLSearchParams({ lat: String(data.lat), lng: String(data.lng), operators: data.operator, limit: '10', radiusKm: '25' })}`, { signal: abort.signal })
      .then(r => { setNear(r.items); setError(''); }).catch(e => { if ((e as Error).name !== 'AbortError') setError((e as Error).message); });
    return () => abort.abort();
  }, [data.lat, data.lng, data.operator, stamp]);
  if (error) return <p className="form-error">{error}</p>;
  if (!near) return <p className="muted">{say('Szukam stacji w pobliżu…', 'Looking for stations nearby…', 'Шукаю станції поблизу…')}</p>;
  if (!near.length) return <p className="muted">{say(`W promieniu 25 km nie ma stacji sieci ${data.operator}.`, `There are no ${data.operator} stations within 25 km.`, `У радіусі 25 км немає станцій мережі ${data.operator}.`)}</p>;
  const likely = data.likely?.id;
  const list = [...near].sort((a, b) => Number(b.id === likely) - Number(a.id === likely));
  return <fieldset className="cs-picker">
    <legend>{say(`Stacje ${data.operator} od najbliższej`, `${data.operator} stations, nearest first`, `Станції ${data.operator}, від найближчої`)}</legend>
    {list.map(t => <div key={t.id}>
      <label><input type="radio" name={`station-${data.asked.key}`} checked={picked === t.id} onChange={() => onPick(t.id)} />
        <span>{stationName(t)}{t.id === likely && <em>{say('prawdopodobnie ta', 'probably this one', 'імовірно ця')}</em>}</span><small>{distance(t.distanceKm)}</small></label>
      <a href={onMap(t.id)} target="_blank" rel="noreferrer" aria-label={say('Pokaż stację na mapie', 'Show the station on the map', 'Показати станцію на мапі')} title={say('Pokaż stację na mapie', 'Show the station on the map', 'Показати станцію на мапі')}><ExternalLink size={14} /></a>
    </div>)}
  </fieldset>;
}

/** One cell from a route or a file, waiting for a decision. */
export function CellSubmission({ item, busy, saving, stamp, onDecide, onAddStation }: {
  item: Submission; busy: boolean; saving: boolean; /** Changes when stations change. */ stamp: number;
  onDecide: (action: 'APPROVE' | 'REJECT', more?: { towerId?: string; reason?: string }) => void; onAddStation?: (draft: StationDraft) => void;
}) {
  const data = item.data as CellData, { cell, now } = data;
  const [open, setOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const station = now.station?.kind === 'exact' ? now.station : null;
  const rat = data.asked.key.split(':')[0], node = cell.nodeId ?? cell.rnc;
  const nodeWord = rat === 'NR' ? 'gNB' : rat === 'LTE' ? 'eNB' : 'RNC';
  const title = [`${RAT_NAME[rat] ?? rat} ${cell.band ?? ''}`.trim(), node !== undefined ? `${nodeWord} ${node}` : '', cell.cellId !== undefined ? `CID ${cell.cellId}` : ''].filter(Boolean).join(' · ');
  const old = new Map((now.diffs ?? []).map((d): [CellDiff['field'], string] => [d.field, d.old]));
  // The database's column only makes sense for a cell that is there.
  const compared = ['pci', 'changed', 'known'].includes(now.status);
  const area = rat === 'NR' || rat === 'LTE' ? 'TAC' : 'LAC';
  const values = ([
    ['cellId', 'CID', compared && old.has('cellId') ? cell.cellId : undefined], ['band', say('Pasmo', 'Band', 'Діапазон'), cell.band || undefined], ['pci', rat === 'WCDMA' ? 'PSC' : rat === 'GSM' ? 'BSIC' : 'PCI', cell.pci],
    ['earfcn', say('Kanał', 'Channel', 'Канал'), cell.earfcn], ['tac', area, cell.tac ?? cell.lac], ['azimuth', say('Azymut', 'Azimuth', 'Азимут'), compared || cell.azimuth === undefined ? undefined : `${cell.azimuth}°`],
  ] as Array<[string, string, string | number | undefined]>).filter(v => v[2] !== undefined);
  const missing = !station && now.status !== 'known';
  return <article className="moderation-item cs-item">
    <div className="section-label"><span>{kind(now)}</span><span>{formatDate(item.createdAt)}</span></div>
    <h2>{title}</h2>
    <PassedOn from={item.passedOn} />
    <p>{item.userNick} · {data.heardIn === data.operator ? data.operator : `${data.operator} (${say('słyszana w sieci', 'heard in the network', 'виявлена в мережі')} ${data.heardIn})`} · {data.source.kind === 'file' ? say('plik', 'file', 'файл') : say('trasa', 'route', 'маршрут')} {data.source.name}</p>
    {station && <p>{say('Stacja', 'Station', 'Станція')}: <a href={onMap(station.id)} target="_blank" rel="noreferrer">{stationName(station)}</a></p>}
    {compared ? <table className="cs-values">
      <thead><tr><th /><th>{say('W bazie', 'In the database', 'У базі')}</th><th>{say('Z logu', 'From the log', 'З логу')}</th></tr></thead>
      <tbody>{values.map(([field, label, value]) => {
        const differs = old.has(field as CellDiff['field']);
        return <tr key={field} className={differs ? 'is-changed' : ''}><th>{label}</th><td>{differs ? old.get(field as CellDiff['field']) || say('brak', 'none', 'немає') : value}</td><td>{value}</td></tr>;
      })}</tbody>
    </table> : <dl className="cs-line">{values.map(([field, label, value]) => <div key={field}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {(data.asked.dbm !== null || (missing && data.lat !== null)) && <p>{[
      data.asked.dbm !== null ? `${say('Najsilniejszy odczyt', 'Strongest reading', 'Найсильніший сигнал')}: ${data.asked.dbm} dBm` : '',
      missing && data.lat !== null ? `${say('Miejsce, z dokładnością do 100 m', 'Place, to about 100 m', 'Місце, з точністю до 100 м')}: ${data.lat}, ${data.lng}` : '',
    ].filter(Boolean).join(' · ')}</p>}
    {!!data.warnings?.length && <ul className="cs-warnings">{data.warnings.map(w => <li key={w}>{w}</li>)}</ul>}
    {missing && (open ? <StationPicker data={data} picked={picked} onPick={setPicked} stamp={stamp} />
      : <p className="muted">{say('Żadna stacja nie ma tego numeru. Wskaż stację albo dodaj nową.', 'No station has this number. Pick the station or add a new one.', 'Жодна станція не має цього номера. Вкажіть станцію або додайте нову.')}</p>)}
    {rejecting ? <RejectReason busy={saving} onCancel={() => setRejecting(false)} onReject={reason => onDecide('REJECT', { reason })} /> : <div className="moderation-actions">
      <button className="secondary-button" disabled={busy} onClick={() => setRejecting(true)}><X size={16} />{say('Odrzuć', 'Reject', 'Відхилити')}</button>
      {missing && onAddStation && data.lat !== null && data.lng !== null && <button className="secondary-button" disabled={busy} onClick={() => { setOpen(true); onAddStation({ lat: data.lat!, lng: data.lng!, operator: data.operator, notes: '' }); }}><MapPinPlus size={16} />{say('Nowa stacja', 'New station', 'Нова станція')}</button>}
      {missing && !open
        ? <button className="primary-button" disabled={busy} onClick={() => setOpen(true)}>{say('Wskaż stację', 'Pick the station', 'Вказати станцію')}</button>
        : <button className="primary-button" disabled={busy || (missing && !picked)} onClick={() => onDecide('APPROVE', missing && picked ? { towerId: picked } : undefined)}><Check size={16} />{saving ? say('Zapisuję…', 'Saving…', 'Зберігаю…') : now.status === 'known' ? say('Zamknij jako zatwierdzone', 'Close as approved', 'Закрити як схвалене') : missing || now.status === 'new' ? say('Dodaj komórkę do stacji', 'Add the cell to the station', 'Додати соту до станції') : say('Zapisz zmianę', 'Save the change', 'Зберегти зміну')}</button>}
    </div>}
  </article>;
}
