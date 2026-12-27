import {useEffect,useMemo,useState} from 'react';
import {Signal} from 'lucide-react';
import {api} from '../lib/api';
import {say} from '../lib/i18n';
import {SIGNAL_LEVELS,TECH_LEVELS,type CoverageStyle} from '../../shared/coverage';

/** What the crowdsourced coverage layer shows: a network, one of its bands, and what the colours mean. */
export interface CoverageSelection { operator: string; tech?: string; band?: string; style?: CoverageStyle }
interface CoverageMeta { version: string; operators: string[]; networks?: Array<{ operator: string; country: string; color: string }>; layers: Array<{ operator: string; tech: string; band: string; cells: number; aggregated?: number }> }

const COLORS: Record<string,string> = { Plus:'#13a04c', 'T-Mobile':'#e20074', Orange:'#ff7900', Play:'#8c6ec8' };

/** Tile URL of the coverage layer for Leaflet (`{z}/{x}/{y}` placeholders). */
export function coverageTileUrl(sel: CoverageSelection, version: string) {
  const q = new URLSearchParams({ operator: sel.operator, v: version });
  if (sel.tech) q.set('tech', sel.tech);
  if (sel.band) q.set('band', sel.band);
  if (sel.style && sel.style !== 'network') q.set('style', sel.style);
  return `/api/coverage/tiles/{z}/{x}/{y}.png?${q.toString()}`;
}

/**
 * Picker shown while the coverage layer is on: operator chips, what to colour by, and a band list built from the
 * bands that actually have measurements for that operator.
 */
export default function CoverageControl({country='PL',value,onChange,onVersion}:{country?:string;value:CoverageSelection;onChange:(next:CoverageSelection)=>void;onVersion:(v:string)=>void}){
  const [meta,setMeta]=useState<CoverageMeta|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let alive=true;
    const load=()=>api<CoverageMeta>('/coverage/meta').then(m=>{if(alive){setMeta(m);onVersion(m.version);setError('');}}).catch(e=>alive&&setError((e as Error).message));
    load();
    // New measurements arrive all the time; refresh the list and the tiles every few minutes.
    const timer=setInterval(load,180000);
    return()=>{alive=false;clearInterval(timer);};
  },[onVersion]);

  // Only the networks of the country in view; switching country picks its first network.
  const networks=useMemo(()=>meta?.networks?.filter(n=>n.country===country)??(country==='PL'?Object.keys(COLORS).map(op=>({operator:op,country,color:COLORS[op]})):[]),[meta,country]);
  useEffect(()=>{if(networks.length&&!networks.some(n=>n.operator===value.operator))onChange({operator:networks[0].operator,style:value.style});},[networks,value.operator,value.style,onChange]);
  const layers=useMemo(()=>(meta?.layers||[]).filter(l=>l.operator===value.operator),[meta,value.operator]);
  const cells=layers.reduce((sum,l)=>sum+l.cells,0);
  const bandKey=value.tech&&value.band?`${value.tech}|${value.band}`:'';

  const style=value.style??'network';
  const styles:Array<[CoverageStyle,string]>=[['network',say('Sieć','Network')],['signal',say('Sygnał','Signal')],['tech',say('Technologia','Technology')]];
  const steps=style==='signal'?SIGNAL_LEVELS:style==='tech'?TECH_LEVELS:[];

  return <div className="coverage-map-status" role="group" aria-label={say('Mapa zasięgu','Coverage map')}>
    <div className="coverage-head"><Signal size={13} aria-hidden="true"/><strong>{say('Zasięg od użytkowników','Coverage from users')}</strong>
      <span>{error?error:meta?`${new Intl.NumberFormat('pl-PL').format(cells)} ${say('kwadratów ~100 m','squares of ~100 m')}`:say('Wczytywanie…','Loading…')}</span></div>
    <div className="coverage-operators">
      {networks.map(({operator:op,color})=>
        <button key={op} type="button" className={op===value.operator?'selected':''} style={{['--op' as string]:color}}
          onClick={()=>onChange({operator:op,style:value.style})} aria-pressed={op===value.operator}><i/>{op}</button>)}
    </div>
    <div className="coverage-styles" role="group" aria-label={say('Co pokazują kolory','What the colours show')}>
      {styles.map(([id,label])=><button key={id} type="button" className={id===style?'selected':''} aria-pressed={id===style}
        // A single band has one technology, so there is nothing to compare.
        onClick={()=>onChange(id==='tech'?{operator:value.operator,style:id}:{...value,style:id})}>{label}</button>)}
    </div>
    {steps.length>0&&<div className="coverage-legend">
      <div className="coverage-scale">{steps.map(s=><span key={s.id}><i style={{background:s.color}}/>{s.label}</span>)}</div>
      <p>{style==='signal'
        ?say('Najsilniejsze pasmo w dBm (RSRP). 3G i 2G przeliczone na tę samą skalę.','The strongest band in dBm (RSRP). 3G and 2G are converted to the same scale.')
        :layers.some(l=>l.aggregated)?say('Najnowsza technologia zmierzona w danym miejscu.','The newest technology measured at each place.')
        :say('Najnowsza technologia zmierzona w danym miejscu. 4G+ pojawi się z pomiarów nowej wersji aplikacji.','The newest technology measured at each place. 4G+ will appear with measurements from the new version of the app.')}</p>
    </div>}
    {style!=='tech'&&<select value={bandKey} aria-label={say('Pasmo','Band')} onChange={e=>{
      const [tech,band]=e.target.value.split('|');
      onChange({operator:value.operator,tech:tech||undefined,band:band||undefined,style:value.style});
    }}>
      <option value="">{say('Wszystkie pasma','All bands')}</option>
      {layers.map(l=><option key={`${l.tech}|${l.band}`} value={`${l.tech}|${l.band}`}>{l.tech==='5G'?'5G':l.tech} {l.band} MHz</option>)}
    </select>}
    {meta&&!layers.length&&<p className="coverage-empty">{say(`Brak jeszcze pomiarów dla ${value.operator}. Pojawią się, gdy użytkownicy aplikacji BTMap je prześlą.`,'No measurements of this network yet. They will appear once BTMap app users send them.')}</p>}
  </div>;
}
