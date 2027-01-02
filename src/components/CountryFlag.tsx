import { COUNTRIES, type CountryCode } from '../../shared/countries';
import { say } from '../lib/i18n';
/** Small flags drawn as SVG (emoji flags are letters on Windows). */
export type FlagCountry = CountryCode;

/** Whether there is a flag for it: the countries the map covers. */
export const hasFlag = (code: string): code is FlagCountry => Object.hasOwn(COUNTRIES, code);

export function CountryFlag({ code, size = 18 }: { code: FlagCountry; size?: number }) {
  const h = Math.round(size * 2 / 3);
  const common = { width: size, height: h, viewBox: '0 0 3 2', 'aria-hidden': true, className: 'country-flag' } as const;
  if (code === 'PL') return <svg {...common}><rect width="3" height="1" fill="#fff"/><rect y="1" width="3" height="1" fill="#dc143c"/></svg>;
  if (code === 'RO') return <svg {...common}><rect width="1" height="2" fill="#002b7f"/><rect x="1" width="1" height="2" fill="#fcd116"/><rect x="2" width="1" height="2" fill="#ce1126"/></svg>;
  if (code === 'EG') return <svg {...common}><rect width="3" height="2" fill="#fff"/><rect width="3" height=".667" fill="#ce1126"/><rect y="1.333" width="3" height=".667" fill="#111"/><path d="M1.27.76l.17.06.06-.08.06.08.17-.06-.07.36-.08.02.05.1h-.26l.05-.1-.08-.02z" fill="#c09300"/></svg>;
  return <svg {...common}><rect width="3" height="1" fill="#0057b7"/><rect y="1" width="3" height="1" fill="#ffd700"/></svg>;
}

/** Country switch with flags, e.g. above statistics. */
export function CountrySwitch({ value, onChange, isPl }: { value: FlagCountry; onChange: (c: FlagCountry) => void; isPl: boolean }) {
  return (
    <div className="country-switch" role="radiogroup" aria-label={say('Kraj', 'Country')}>
      {Object.values(COUNTRIES).map(({ code, name }) => (
        <button key={code} type="button" role="radio" aria-checked={value === code} className={value === code ? 'is-active' : ''} onClick={() => onChange(code)}>
          <CountryFlag code={code} />
          <span>{say(name.pl, name.en)}</span>
        </button>
      ))}
    </div>
  );
}
