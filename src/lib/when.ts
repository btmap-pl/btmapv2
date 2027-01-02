import { say } from './i18n';

const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
/** "dziś, 18:20", "wczoraj, 21:34", "30 gru", with the year when it is another one. */
export function dayAndTime(iso?: string | null, now = new Date()): string {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return say('brak daty', 'no date', 'немає дати');
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), days = Math.round((midnight(now) - midnight(d)) / 86_400_000);
  if (days === 0) return `${say('dziś', 'today', 'сьогодні')}, ${clock(d)}`;
  if (days === 1) return `${say('wczoraj', 'yesterday', 'вчора')}, ${clock(d)}`;
  return new Intl.DateTimeFormat(say('pl-PL', 'en-GB', 'uk-UA'), { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }).format(d);
}
