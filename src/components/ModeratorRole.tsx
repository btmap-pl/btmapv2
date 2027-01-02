import { useCallback, useEffect, useState } from 'react';
import { Check, RotateCcw, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import { MODERATOR_RULES as RULES, type ModDecision, type Standing } from '../../shared/moderation';
import { api, formatNumber, post } from '../lib/api';
import { say, useI18n } from '../lib/i18n';
import { setFormLang, tp } from '../lib/formI18n';
import { modError, reasonOf } from '../lib/moderation';
import { dayAndTime } from '../lib/when';
import '../moderation.css';

const DAY = 86_400_000;
/** "4 miesięcy", "3 tygodni", "5 dni": after "od" in Polish, after "for" in English. */
function span(days: number): string {
  const [n, unit] = days < 14 ? [Math.max(0, days), 'd'] : days < 61 ? [Math.floor(days / 7), 'w'] : [Math.floor(days / 30.44), 'm'];
  const words = {
    d: tp(n, ['dnia', 'dni', 'dni'], ['day', 'days'], ['день', 'дні', 'днів']), w: tp(n, ['tygodnia', 'tygodni', 'tygodni'], ['week', 'weeks'], ['тиждень', 'тижні', 'тижнів']),
    m: tp(n, ['miesiąca', 'miesięcy', 'miesięcy'], ['month', 'months'], ['місяць', 'місяці', 'місяців']),
  }[unit as 'd' | 'w' | 'm'];
  return `${formatNumber(n)} ${words}`;
}

const since = (iso: string) => {
  const days = Math.floor((Date.now() - Date.parse(iso)) / DAY);
  return days < 1 ? say('Moderator od dziś', 'Moderator since today', 'Модератор від сьогодні') : say(`Moderator od ${span(days)}`, `Moderator for ${span(days)}`, `Модератор уже ${span(days)}`);
};

/** The three conditions for the role, with how somebody stands against them. */
function Conditions({ of }: { of: Standing }) {
  const rows: Array<[boolean, string]> = [
    [of.meets.points, of.meets.points
      ? `${formatNumber(of.points)} ${tp(of.points, ['punkt', 'punkty', 'punktów'], ['point', 'points'], ['бал', 'бали', 'балів'])} ${say('za stacje, komórki i zdjęcia', 'for stations, cells and photos', 'за станції, соти та фото')}`
      : say(`${formatNumber(of.points)} z ${formatNumber(RULES.points)} punktów za przyjęte stacje, komórki i zdjęcia`, `${formatNumber(of.points)} of ${formatNumber(RULES.points)} points for accepted stations, cells and photos`, `${formatNumber(of.points)} з ${formatNumber(RULES.points)} балів за прийняті станції, соти та фото`)],
    [of.meets.account, say(`Konto od ${span(of.accountDays)}, trzeba ${RULES.accountDays} dni`, `Account open for ${span(of.accountDays)}, ${RULES.accountDays} days needed`, `Обліковому запису ${span(of.accountDays)}, потрібно ${RULES.accountDays} днів`)],
    [of.meets.rejected, say(`Odrzucone ${formatNumber(of.rejected)} z ${formatNumber(of.decided)} zgłoszeń, może być najwyżej 10%`, `${formatNumber(of.rejected)} of ${formatNumber(of.decided)} submissions rejected, at most 10% allowed`, `Відхилено ${formatNumber(of.rejected)} з ${formatNumber(of.decided)} заявок, можна не більше 10%`)],
  ];
  return <ul className="md-checks">{rows.map(([ok, text]) => <li key={text} className={ok ? '' : 'is-missing'}>{ok ? <Check size={15} /> : <X size={15} />}{text}</li>)}</ul>;
}

type Mine = Standing & { request: { status: 'PENDING' | 'REFUSED'; askAgain?: string } | null; can: boolean };
/** In the profile: what the role needs and the request for it. It is never given by itself. */
export function AskForRole() {
  const { lang } = useI18n();
  setFormLang(lang);
  const [mine, setMine] = useState<Mine | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { api<Mine>('/my/moderator').then(setMine).catch(() => { /* the rest of the profile works without it */ }); }, []);
  if (!mine) return null;
  const ask = async () => { setBusy(true); setError(''); try { setMine(await post<Mine>('/my/moderator', {})); } catch (e) { setError(modError(e)); } finally { setBusy(false); } };
  return <details className="md-ask" open={mine.can || mine.request?.status === 'PENDING'}>
    <summary><ShieldCheck size={16} />{say('Rola moderatora', 'Moderator role', 'Роль модератора')}</summary>
    <p>{say('Moderator pomaga sprawdzać nowe stacje, komórki, zdjęcia i komentarze innych osób. Rolę nadaje administrator.', 'A moderator helps to check new stations, cells, photos and comments of other people. The administrator grants the role.', 'Модератор допомагає перевіряти нові станції, соти, фото та коментарі інших людей. Роль надає адміністратор.')}</p>
    <Conditions of={mine} />
    {mine.request?.status === 'PENDING' ? <p role="status"><strong>{say('Prośba czeka na decyzję administratora.', 'Your request waits for the administrator’s decision.', 'Запит очікує на рішення адміністратора.')}</strong></p>
      : mine.request?.status === 'REFUSED' && mine.request.askAgain ? <p>{say(`Administrator odmówił. Możesz poprosić ponownie ${dayAndTime(mine.request.askAgain)}.`, `The administrator refused. You can ask again on ${dayAndTime(mine.request.askAgain)}.`, `Адміністратор відмовив. Ви можете попросити знову ${dayAndTime(mine.request.askAgain)}.`)}</p>
      : mine.can && <button type="button" className="primary-button full-width" disabled={busy} onClick={() => void ask()}>{say('Poproś o rolę', 'Ask for the role', 'Попросити роль')}</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </details>;
}

interface Team {
  requests: Array<Standing & { id: string; nick: string; createdAt: string }>;
  team: Array<{ id: string; nick: string; since: string | null; suspended: string | null; decisions: number; takenBack: number }>;
  decisions: Array<ModDecision & { by: string; sameAuthor?: number; waiting: boolean }>;
}
const DONE = (d: ModDecision) => {
  const what = d.stationId && d.kind !== 'cell' ? d.stationId : d.title || d.stationId;
  const names = {
    APPROVE: { station: say('Zatwierdzona stacja', 'Approved station', 'Схвалена станція'), cell: say('Zatwierdzona komórka', 'Approved cell', 'Схвалена сота'), photo: say('Zatwierdzone zdjęcie', 'Approved photo', 'Схвалене фото'), comment: say('Zatwierdzony komentarz', 'Approved comment', 'Схвалений коментар') },
    REJECT: { station: say('Odrzucona stacja', 'Rejected station', 'Відхилена станція'), cell: say('Odrzucona komórka', 'Rejected cell', 'Відхилена сота'), photo: say('Odrzucone zdjęcie', 'Rejected photo', 'Відхилене фото'), comment: say('Odrzucony komentarz', 'Rejected comment', 'Відхилений коментар') },
    FORWARD: { station: say('Przekazana stacja', 'Station passed on', 'Передана станція'), cell: say('Przekazana komórka', 'Cell passed on', 'Передана сота'), photo: say('Przekazane zdjęcie', 'Photo passed on', 'Передане фото'), comment: say('Przekazany komentarz', 'Comment passed on', 'Переданий коментар') },
  };
  return `${names[d.action][d.kind]}${what ? ` ${what}` : ''}`;
};

/** The administrator's tab: who asks for the role, who has it and what they have decided. */
export function ModeratorsTab({ onUpdate }: { /** The queue, the map or the requests have changed. */ onUpdate: () => void }) {
  const { lang } = useI18n();
  setFormLang(lang);
  const [data, setData] = useState<Team | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [back, setBack] = useState(''), [why, setWhy] = useState(''), [limit, setLimit] = useState(20);
  const load = useCallback(() => api<Team>('/admin/moderators').then(setData).catch(e => setError((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);
  const run = async (work: () => Promise<string | void>) => { setBusy(true); setError(''); setNotice(''); try { setNotice((await work()) ?? ''); onUpdate(); } catch (e) { setError(modError(e)); } finally { await load(); setBusy(false); } };
  const answer = (id: string, nick: string, grant: boolean) => run(async () => { await post(`/admin/moderator-requests/${id}`, { grant }); return grant ? say(`${nick}: rola nadana`, `${nick}: role granted`, `${nick}: роль надано`) : say(`${nick}: odmowa wysłana`, `${nick}: refused`, `${nick}: відмовлено`); });
  const change = (id: string, action: 'suspend' | 'restore' | 'remove') => run(async () => { await post(`/admin/moderators/${id}`, { action }); });
  const takeBack = (d: Team['decisions'][number]) => run(async () => {
    const r = await post<{ suspended: boolean }>(`/admin/moderator-decisions/${d.id}/take-back`, { why: why.trim() });
    setBack(''); setWhy('');
    return r.suspended ? say(`${d.by}: trzy cofnięte decyzje, rola jest zawieszona`, `${d.by}: three decisions taken back, the role is suspended`, `${d.by}: три скасовані рішення, роль призупинено`) : say('Decyzja cofnięta. Zgłoszenie czeka w zakładce Zgłoszenia', 'Decision taken back. The submission waits in the Submissions tab', 'Рішення скасовано. Заявка очікує на вкладці заявок');
  });
  if (!data) return error ? <p className="form-error" role="alert">{error}</p> : <p className="muted">{say('Wczytywanie…', 'Loading…', 'Завантаження…')}</p>;
  return <div className="md-team">
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice" role="status"><Check size={14} />{notice}</p>}
    <h2 className="admin-subheading md-first">{say('Prośby o rolę', 'Requests for the role', 'Запити на роль')}</h2>
    {data.requests.length ? <div className="admin-list">{data.requests.map(r => <div className="admin-row md-row" key={r.id}>
      <div className="admin-row-main"><strong>{r.nick}</strong><Conditions of={r} /></div>
      <button className="secondary-button" disabled={busy} onClick={() => void answer(r.id, r.nick, false)}><X size={14} />{say('Odmów', 'Refuse', 'Відмовити')}</button>
      <button className="primary-button" disabled={busy} onClick={() => void answer(r.id, r.nick, true)}><Check size={14} />{say('Nadaj rolę', 'Grant the role', 'Надати роль')}</button>
    </div>)}</div> : <p className="muted">{say('Nikt teraz nie prosi o rolę.', 'Nobody is asking for the role now.', 'Зараз ніхто не просить роль.')}</p>}

    <h2 className="admin-subheading">{say('Moderatorzy', 'Moderators', 'Модератори')}</h2>
    {data.team.length ? <div className="admin-list">{data.team.map(m => <div className="admin-row md-row" key={m.id}>
      <div className="admin-row-main"><strong>{m.nick}</strong>
        {m.since && <small>{since(m.since)}</small>}
        <p>{say(`${formatNumber(m.decisions)} ${tp(m.decisions, ['decyzja', 'decyzje', 'decyzji'], ['', ''], ['', '', ''])} w 30 dni, cofnięte ${m.takenBack} z ${RULES.takenBackMax}`, `${formatNumber(m.decisions)} ${m.decisions === 1 ? 'decision' : 'decisions'} in 30 days, ${m.takenBack} of ${RULES.takenBackMax} taken back`, `Рішень за 30 днів: ${formatNumber(m.decisions)}, скасовано ${m.takenBack} з ${RULES.takenBackMax}`)}</p></div>
      {m.suspended && <span className="md-result is-back">{m.suspended === 'TAKEN_BACK' ? say('Zawieszony po trzech cofniętych decyzjach', 'Suspended after three decisions taken back', 'Призупинено після трьох скасованих рішень') : say('Zawieszony', 'Suspended', 'Призупинено')}</span>}
      <button className="secondary-button" disabled={busy} onClick={() => void change(m.id, m.suspended ? 'restore' : 'suspend')}>{m.suspended ? say('Przywróć', 'Restore', 'Відновити') : say('Zawieś', 'Suspend', 'Призупинити')}</button>
      <button className="secondary-button" disabled={busy} onClick={() => window.confirm(say(`Odebrać rolę moderatora: ${m.nick}?`, `Take the moderator role away from ${m.nick}?`, `Забрати роль модератора в ${m.nick}?`)) && void change(m.id, 'remove')}>{say('Odbierz rolę', 'Take the role away', 'Забрати роль')}</button>
    </div>)}</div> : <p className="muted">{say('Nie ma jeszcze moderatorów.', 'There are no moderators yet.', 'Модераторів ще немає.')}</p>}

    <h2 className="admin-subheading">{say('Ostatnie decyzje moderatorów', 'Latest decisions of moderators', 'Останні рішення модераторів')}</h2>
    {data.decisions.length ? <div className="admin-list">{data.decisions.slice(0, limit).map(d => {
      const reason = reasonOf(d.reasonCode, d.reason);
      return <div className="admin-row md-row" key={d.id}>
        <div className="admin-row-main"><strong>{DONE(d)}</strong><small>{say('Decyzja', 'Decision', 'Рішення')}: {d.by}. {say('Autor', 'Author', 'Автор')}: {d.author}. {dayAndTime(d.createdAt)}</small>{reason && <p>{reason}</p>}
          {d.sameAuthor && <small className="md-flag"><TriangleAlert size={14} />{say(`${d.sameAuthor} z 10 ostatnich decyzji dotyczy tej samej osoby`, `${d.sameAuthor} of the last 10 decisions concern the same person`, `${d.sameAuthor} з 10 останніх рішень стосуються однієї особи`)}</small>}</div>
        {d.takenBack ? <span className="md-result is-back">{d.waiting ? say('Cofnięta, czeka na ciebie', 'Taken back, waiting for you', 'Скасовано, очікує на вас') : say('Cofnięta', 'Taken back', 'Скасовано')}</span>
          : d.action === 'FORWARD' ? <span className="md-result">{d.waiting ? say('Czeka na ciebie', 'Waiting for you', 'Очікує на вас') : say('Rozpatrzona przez ciebie', 'Decided by you', 'Розглянуто вами')}</span>
          : back !== d.id && <button className="secondary-button" disabled={busy} onClick={() => { setBack(d.id); setWhy(''); }}><RotateCcw size={14} />{say('Cofnij', 'Take back', 'Скасувати')}</button>}
        {back === d.id && <form className="md-back" onSubmit={e => { e.preventDefault(); void takeBack(d); }}>
          <input autoFocus maxLength={RULES.textMax} value={why} onChange={e => setWhy(e.target.value)} placeholder={say('Powód dla moderatora (można pominąć)', 'Reason for the moderator (optional)', 'Причина для модератора (необов’язково)')} aria-label={say('Powód dla moderatora', 'Reason for the moderator', 'Причина для модератора')} />
          <button type="button" className="secondary-button" disabled={busy} onClick={() => setBack('')}>{say('Anuluj', 'Cancel', 'Закрити')}</button>
          <button className="primary-button" disabled={busy}><RotateCcw size={14} />{say('Cofnij decyzję', 'Take the decision back', 'Скасувати рішення')}</button></form>}
      </div>;
    })}</div> : <p className="muted">{say('Nie ma jeszcze żadnych decyzji.', 'There are no decisions yet.', 'Рішень ще немає.')}</p>}
    {data.decisions.length > limit && <button type="button" className="secondary-button" onClick={() => setLimit(n => n + 20)}>{say(`Pokaż kolejne (zostało ${data.decisions.length - limit})`, `Show more (${data.decisions.length - limit} left)`, `Показати ще (залишилося ${data.decisions.length - limit})`)}</button>}
  </div>;
}

/** In the administrator's queue: who passed a submission on and why, or whose decision was taken back. */
export function PassedOn({ from }: { from?: { nick: string; at: string; note?: string | null; takenBack?: 'APPROVE' | 'REJECT' } }) {
  if (!from) return null;
  return <p className="md-passed"><ShieldCheck size={15} /><span>{from.takenBack
    ? <>{say('Cofnięta decyzja moderatora', 'Moderator’s decision taken back', 'Скасоване рішення модератора')} <b>{from.nick}</b>: {from.takenBack === 'APPROVE' ? say('było zatwierdzone', 'it was approved', 'було схвалено') : say('było odrzucone', 'it was rejected', 'було відхилено')}</>
    : <><b>{from.nick}</b>, {dayAndTime(from.at)}: {from.note}</>}</span></p>;
}
