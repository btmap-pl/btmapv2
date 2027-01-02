import {Fragment} from 'react';
import {Check,ChevronDown,CircleCheck,CircleDashed,Compass,Database,FileText,Layers,Radio} from 'lucide-react';
import type {Filters as FilterState,StationState} from '../types';
import {COUNTRIES,type Country} from '../../shared/countries';
import {formatNumber} from '../lib/api';
import {say,useI18n} from '../lib/i18n';

const technologies=[
  {value:'5G',generation:'5G',label:'NR'},
  {value:'LTE',generation:'4G',label:'LTE'},
  {value:'UMTS',generation:'3G',label:'UMTS'},
  {value:'GSM',generation:'2G',label:'GSM'},
  {value:'IOT',generation:'NB',label:'IoT'},
  {value:'CDMA',generation:'',label:'CDMA'},
];

export default function Filters({
  filters,
  onChange,
  pemEnabled,
  onPemChange,
  pemStatus,
  azimuthsEnabled,
  onAzimuthsChange,
  radiolinesEnabled,
  onRadiolinesChange,
  radiolinesStatus,
  onlyNewRadiolines,
  onOnlyNewRadiolinesChange,
  country=COUNTRIES.PL,
  states=[],
  onStatesChange,
  toAdd,
  viewer,
}:{
  filters:FilterState;
  onChange:(f:FilterState)=>void;
  pemEnabled?:boolean;
  onPemChange?:(enabled:boolean)=>void;
  pemStatus?:string;
  azimuthsEnabled?:boolean;
  onAzimuthsChange?:(enabled:boolean)=>void;
  radiolinesEnabled?:boolean;
  onRadiolinesChange?:(enabled:boolean)=>void;
  radiolinesStatus?:string;
  onlyNewRadiolines?:boolean;
  onOnlyNewRadiolinesChange?:(enabled:boolean)=>void;
  /** Country in the middle of the map: its operators, bands and regions are offered. */
  country?:Country;
  /** Confirmed and unconfirmed stations on the map; none chosen means both. */
  states?:StationState[];
  onStatesChange?:(states:StationState[])=>void;
  /** Stations of all users' routes in this country that the database does not have yet. */
  toAdd?:number;
  /** Whose unconfirmed stations the map can show. */
  viewer?:'guest'|'user'|'moderator'|'admin';
}){
  const {t} = useI18n();
  // The 5G mode is only recorded for BTMap cells, so the switch exists only for that source with 5G NR selected.
  // Leaving that state clears the mode, so no hidden filter keeps narrowing the results.
  const modeAvailable = (f: FilterState) => f.source === 'BTMAP' && f.techs.includes('5G');
  const emit = (next: FilterState) => onChange(!modeAvailable(next) && next.modes5g?.length ? { ...next, modes5g: [] } : next);
  const toggle=(key:'operators'|'techs'|'bands',value:string)=>emit({
    ...filters,
    [key]:filters[key].includes(value)?filters[key].filter(item=>item!==value):[...filters[key],value],
  });

  const showModes = modeAvailable(filters);
  const toggle5gMode = (mode: 'NSA' | 'SA') => {
    const current = filters.modes5g || [];
    const next = current.includes(mode)
      ? current.filter(m => m !== mode)
      : [...current, mode];
    emit({ ...filters, modes5g: next });
  };
  const modeRow = <div className="mode-5g-row" role="group" aria-label={t.filter5gMode} title={t.filter5gModeDesc}>
    <span className="mode-5g-row-label">{t.filter5gMode}</span>
    <div className="mode-5g-segment">
      {(['NSA', 'SA'] as const).map(mode => {
        const selected = Boolean(filters.modes5g?.includes(mode));
        return <button
          key={mode}
          type="button"
          className={`mode-5g-chip ${selected ? 'is-selected' : ''}`}
          aria-pressed={selected}
          onClick={() => toggle5gMode(mode)}
          title={mode === 'SA' ? t.filter5gModeSaDesc : t.filter5gModeNsaDesc}
        >{mode}</button>;
      })}
    </div>
  </div>;

  const abroad = !country.registry;
  const unconfirmedNote = viewer === 'guest'
    ? say('Niepotwierdzone stacje widać po zalogowaniu: twoje zgłoszenia i stacje z twoich tras.', 'Unconfirmed stations are shown after you sign in: your submissions and the stations of your routes.', 'Непідтверджені станції видно після входу: ваші заявки та станції з ваших маршрутів.')
    : viewer === 'admin'
      ? abroad ? say('Niepotwierdzone to zgłoszenia, które czekają na akceptację, stacje z twoich tras i z tras osób, które się na to zgodziły.', 'Unconfirmed are submissions waiting for approval, the stations of your routes and those of people who agreed to it.', 'Непідтверджені: заявки, що очікують на схвалення, станції з ваших маршрутів і з маршрутів тих, хто на це погодився.')
        : say('Niepotwierdzone to zgłoszenia, które czekają na akceptację.', 'Unconfirmed are submissions waiting for approval.', 'Непідтверджені: заявки, що очікують на схвалення.')
      : !abroad ? say('Niepotwierdzone to twoje zgłoszenia, które czekają na akceptację.', 'Unconfirmed are your submissions waiting for approval.', 'Непідтверджені: ваші заявки, що очікують на схвалення.')
        : viewer === 'moderator' ? say('Niepotwierdzone to twoje zgłoszenia, które czekają na akceptację, stacje z twoich tras i z tras osób, które się na to zgodziły.', 'Unconfirmed are your submissions waiting for approval, the stations of your routes and those of people who agreed to it.', 'Непідтверджені: ваші заявки, що очікують на схвалення, станції з ваших маршрутів і з маршрутів тих, хто на це погодився.')
          : say('Niepotwierdzone to twoje zgłoszenia, które czekają na akceptację, i stacje z twoich tras.', 'Unconfirmed are your submissions waiting for approval and the stations of your routes.', 'Непідтверджені: ваші заявки, що очікують на схвалення, і станції з ваших маршрутів.');
  // Layers and choices backed by Polish sources are offered only where they have data.
  const showPem = Boolean(onPemChange) && country.features.pem;
  const showRadiolines = Boolean(onRadiolinesChange) && country.features.radiolines;
  return <div className="station-filters">
    {(showPem || onAzimuthsChange || showRadiolines) && (
      <fieldset className="filter-group pem-layer-group">
        <legend>{t.filterLayers}</legend>
        {showPem && onPemChange && (
          <>
            <label className="pem-layer-toggle">
              <input type="checkbox" checked={pemEnabled} onChange={e=>onPemChange(e.target.checked)}/>
              <span><strong>{t.filterPemTitle}</strong><small>{t.filterPemDesc}</small></span>
              <i className="pem-layer-key" aria-hidden="true"/>
            </label>
            {pemEnabled && <p className="pem-layer-status" role="status">{pemStatus}</p>}
          </>
        )}
        {onAzimuthsChange && (
          <label className="pem-layer-toggle azimuth-layer-toggle">
            <input type="checkbox" checked={azimuthsEnabled} onChange={e=>onAzimuthsChange(e.target.checked)}/>
            <span><strong>{t.filterAzimuthsTitle}</strong><small>{t.filterAzimuthsDesc}</small></span>
            <span className="azimuth-layer-key" aria-hidden="true"><Compass size={14}/></span>
          </label>
        )}
        {showRadiolines && onRadiolinesChange && (
          <>
            <label className="pem-layer-toggle radiolines-layer-toggle">
              <input type="checkbox" checked={radiolinesEnabled} onChange={e=>onRadiolinesChange(e.target.checked)}/>
              <span><strong>{t.filterRadiolinesTitle}</strong><small>{t.filterRadiolinesDesc}</small></span>
              <span className="radioline-layer-key" aria-hidden="true"><Radio size={14}/></span>
            </label>
            {radiolinesEnabled && radiolinesStatus && <p className="pem-layer-status" role="status">{radiolinesStatus}</p>}
          </>
        )}
      </fieldset>
    )}
    {onStatesChange && <fieldset className="filter-group">
      <legend>{say('Stan stacji', 'Station state', 'Стан станції')} <span>{states.length ? t.filterSelectedCount(states.length) : t.filterAll}</span></legend>
      <div className="filter-options state-filters">
        {([['confirmed', say('Potwierdzone', 'Confirmed', 'Підтверджені'), CircleCheck], ['unconfirmed', say('Niepotwierdzone', 'Unconfirmed', 'Непідтверджені'), CircleDashed]] as const).map(([state, label, Icon]) => {
          const selected = states.includes(state);
          return <button type="button" key={state} className={`filter-option ${selected ? 'is-selected' : ''}`} aria-pressed={selected} onClick={() => onStatesChange(selected ? states.filter(s => s !== state) : [...states, state])}>
            <Icon size={14} aria-hidden="true" /><span>{label}</span>
          </button>;
        })}
      </div>
      <p className="filter-note">{unconfirmedNote}</p>
      {abroad && !!toAdd && <p className="filter-note">{say('Na trasach wszystkich użytkowników, a jeszcze nie w bazie', 'On the routes of all users but not in the database yet', 'На маршрутах усіх користувачів, але ще не в базі')} ({say(country.name.pl, country.name.en)}): <b>{formatNumber(toAdd)}</b></p>}
    </fieldset>}
    {country.registry && <fieldset className="filter-group">
      <legend>{t.filterSource} <span>{filters.source === 'BTMAP' ? t.filterSourceDb : filters.source === 'UKE' ? t.filterSourceUke : t.filterSourceAll}</span></legend>
      <div className="filter-options source-filters">
        <button
          type="button"
          className={`filter-option ${(!filters.source || filters.source === 'ALL') ? 'is-selected' : ''}`}
          onClick={() => emit({ ...filters, source: 'ALL' })}
          aria-pressed={!filters.source || filters.source === 'ALL'}
          title={t.filterSourceAllDesc}
        >
          <Layers size={13} />
          <span>{t.filterSourceAll}</span>
        </button>
        <button
          type="button"
          className={`filter-option ${filters.source === 'BTMAP' ? 'is-selected' : ''}`}
          onClick={() => emit({ ...filters, source: 'BTMAP' })}
          aria-pressed={filters.source === 'BTMAP'}
          title={t.filterSourceDbDesc}
        >
          <Database size={13} />
          <span>{t.filterSourceDb}</span>
        </button>
        <button
          type="button"
          className={`filter-option ${filters.source === 'UKE' ? 'is-selected' : ''}`}
          onClick={() => emit({ ...filters, source: 'UKE' })}
          aria-pressed={filters.source === 'UKE'}
          title={t.filterSourceUkeDesc}
        >
          <FileText size={13} />
          <span>{t.filterSourceUke}</span>
        </button>
      </div>
    </fieldset>}

    <fieldset className="filter-group">
      <legend>{t.filterOperators} <span>{filters.operators.length ? t.filterSelectedCount(filters.operators.length) : t.filterAll}</span></legend>
      <div className="filter-options operator-filters">
        {country.operators.map(operator=>{
          const selected=filters.operators.includes(operator.name);
          return <button type="button" key={operator.name} className={`filter-option operator-filter ${selected?'is-selected':''}`} aria-pressed={selected} onClick={()=>toggle('operators',operator.name)}>
            <span className="filter-operator-symbol" aria-hidden="true">{selected?<Check size={12} strokeWidth={3}/>:<i style={{background:operator.color}}/>}</span>
            <span>{operator.name==='Inne'?say('Inne','Other','Інші'):operator.name}</span>
          </button>;
        })}
      </div>
    </fieldset>

    <fieldset className="filter-group">
      <legend>{t.filterTechs} <span>{filters.techs.length ? t.filterSelectedCount(filters.techs.length) : t.filterAllFmt}</span></legend>
      <div className="filter-options technology-filters">
        {technologies.filter(technology=>country.techs.includes(technology.value)).map((technology,index)=><Fragment key={technology.value}>
          <button type="button" className={`filter-option technology-filter ${filters.techs.includes(technology.value)?'is-selected':''}`} aria-label={`Technologia ${technology.generation} ${technology.label}`.trim()} aria-pressed={filters.techs.includes(technology.value)} onClick={()=>toggle('techs',technology.value)}>
            {technology.generation&&<span className="filter-generation" aria-hidden="true">{technology.generation}</span>}
            <span>{technology.label}</span>
          </button>
          {/* Directly under the row that holds 5G NR (the first row of the grid). */}
          {showModes&&index===2&&modeRow}
        </Fragment>)}
      </div>
    </fieldset>

    <fieldset className="filter-group">
      <legend>{t.filterBands} <span>MHz</span></legend>
      <div className="filter-options frequency-filters">
        {country.bands.map(band=><button type="button" key={band} className={`filter-option frequency-filter ${filters.bands.includes(band)?'is-selected':''}`} aria-label={`Pasmo ${band} MHz`} aria-pressed={filters.bands.includes(band)} onClick={()=>toggle('bands',band)}>{band}</button>)}
      </div>
    </fieldset>

    {country.provinces.length>0&&<div className="filter-region">
      <label htmlFor="station-province">{t.filterProvince}</label>
      <div className="filter-select">
        <select id="station-province" value={filters.province} onChange={event=>onChange({...filters,province:event.target.value})}>
          <option value="">{t.filterAllPoland}</option>
          {country.provinces.map(province=><option key={province}>{province}</option>)}
        </select>
        <ChevronDown size={15} aria-hidden="true"/>
      </div>
    </div>}
  </div>;
}
