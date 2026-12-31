import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Check, Send } from 'lucide-react';
import { formatNumber, post } from '../lib/api';
import { say } from '../lib/i18n';
import { canSend, describe, QUALITY_COLOR, RAT_NAME, signalQuality, type AskedCell, type CellCheck, type CellDiff, type CellStation, type CellStatus } from '../lib/track';

/** One cell of a route or a file, with its comparison once it is known. */
export interface ListedCell {
  id: string;
  asked: AskedCell;
  dbm: number | null;
  /** Metres driven on it; null for a file without a drive. */
  meters: number | null;
  /** What the file calls it. */
  label?: string;
  check?: CellCheck;
  station?: CellStation;
}

export type CellFilter = CellStatus | null;
const STATUSES: CellStatus[] = ['new', 'missing', 'pci', 'changed', 'known', 'none'];
const statusName = (s: CellStatus) => ({
  new: say('Nowe komórki', 'New cells', 'Нові соти'), missing: say('Nie ma w bazie', 'Not in the database', 'Немає в базі'), pci: say('Inne PCI', 'Different PCI', 'Інший PCI'),
  changed: say('Inny kanał lub TAC', 'Different channel or TAC', 'Інший канал або TAC'), known: say('W bazie', 'In the database', 'У базі'), none: say('Bez numeru', 'Without a number', 'Без номера'),
})[s];
const statusHint = (s: CellStatus) => ({
  new: say('Stacja jest w bazie i ma ten numer eNB lub gNB, ale tej komórki na niej nie ma.', 'The station is in the database with this eNB or gNB number, but this cell is not on it.', 'Станція є в базі з цим номером eNB або gNB, але цієї соти на ній немає.'),
  missing: say('Żadna stacja w bazie nie ma tego numeru. Administracja wskaże stację.', 'No station in the database has this number. The administrators will pick the station.', 'Жодна станція в базі не має цього номера. Станцію вкаже адміністрація.'),
  pci: say('Komórka jest w bazie z innym PCI.', 'The cell is in the database with another PCI.', 'Сота є в базі з іншим PCI.'),
  changed: say('Komórka jest w bazie z innym kanałem, pasmem lub TAC albo bez części danych.', 'The cell is in the database with another channel, band or TAC, or without some of them.', 'Сота є в базі з іншим каналом, діапазоном чи TAC або без частини даних.'),
  known: say('Komórka jest w bazie z tymi samymi danymi.', 'The cell is in the database with the same data.', 'Сота є в базі з тими самими даними.'),
  none: say('Telefon nie podał numeru komórki albo BTMap nie ma tej sieci, więc nie da się jej porównać.', 'The phone did not give the cell number, or BTMap does not cover this network, so it cannot be compared.', 'Телефон не надав номера соти або BTMap не має цієї мережі, тож порівняти її не можна.'),
})[s];
const FIELD: Record<CellDiff['field'], () => string> = {
  cellId: () => 'CID', pci: () => 'PCI', earfcn: () => say('kanał', 'channel', 'канал'), band: () => say('pasmo', 'band', 'діапазон'), tac: () => 'TAC',
};

function StatusCell({ check, sent }: { check?: CellCheck; sent: boolean }) {
  if (!check) return <span className="lg-muted">…</span>;
  const name = check.status === 'new' ? say('Nowa komórka', 'New cell', 'Нова сота') : statusName(check.status);
  return <span className={`lg-status is-${check.status}`} title={statusHint(check.status)}>
    <strong>{check.status === 'known' && <Check size={13} aria-hidden="true" />}{name}</strong>
    {check.diffs?.map(d => <small key={d.field}>{FIELD[d.field]()}: {d.old ? `${d.old} → ${d.new}` : `${say('brak', 'none', 'немає')} → ${d.new}`}</small>)}
    {sent || check.waiting ? <small>{say('zgłoszona, czeka na decyzję', 'sent, waiting for a decision', 'надіслано, очікує рішення')}</small>
      : check.doubt ? <small>{say('rzadszy odczyt tej samej komórki', 'a rarer reading of the same cell', 'рідший показ тієї самої соти')}</small> : null}
  </span>;
}

export function StationName({ station }: { station: CellStation }) {
  return <span className="lg-station">
    <a href={`/btmap?station=${encodeURIComponent(station.id)}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} title={say('Pokaż stację na mapie', 'Show the station on the map', 'Показати станцію на мапі')}>{[station.stationId, station.address].filter(Boolean).join(' · ')}</a>
    {station.host && <em>{say(`maszt ${station.host}`, `${station.host} mast`, `вежа ${station.host}`)}</em>}
    {station.kind !== 'exact' && <em>{say('prawdopodobnie', 'probably', 'імовірно')}</em>}
  </span>;
}

type Column = 'node' | 'band' | 'pci' | 'channel' | 'tac' | 'dbm' | 'meters' | 'status';
const PAGE = 200, BATCH = 200;
type Answer = 'sent' | 'waiting' | 'known' | 'invalid' | 'full';

const matchesFilter = (c: ListedCell, filter: CellFilter) => !filter || c.check?.status === filter;

/** The cells with their comparison: filters, sorting, and a submission for each ticked one. */
export function CellList({ cells, filter, onFilter, title, summary, action, focus, onPick, onLocate, source, onSent, km }: {
  cells: ListedCell[]; filter: CellFilter; onFilter: (f: CellFilter) => void; title: string; summary: string; action?: ReactNode;
  focus: string | null; onPick: (c: ListedCell) => void;
  /** Offers to estimate the place of the cell's station. */
  onLocate?: (c: ListedCell) => (() => void) | null;
  source: { kind: 'route' | 'file'; name: string }; onSent: () => void; km: (m: number) => string;
}) {
  const [sort, setSort] = useState<{ by: Column; down: boolean } | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);
  const counts = useMemo(() => { const n = new Map<CellStatus, number>(); for (const c of cells) if (c.check) n.set(c.check.status, (n.get(c.check.status) ?? 0) + 1); return n; }, [cells]);
  const rows = useMemo(() => {
    const list = cells.filter(c => matchesFilter(c, filter)).map(c => ({ c, d: describe(c.asked.key) }));
    if (!sort) return list;
    const number = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? null : Number(v));
    const value = ({ c, d }: typeof list[number]): string | number | null => ({
      node: () => Number(c.asked.key.split(':')[1]) || null, band: () => number(c.asked.band), pci: () => number(d.pci), channel: () => number(d.channel), tac: () => c.asked.tac,
      dbm: () => c.dbm, meters: () => c.meters, status: () => (c.check ? STATUSES.indexOf(c.check.status) : null),
    })[sort.by]();
    // Cells without the value stay at the end either way.
    return [...list].sort((a, b) => {
      const x = value(a), y = value(b);
      if (x === null || y === null) return Number(x === null) - Number(y === null);
      return (sort.down ? -1 : 1) * (Number(x) - Number(y));
    });
  }, [cells, filter, sort]);
  const free = (c: ListedCell) => canSend(c.check, c.asked) && !sent.has(c.id);
  const sendable = rows.filter(r => free(r.c)), chosen = cells.filter(c => ticked.has(c.id) && free(c));
  const allTicked = sendable.length > 0 && sendable.every(r => ticked.has(r.c.id));
  const has = { tac: cells.some(c => c.asked.tac !== null), dbm: cells.some(c => c.dbm !== null), meters: cells.some(c => c.meters !== null) };
  const total = cells.reduce((s, c) => s + (c.meters ?? 0), 0) || 1;
  const share = (v: number) => (v > 0 && v < 0.01 ? '<1%' : `${Math.round(v * 100)}%`);
  const tick = (ids: string[], on: boolean) => { setResult(null); setTicked(old => { const next = new Set(old); for (const id of ids) if (on) next.add(id); else next.delete(id); return next; }); };

  const send = async () => {
    setBusy(true); setResult(null);
    const answers: Answer[] = [];
    let failure = '';
    try {
      for (let i = 0; i < chosen.length; i += BATCH) {
        const part = chosen.slice(i, i + BATCH);
        const r = await post<{ items: Answer[] }>('/submit/cells', { source, cells: part.map(c => c.asked) });
        answers.push(...r.items);
        const done = part.filter((_, j) => r.items[j] === 'sent' || r.items[j] === 'waiting').map(c => c.id);
        setSent(old => new Set([...old, ...done]));
        tick(part.filter((_, j) => r.items[j] !== 'full').map(c => c.id), false);
      }
    } catch (e) { failure = (e as Error).message; }
    const n = (a: Answer) => answers.filter(x => x === a).length;
    setResult({
      failed: !!failure || !n('sent'),
      text: [
        n('sent') ? say(`Wysłane zgłoszenia: ${n('sent')}. Administracja rozpatrzy każdą komórkę osobno.`, `Submissions sent: ${n('sent')}. The administrators will review each cell on its own.`, `Надіслані заявки: ${n('sent')}. Адміністрація розгляне кожну соту окремо.`) : '',
        n('waiting') ? say(`Już wcześniej zgłoszone: ${n('waiting')}.`, `Sent already before: ${n('waiting')}.`, `Уже надіслані раніше: ${n('waiting')}.`) : '',
        n('known') ? say(`Już są w bazie: ${n('known')}.`, `Already in the database: ${n('known')}.`, `Уже є в базі: ${n('known')}.`) : '',
        n('invalid') ? say(`Pominięte, bo dane są niepełne: ${n('invalid')}.`, `Left out because their data is incomplete: ${n('invalid')}.`, `Пропущено через неповні дані: ${n('invalid')}.`) : '',
        n('full') ? say(`Niewysłane, bo 1000 Twoich komórek czeka już na decyzję: ${n('full')}.`, `Not sent, because 1000 of your cells already wait for a decision: ${n('full')}.`, `Не надіслано, бо 1000 ваших сот уже очікують рішення: ${n('full')}.`) : '',
        failure,
      ].filter(Boolean).join(' '),
    });
    setBusy(false);
    if (n('sent')) onSent();
  };

  const head = (by: Column, name: string, num = false) => <th className={num ? 'is-num' : undefined} aria-sort={sort?.by === by ? (sort.down ? 'descending' : 'ascending') : undefined}>
    {/* First the way that is asked for more often: the largest value, but the statuses in their own order. */}
    <button type="button" onClick={() => setSort(s => (s?.by !== by ? { by, down: by === 'meters' || by === 'dbm' } : s.down === (by === 'meters' || by === 'dbm') ? { by, down: !s.down } : null))}>
      {name}{sort?.by === by && (sort.down ? <ArrowDown size={12} aria-hidden="true" /> : <ArrowUp size={12} aria-hidden="true" />)}
    </button>
  </th>;

  return <section className="lg-card lg-cells">
    <header>
      <div><h2>{title} <span className="lg-muted">{formatNumber(cells.length)}</span></h2><p>{summary}</p></div>
      {action}
    </header>
    {counts.size > 0 && <div className="lg-chips" role="group" aria-label={say('Pokaż komórki', 'Show cells', 'Показати соти')}>
      {[null, ...STATUSES.filter(s => counts.get(s))].map(s => <button key={s ?? ''} type="button" className={filter === s ? 'is-active' : ''} aria-pressed={filter === s} title={s ? statusHint(s) : undefined} onClick={() => { onFilter(s); setLimit(PAGE); }}>
        {s ? statusName(s) : say('Wszystkie', 'All', 'Усі')} <span>{formatNumber(s ? counts.get(s)! : cells.length)}</span>
      </button>)}
    </div>}
    <div className="lg-table-wrap"><table className="lg-table">
      <thead><tr>
        <th className="lg-tick"><input type="checkbox" checked={allTicked} disabled={!sendable.length || busy} ref={el => { if (el) el.indeterminate = !allTicked && sendable.some(r => ticked.has(r.c.id)); }}
          onChange={e => tick(sendable.map(r => r.c.id), e.target.checked)} aria-label={say('Zaznacz wszystkie pokazane', 'Tick all shown', 'Позначити всі показані')} title={say('Zaznacz wszystkie pokazane', 'Tick all shown', 'Позначити всі показані')} /></th>
        {head('node', say('Komórka', 'Cell', 'Сота'))}{head('band', say('Pasmo', 'Band', 'Діапазон'))}{head('pci', 'PCI', true)}{head('channel', say('Kanał', 'Channel', 'Канал'), true)}
        {has.tac && head('tac', 'TAC', true)}{has.dbm && head('dbm', has.meters ? say('Średnio', 'Average', 'Середнє') : 'dBm', true)}{has.meters && head('meters', say('Dystans', 'Distance', 'Відстань'), true)}
        {head('status', say('W bazie BTMap', 'In BTMap', 'У базі BTMap'))}
      </tr></thead>
      <tbody>{rows.slice(0, limit).map(({ c, d }) => {
        const locate = !c.station && c.check && onLocate?.(c);
        return <tr key={c.id} className={focus === c.id ? 'is-active' : ''} onClick={() => onPick(c)}>
          <td className="lg-tick" onClick={e => e.stopPropagation()}>{free(c) && <input type="checkbox" checked={ticked.has(c.id)} disabled={busy} onChange={e => tick([c.id], e.target.checked)} aria-label={`${say('Zaznacz', 'Tick', 'Позначити')} ${d.node}`} />}</td>
          <td><button type="button" aria-pressed={focus === c.id}>{d.node || say('bez numeru', 'no number', 'без номера')}</button>
            {c.station ? <StationName station={c.station} /> : c.label ? <span className="lg-station" title={c.label}><span>{c.label}</span></span> : null}
            {locate && <button type="button" className="lg-locate" onClick={e => { e.stopPropagation(); locate(); }}>{say('Oszacuj położenie', 'Estimate its place')}</button>}
            {/* On phones the last column would be off the screen, so its content stands here. */}
            <div className="lg-status-here"><StatusCell check={c.check} sent={sent.has(c.id)} /></div></td>
          <td>{RAT_NAME[d.rat] ?? d.rat} {c.asked.band}</td><td className="is-num">{d.pci || '—'}</td><td className="is-num">{d.channel || '—'}</td>
          {has.tac && <td className="is-num">{c.asked.tac ?? '—'}</td>}
          {has.dbm && <td className="is-num"><i style={{ background: QUALITY_COLOR[signalQuality(d.rat, c.dbm)] }} />{c.dbm ?? '—'}</td>}
          {has.meters && <td className="is-num">{km(c.meters ?? 0)} <small>{share((c.meters ?? 0) / total)}</small></td>}
          <td><StatusCell check={c.check} sent={sent.has(c.id)} /></td>
        </tr>;
      })}</tbody>
    </table></div>
    {rows.length > limit && <button type="button" className="st-btn lg-more" onClick={() => setLimit(l => l + PAGE)}>{say(`Pokaż kolejne (zostało ${formatNumber(rows.length - limit)})`, `Show more (${formatNumber(rows.length - limit)} left)`, `Показати ще (залишилося ${formatNumber(rows.length - limit)})`)}</button>}
    {(chosen.length > 0 || result) && <footer className="lg-send" aria-live="polite">
      <p className={result?.failed ? 'is-failed' : ''}>{result ? result.text : <>
        <strong>{say('Zaznaczone', 'Ticked', 'Позначено')}: {formatNumber(chosen.length)}</strong> {say('Każda komórka to osobne zgłoszenie do administracji.', 'Each cell is a submission of its own.', 'Кожна сота — окрема заявка до адміністрації.')}
        {chosen.some(c => c.check?.status === 'missing') && ` ${source.kind === 'route' ? say('Do komórek bez stacji dołączamy miejsce najsilniejszego odczytu, zaokrąglone do około 100 m.', 'For cells without a station we add the place of the strongest reading, rounded to about 100 m.', 'До сот без станції додаємо місце найсильнішого сигналу, заокруглене приблизно до 100 м.') : say('Do komórek bez stacji dołączamy miejsce z pliku, zaokrąglone do około 100 m.', 'For cells without a station we add the place from the file, rounded to about 100 m.', 'До сот без станції додаємо місце з файлу, заокруглене приблизно до 100 м.')}`}
      </>}</p>
      <div>
        {chosen.length > 0 && <button type="button" className="st-btn" disabled={busy} onClick={() => tick(chosen.map(c => c.id), false)}>{say('Odznacz', 'Clear', 'Зняти позначки')}</button>}
        {chosen.length > 0 && <button type="button" className="primary-button" disabled={busy} onClick={() => void send()}><Send size={15} />{busy ? say('Wysyłam…', 'Sending…', 'Надсилаю…') : say('Zrób zgłoszenie', 'Submit', 'Створити заявку')}</button>}
        {!chosen.length && result && <button type="button" className="st-btn" onClick={() => setResult(null)}>{say('Zamknij', 'Close', 'Закрити')}</button>}
      </div>
    </footer>}
  </section>;
}
