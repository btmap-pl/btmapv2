import { say } from '../lib/i18n';
/** Small flags drawn as SVG (emoji flags are letters on Windows). */
export type FlagCountry = 'PL' | 'RO' | 'UA';

export function CountryFlag({ code, size = 18 }: { code: FlagCountry; size?: number }) {
  const h = Math.round(size * 2 / 3);
  const common = { width: size, height: h, viewBox: '0 0 3 2', 'aria-hidden': true, className: 'country-flag' } as const;
  if (code === 'PL') return <svg {...common}><rect width="3" height="1" fill="#fff"/><rect y="1" width="3" height="1" fill="#dc143c"/></svg>;
  if (code === 'RO') return <svg {...common}><rect width="1" height="2" fill="#002b7f"/><rect x="1" width="1" height="2" fill="#fcd116"/><rect x="2" width="1" height="2" fill="#ce1126"/></svg>;
  return <svg {...common}><rect width="3" height="1" fill="#0057b7"/><rect y="1" width="3" height="1" fill="#ffd700"/></svg>;
}

/** Country switch with flags, e.g. above statistics. */
export function CountrySwitch({ value, onChange, isPl }: { value: FlagCountry; onChange: (c: FlagCountry) => void; isPl: boolean }) {
  const options: Array<[FlagCountry, string, string]> = [['PL', 'Polska', 'Poland'], ['RO', 'Rumunia', 'Romania'], ['UA', 'Ukraina', 'Ukraine']];
  return (
    <div className="country-switch" role="radiogroup" aria-label={say('Kraj', 'Country')}>
      {options.map(([code, pl, en]) => (
        <button key={code} type="button" role="radio" aria-checked={value === code} className={value === code ? 'is-active' : ''} onClick={() => onChange(code)}>
          <CountryFlag code={code} />
          <span>{say(pl, en)}</span>
        </button>
      ))}
    </div>
  );
}
