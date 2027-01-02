import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Lock, RefreshCw, Route, Trash2 } from 'lucide-react';
import type { Theme, User } from '../types';
import { api, del } from '../lib/api';
import { say, useI18n } from '../lib/i18n';
import { operatorOf, QUALITY_COLOR, signalQuality, trackCsv, type TrackDetails, type TrackStations, type TrackSummary } from '../lib/track';
import { LogFileView, type Opened } from './LogFileView';
import { duration, km, LOCALE, RouteDetails, type LoadStations } from './RouteDetails';
import type { StationDraft } from '../lib/routeDraft';
import '../logs.css';

/** The user's own routes sent from the app, which nobody else can open, or a file with cells from any app. */
export function LogsView({ user, theme, onSignIn, onAddStation }: { onAddStation: (draft: StationDraft) => void; user: User | null; theme: Theme; onSignIn: () => void }) {
  const { lang } = useI18n();
  const [routes, setRoutes] = useState<TrackSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [route, setRoute] = useState<TrackDetails | null>(null);
  const [error, setError] = useState('');
  const [operator, setOperator] = useState<string | null>(null);
  const exporter = useRef<(() => string) | null>(null);
  const [mode, setMode] = useState<'routes' | 'file'>('routes');
  // Kept here, so that a look at the routes does not close the file.
  const [file, setFile] = useState<Opened | null>(null);
  const id = route?.id;
  const loadStations = useCallback<LoadStations>((plmn, operator, signal) => api<TrackStations>(`/tracks/${encodeURIComponent(id ?? '')}/stations?${new URLSearchParams({ ...(plmn ? { plmn } : {}), ...(operator ? { operator } : {}) })}`, { signal }), [id]);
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
          <p className="gr-meta"><Lock size={14} aria-hidden="true" /><span>{mode === 'file' ? say('Plik z innej aplikacji. Widzisz go tylko Ty.', 'A file from another app. Only you can see it.', 'Файл з іншого застосунку. Його бачите лише ви.') : say('Twoje trasy z aplikacji. Widzisz je tylko Ty.', 'Your routes from the app. Only you can see them.', 'Ваші маршрути із застосунку. Їх бачите лише ви.')}</span></p>
        </div>
        {user && mode === 'routes' && <div className="gr-actions">
          {route && <button type="button" className="st-btn" onClick={download}><ArrowDownToLine size={15} /><span>CSV</span></button>}
          {route && <button type="button" className="st-btn" onClick={() => remove(`/tracks/${route.id}`, say('Usunąć tę trasę z konta? Tego nie da się cofnąć.', 'Delete this route from your account? This cannot be undone.', 'Видалити цей маршрут з облікового запису? Цю дію не можна скасувати.'))}><Trash2 size={15} /><span>{say('Usuń trasę', 'Delete route', 'Видалити маршрут')}</span></button>}
          <button type="button" className="gr-icon-btn" onClick={load} aria-label={say('Odśwież', 'Refresh', 'Оновити')} title={say('Odśwież', 'Refresh', 'Оновити')}><RefreshCw size={16} /></button>
        </div>}
      </header>
      {user && <div className="gr-segmented lg-mode" role="group" aria-label={say('Co pokazać', 'What to show', 'Що показати')}>
        {(['routes', 'file'] as const).map(m => <button key={m} type="button" className={mode === m ? 'is-active' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}><span>{m === 'routes' ? say('Moje trasy', 'My routes', 'Мої маршрути') : say('Plik z komórkami', 'File with cells', 'Файл із сотами')}</span></button>)}
      </div>}
      {error && mode === 'routes' && <div className="gr-notice" role="alert"><span>{error}</span></div>}
      {!user ? <div className="lg-empty">
        <Route size={30} aria-hidden="true" />
        <h2>{say('Zaloguj się, aby zobaczyć swoje trasy', 'Sign in to see your routes', 'Увійдіть, щоб побачити свої маршрути')}</h2>
        {steps}
        <p>{say('Po zalogowaniu możesz też otworzyć plik .ntm, .clf albo .csv z innej aplikacji i porównać komórki z bazą.', 'Once signed in, you can also open a .ntm, .clf or .csv file from another app and compare its cells with the database.', 'Після входу можна також відкрити файл .ntm, .clf або .csv з іншого застосунку й порівняти соти з базою.')}</p>
        <button type="button" className="primary-button" onClick={onSignIn}>{say('Zaloguj się', 'Sign in', 'Увійти')}</button>
      </div> : mode === 'file' ? <LogFileView theme={theme} file={file} onFile={setFile} /> : !routes ? !error && <div className="gr-loading"><RefreshCw className="spin" size={20} /></div> : !routes.length ? <div className="lg-empty">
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
        <div className="lg-main">{route ? <RouteDetails key={`${route.id}|${operator ?? ''}`} route={route} theme={theme} operatorFilter={operator} exporter={exporter} onAddStation={onAddStation} load={loadStations} source={{ kind: 'route', name: `${day(route.startedAt)}, ${time(route.startedAt)}` }} /> : <div className="gr-loading"><RefreshCw className="spin" size={20} /></div>}</div>
      </div>}
    </section>
  );
}
