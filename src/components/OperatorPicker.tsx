import { say, useI18n } from '../lib/i18n';
import { OperatorTile } from './StationSheetParts';

interface Props {
  /** Networks of the country on the map. */
  networks: string[];
  /** The chosen ones; none means every network. */
  chosen: string[]; onChange: (chosen: string[]) => void;
  /** The coverage map always shows one network, so there "every" is not offered. */
  single?: boolean;
}

const everyone = () => say('Każdy', 'All', 'Усі');

/** The networks as their logos. Pressing one leaves only its stations, pressing it again brings back the rest. */
export function OperatorButtons({ networks, chosen, onChange, single }: Props) {
  const { t } = useI18n(), some = chosen.length > 0;
  return <div className={`op-pick ${some ? 'is-some' : ''}`} role="group" aria-label={t.legendOperators}>
    {!single && <button type="button" className="op-pick-all" aria-pressed={!some} onClick={() => onChange([])}>{everyone()}</button>}
    {networks.map(name => {
      const on = chosen.includes(name);
      return <button type="button" key={name} aria-pressed={on} aria-label={`${t.filterOperatorPrefix} ${name}`} title={name}
        onClick={() => onChange(on && chosen.length === 1 && !single ? [] : [name])}><OperatorTile name={name} size={24} /></button>;
    })}
  </div>;
}

/** The choice in the side menu, above the language. The folded menu has room for one button, which goes through the networks. */
export function SidebarOperator(props: Props) {
  const { t } = useI18n(), { networks, chosen, onChange, single } = props;
  const now = chosen.length > 1 ? say(`wybrane: ${chosen.length}`, `${chosen.length} chosen`, `вибрано: ${chosen.length}`) : chosen[0] ?? everyone().toLowerCase();
  const round = single ? networks : ['', ...networks], next = round[(round.indexOf(chosen.length === 1 ? chosen[0] : '') + 1) % round.length];
  return <div className="side-operator">
    <div className="side-operator-full"><p><span>{say('Operator', 'Operator', 'Оператор')}</span><span>{now}</span></p><OperatorButtons {...props} /></div>
    <button type="button" className="side-operator-one" title={`${t.legendOperators}: ${now}`} aria-label={`${t.legendOperators}: ${now}`} onClick={() => onChange(next ? [next] : [])}>
      {chosen.length === 1 ? <OperatorTile name={chosen[0]} size={26} /> : <span>{chosen.length || everyone()}</span>}
    </button>
  </div>;
}
