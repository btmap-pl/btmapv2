import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import type { User } from '../types';
import { api, formatNumber, post } from '../lib/api';
import { say, useI18n } from '../lib/i18n';
import { Avatar, UserLink } from './Avatar';

interface Ranking {
  period: 'month' | 'all'; month: string;
  routes: Array<{ nick: string; avatar: string | null; meters: number; routes: number; points: number }>;
  coverage: Array<{ nick: string; avatar: string | null; samples: number }>;
  stations: Array<{ nick: string; avatar: string | null; stations: number }>;
}

/** Who records the most routes and coverage measurements, and who adds the most stations. */
export function ContributorsView({ user, onUserChange, onSignIn }: { user: User | null; onUserChange: (u: User) => void; onSignIn: () => void }) {
  const { lang } = useI18n();
  const [period, setPeriod] = useState<'month' | 'all'>('month');
  const [data, setData] = useState<Ranking | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => {
    setError('');
    api<Ranking>(`/contributors?period=${period}`).then(setData).catch(e => setError((e as Error).message));
  }, [period]);
  useEffect(load, [load, user?.inRanking]);
  const toggle = async () => {
    if (!user) return onSignIn();
    setSaving(true); setError('');
    try { onUserChange(await post<User>('/my/ranking', { enabled: !user.inRanking })); } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };
  const one = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });
  const list = (title: string, subtitle: string, empty: string, rows: Array<{ nick: string; avatar?: string | null; value: number; label: string; note?: string }>): ReactNode => {
    const max = Math.max(...rows.map(r => r.value), 1);
    return <article className="gr-card st-card">
      <header className="st-card-head"><div><h2>{title}</h2><p>{subtitle}</p></div></header>
      {rows.length ? <ol className="ct-list">{rows.map((r, i) => <li key={r.nick} className={user?.nick === r.nick ? 'is-me' : ''}>
        <span className="ct-place">{i + 1}</span>
        <UserLink nick={r.nick} className="ct-user"><Avatar nick={r.nick} src={r.avatar} className="avatar ct-avatar" /><span className="ct-nick">{r.nick}</span></UserLink>
        <span className="ct-value">{r.label}{r.note && <small>{r.note}</small>}</span>
        <span className="ct-track" aria-hidden="true"><span style={{ width: `${(r.value / max) * 100}%` }} /></span>
      </li>)}</ol> : <p className="ct-empty">{empty}</p>}
    </article>;
  };
  const month = data ? new Date(`${data.month}-15`).toLocaleDateString(lang === 'pl' ? 'pl-PL' : lang === 'uk' ? 'uk-UA' : 'en-GB', { month: 'long', year: 'numeric' }) : '';
  return (
    <section className="gr-view st-view">
      <header className="gr-header">
        <div className="gr-heading">
          <h1>{say('Najaktywniejsi', 'Top contributors', 'Найактивніші')}</h1>
          <p className="gr-meta"><span>{period === 'month' ? month : say('Od początku BTMap', 'Since BTMap began', 'Від початку BTMap')}</span></p>
        </div>
        <div className="gr-actions">
          <div className="gr-segmented" role="group" aria-label={say('Okres', 'Period', 'Період')}>
            {([['month', say('Ten miesiąc', 'This month', 'Цей місяць')], ['all', say('Od początku', 'All time', 'За весь час')]] as const).map(([v, label]) => <button key={v} type="button" className={period === v ? 'is-active' : ''} aria-pressed={period === v} onClick={() => setPeriod(v)}><span>{label}</span></button>)}
          </div>
        </div>
      </header>
      <div className="ct-join">
        <p>{user?.inRanking
          ? say('Jesteś w rankingu. Twój nick, liczba pomiarów i kilometry tras są widoczne dla wszystkich.', 'You are in the ranking. Your nick, number of measurements and route kilometres are visible to everyone.', 'Ви в рейтингу. Ваш нік, кількість вимірювань і кілометри маршрутів видно всім.')
          : say('Trasy i pomiary liczą się tylko osobom, które same dołączyły. Pokazujemy nick i liczby, nigdy miejsca.', 'Routes and measurements count only for people who joined. We show the nick and the numbers, never places.', 'Маршрути й вимірювання рахуються лише тим, хто приєднався сам. Показуємо нік і числа, ніколи не місця.')}</p>
        <button type="button" className={user?.inRanking ? 'secondary-button' : 'primary-button'} disabled={saving} onClick={toggle}>{user?.inRanking ? say('Ukryj mnie', 'Hide me', 'Сховати мене') : say('Dołącz do rankingu', 'Join the ranking', 'Приєднатися до рейтингу')}</button>
      </div>
      {error && <div className="gr-notice" role="alert"><span>{error}</span></div>}
      {!data ? !error && <div className="gr-loading"><RefreshCw className="spin" size={20} /></div> : <div className="ct-grid">
        {list(say('Zbieracze logów', 'Log collectors', 'Збирачі журналів'), say('Kilometry tras wysłanych z aplikacji', 'Kilometres of routes sent from the app', 'Кілометри маршрутів, надісланих із застосунку'),
          say('Nikt jeszcze nie wysłał trasy w tym okresie.', 'No one has sent a route in this period yet.', 'За цей період ще ніхто не надіслав маршруту.'),
          data.routes.map(r => ({ nick: r.nick, avatar: r.avatar, value: r.meters, label: `${one.format(r.meters / 1000)} km`, note: say(`trasy: ${formatNumber(r.routes)}`, `routes: ${formatNumber(r.routes)}`, `маршрути: ${formatNumber(r.routes)}`) })))}
        {list(say('Pomiary zasięgu', 'Coverage measurements', 'Вимірювання покриття'), say('Odczyty sygnału dodane do mapy zasięgu', 'Signal readings added to the coverage map', 'Показники сигналу, додані до мапи покриття'),
          say('Nikt jeszcze nie dołączył z pomiarami w tym okresie.', 'No one has joined with measurements in this period yet.', 'За цей період ще ніхто не приєднався з вимірюваннями.'),
          data.coverage.map(r => ({ nick: r.nick, avatar: r.avatar, value: r.samples, label: formatNumber(r.samples) })))}
        {list(say('Dodane stacje', 'Stations added', 'Додані станції'), say('Zatwierdzone stacje w bazie BTMap', 'Approved stations in the BTMap database', 'Схвалені станції в базі BTMap'),
          say('W tym okresie nie dodano stacji.', 'No stations were added in this period.', 'За цей період станцій не додано.'),
          data.stations.map(r => ({ nick: r.nick, avatar: r.avatar, value: r.stations, label: formatNumber(r.stations) })))}
      </div>}
    </section>
  );
}
