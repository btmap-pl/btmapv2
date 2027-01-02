import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {Activity,ArrowDownToLine,ArrowLeft,ArrowRight,Check,Database,ExternalLink,Github,Info,Pencil,Radio,Scale,Search,ShieldCheck,X} from 'lucide-react';
import type {Submission,Tower,TowerResult,User} from '../types';
import {api,formatDate,formatNumber,post} from '../lib/api';
import {operatorColor,towerTechs} from '../lib/constants';
import {PassedOn} from './ModeratorRole';
import {say,useI18n} from '../lib/i18n';
import { monthLabel } from '../lib/photoDate';
import {contentLabel} from '../lib/submissions';
import {CellSubmission} from './CellSubmission';
import {RejectReason} from './RejectReason';
import StationSubmissionDialog from './StationSubmissionDialog';
import type {StationDraft} from '../lib/routeDraft';

export function DatabaseView({result,loading,error,query,onQuery,page,onPage,onSelect,onRetry,onOpenCreateStation,source}:{result:TowerResult;loading:boolean;error:string;query:string;onQuery:(q:string)=>void;page:number;onPage:(p:number)=>void;onSelect:(t:Tower)=>void;onRetry:()=>void;onOpenCreateStation?:()=>void;source?:'ALL'|'BTMAP'|'UKE'}){
  const {t} = useI18n();
  const exportCsv=()=>{
    const rows=[['ID','Adres','Województwo','Operatorzy','Technologie','Szerokość','Długość','Źródło'],...result.items.map(tower=>[tower.stationId||tower.id,tower.address,tower.province,tower.operators.map(o=>o.name).join(', '),towerTechs(tower).join(', '),String(tower.lat),String(tower.lng),tower.source])];
    const escape=(v:string)=>'"'+String(v??'').replace(/^[=+@-]/,"'").replaceAll('"','""')+'"';
    const blob=new Blob(['\ufeff'+rows.map(r=>r.map(escape).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8;'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;
    a.download=`btmap-stacje-strona-${page+1}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const heading = source === 'UKE' ? t.dbHeadingUke : source === 'ALL' ? t.dbHeadingAll : t.dbHeadingBtmap;
  const subtext = source === 'UKE' ? t.dbSubUke : source === 'ALL' ? t.dbSubAll : t.dbSubBtmap;

  return <section className="content-view">
    <div className="page-heading">
      <div>
        <h1>{heading}</h1>
        <p>{subtext}</p>
      </div>
      <div style={{display:'flex',gap:'8px'}}>
        {onOpenCreateStation&&<button className="primary-button" onClick={onOpenCreateStation}><Radio size={16}/>{t.dbAddStation}</button>}
        <button className="secondary-button" onClick={exportCsv} disabled={!result.items.length||loading}><ArrowDownToLine size={16}/>{t.dbExportPage}</button>
      </div>
    </div>
    <div className="database-toolbar">
      <label className="search-box">
        <Search size={18}/>
        <input aria-label={t.dbSearchAria} value={query} onChange={e=>onQuery(e.target.value)} placeholder={t.dbSearchPlaceholder}/>
      </label>
      <span>{loading ? t.filterLoading : source === 'UKE' ? t.dbTotalUke(formatNumber(result.total)) : t.dbTotalBtmap(formatNumber(result.total))}</span>
    </div>
    {error ? (
      <div className="empty-state">
        <strong>{error}</strong>
        <button className="secondary-button" onClick={onRetry}>{t.dbTryAgain}</button>
      </div>
    ) : (
      <>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t.dbColStation}</th>
                <th>{t.dbColOperators}</th>
                <th>{t.dbColTechs}</th>
                <th>{t.dbColSource}</th>
                <th><span className="sr-only">{t.dbColDetails}</span></th>
              </tr>
            </thead>
            <tbody>
              {loading ? [1,2,3,4,5].map(i=><tr key={i}><td colSpan={5}><span className="table-skeleton"/></td></tr>) : result.items.map(tower=><tr key={tower.id}>
                <td>
                  <button className="table-station" onClick={()=>onSelect(tower)}>
                    <strong>{tower.address || t.dbNoAddress}</strong>
                    <small>{tower.stationId || tower.id} · {tower.province || 'Polska'}</small>
                  </button>
                </td>
                <td>
                  <div className="table-operators">
                    {tower.operators.map(op=><span key={op.name}><i className="operator-dot" style={{background:operatorColor(op.name)}}/>{op.name}</span>)}
                  </div>
                </td>
                <td>
                  <div className="mini-techs">
                    {towerTechs(tower).slice(0,4).map(tech=><span className={tech==='5G'?'tag-5g':''} key={tech}>{tech}</span>)}
                  </div>
                </td>
                <td><span className="source-tag">{tower.source}</span></td>
                <td>
                  <button className="icon-button" aria-label={`${t.dbColDetails}: ${tower.address}`} onClick={()=>onSelect(tower)}><ArrowRight size={17}/></button>
                </td>
              </tr>)}
            </tbody>
          </table>
          {!loading&&!result.items.length&&(
            <div className="empty-state spacious">
              <Radio size={36}/>
              <h2>{t.dbEmptyTitle}</h2>
              <p>{query ? t.dbEmptyQuery : t.dbEmptyNone}</p>
              {onOpenCreateStation&&<button className="primary-button" style={{marginTop:'12px'}} onClick={onOpenCreateStation}><Radio size={16}/>{t.dbAddNewStation}</button>}
            </div>
          )}
        </div>
        <div className="pagination">
          <span>{t.dbPageOf(page+1, Math.max(1, Math.ceil(result.total/50)))}</span>
          <div>
            <button className="secondary-button" disabled={page===0||loading} onClick={()=>onPage(page-1)}><ArrowLeft size={16}/>{t.dbPrevPage}</button>
            <button className="secondary-button" disabled={!result.hasMore||loading} onClick={()=>onPage(page+1)}>{t.dbNextPage}<ArrowRight size={16}/></button>
          </div>
        </div>
      </>
    )}
  </section>;
}

export { StatsView, readStatsCountry, statsSectionsFor, type StatsSection } from './StatsView';

export function GuidesView(){
  const {t} = useI18n();
  return <section className="content-view guides-view">
    <div className="page-heading">
      <div>
        <h1>{t.guidesTitle}</h1>
        <p>{t.guidesSubtitle}</p>
      </div>
    </div>
    <div className="civic-card">
      <div className="civic-header">
        <div className="civic-title-group">
          <ShieldCheck size={26} className="guide-symbol" />
          <h2>{t.guidesCivicTitle}</h2>
        </div>
        <span className="civic-license-pill"><Scale size={13}/> {t.guidesLicenseBadge}</span>
      </div>
      <p className="civic-subtitle">{t.guidesCivicSubtitle}</p>
      <div className="civic-features-grid">
        <div className="civic-feature-item">
          <h3><Radio size={16}/> {t.guidesCrowdsourcingTitle}</h3>
          <p>{t.guidesCrowdsourcingDesc}</p>
        </div>
        <div className="civic-feature-item">
          <h3><Activity size={16}/> {t.guidesSi2pemTitle}</h3>
          <p>{t.guidesSi2pemDesc}</p>
        </div>
        <div className="civic-feature-item">
          <h3><Database size={16}/> {t.guidesUkeTitle}</h3>
          <p>{t.guidesUkeDesc}</p>
        </div>
      </div>
      <div className="civic-actions">
        <a href="https://github.com/btmap-pl/btmapv2" target="_blank" rel="noopener noreferrer" className="civic-button civic-button-primary">
          <Github size={16}/>
          <span>{t.guidesGithubBtn}</span>
          <ExternalLink size={13}/>
        </a>
        <a href="https://github.com/btmap-pl/btmapv2/issues" target="_blank" rel="noopener noreferrer" className="civic-button civic-button-secondary">
          <span>{t.guidesIssuesBtn}</span>
          <ExternalLink size={13}/>
        </a>
      </div>
    </div>
    <article>
      <span className="guide-symbol"><Radio size={27}/></span>
      <h2>{t.guidesQ1}</h2>
      <p>{t.guidesA1}</p>
      <div className="info-note">
        <Info size={18}/>
        <p>{t.guidesNotice}</p>
      </div>
    </article>
    <article>
      <h2>{t.guidesQ2}</h2>
      <p>{t.guidesA2p1}</p>
      <p>{t.guidesA2p2}</p>
    </article>
    <article>
      <h2>{t.guidesQ3}</h2>
      <p>{t.guidesA3}</p>
    </article>
    <article>
      <h2>{t.guidesQ4}</h2>
      <p>{t.guidesA4}</p>
    </article>
  </section>;
}

function ContentChange({item}:{item:Submission}){
  const d=item.data||{};
  const image=d.url||d.photoUrl;
  return <div className={`moderation-content${item.type==='AVATAR'?' is-avatar':''}`}>
    {image&&<a href={image} target="_blank" rel="noreferrer" className={item.type==='PHOTO_DELETE'?'is-removed':''}><img src={image} alt="Zdjęcie ze zgłoszenia"/></a>}
    <div>
      {item.type==='COMMENT'&&<><p className="moderation-quote">{d.text||<em>(bez treści)</em>}</p>{d.caption&&<p>{say('Opis zdjęcia','Photo caption','Опис фото')}: {d.caption}</p>}{d.takenAt&&<p>{say('Zrobione','Taken','Знято')}: {monthLabel(d.takenAt)}</p>}</>}
      {item.type==='COMMENT_DELETE'&&<p className="moderation-quote is-removed">{d.text||<em>(bez treści)</em>}</p>}
      {item.type==='PHOTO'&&<><p className="moderation-quote">{d.caption||<em>(bez opisu)</em>}</p><p>{say('Zrobione','Taken','Знято')}: {monthLabel(d.takenAt)||'—'}{d.makeMain?' · ma zostać zdjęciem głównym':''}</p></>}
      {item.type==='PHOTO_EDIT'&&<>
        {'caption' in d&&<p>Opis: <s>{d.before?.caption||'(brak)'}</s> → <strong>{d.caption||'(brak)'}</strong></p>}
        {'takenAt' in d&&<p>{say('Zrobione','Taken','Знято')}: <strong>{monthLabel(d.takenAt)||'—'}</strong></p>}
      </>}
      {item.type==='PHOTO_MAIN'&&<p>To zdjęcie ma zostać zdjęciem głównym stacji{d.caption?` („${d.caption}”)`:''}.</p>}
      {item.type==='PHOTO_DELETE'&&<p>Autor prosi o usunięcie zdjęcia{d.caption?` „${d.caption}”`:''}.</p>}
    </div>
  </div>;
}

/** Kinds of submissions the moderator can look at apart: a log can bring many cells at once. */
const QUEUE_GROUPS:Array<[string,()=>string,(type:string)=>boolean]>=[
  ['cells',()=>say('Komórki z logów','Cells from logs','Соти з логів'),t=>t==='CELL'],
  ['stations',()=>say('Stacje','Stations','Станції'),t=>t==='NEW_STATION'||t==='NODE_LINK'],
  ['content',()=>say('Zdjęcia i komentarze','Photos and comments','Фото й коментарі'),t=>!!contentLabel(t)],
  ['other',()=>say('Uwagi','Reports','Зауваження'),t=>t==='REPORT'||t==='TOWER'],
];
const QUEUE_PAGE=20;

/** Submissions waiting for review: approve, reject with a reason, or correct a station first (admin panel tab). */
export function ModerationQueue({onUpdate,onAddStation,stamp=0}:{onUpdate:()=>void;onAddStation?:(draft:StationDraft)=>void;/** Changes when stations change. */stamp?:number}){
  const {t} = useI18n();
  const [items,setItems]=useState<Submission[]>([]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState('');
  const [loading,setLoading]=useState(true);

  const [group,setGroup]=useState('');
  const [limit,setLimit]=useState(QUEUE_PAGE);
  const [rejecting,setRejecting]=useState('');
  /** The station being corrected, with the station whose mast it was put on. */
  const [editing,setEditing]=useState<{item:Submission;mast:Tower|null}|null>(null);

  const load=()=>{
    api<Submission[]>('/admin/queue').then(setItems).catch(e=>setError(e.message)).finally(()=>setLoading(false));
  };

  // A changed station may be the one that waiting cells belong to, so they are compared again.
  useEffect(load,[stamp]);

  const decide=async(id:string,action:'APPROVE'|'REJECT',more:{towerId?:string;reason?:string}={})=>{
    setBusy(id);
    setError('');
    try{
      await post('/admin/moderate',{id,action,...more});
      setItems(prev=>prev.filter(i=>i.id!==id));
      onUpdate();
    }catch(e){
      setError((e as Error).message);
    }finally{
      setBusy('');
    }
  };

  const edit=async(item:Submission)=>{
    setBusy(item.id);
    setError('');
    try{
      const mast=item.data?.mastTowerId?await api<Tower>(`/towers/${encodeURIComponent(item.data.mastTowerId)}`):null;
      setEditing({item,mast});
    }catch(e){
      setError((e as Error).message);
    }finally{
      setBusy('');
    }
  };

  const groups=QUEUE_GROUPS.map(([id,label,has])=>({id,label:label(),items:items.filter(i=>has(i.type))})).filter(g=>g.items.length);
  const shown=groups.find(g=>g.id===group)?.items??items;

  return <div className="moderation-queue">
    {error&&<p className="form-error" role="alert">{error}</p>}
    {groups.length>1&&<div className="lg-chips" role="group" aria-label={say('Rodzaj zgłoszeń','Kind of submissions','Вид заявок')}>
      {[{id:'',label:say('Wszystkie','All','Усі'),items},...groups].map(g=><button key={g.id} type="button" className={shown===g.items?'is-active':''} aria-pressed={shown===g.items} onClick={()=>{setGroup(g.id);setLimit(QUEUE_PAGE);}}>{g.label} <span>{formatNumber(g.items.length)}</span></button>)}
    </div>}
    {loading ? (
      <p className="muted">{t.filterLoading}</p>
    ) : items.length ? <>{shown.slice(0,limit).map(item=>item.type==='CELL'?<CellSubmission key={item.id} item={item} busy={!!busy} saving={busy===item.id} stamp={stamp} onAddStation={onAddStation} onDecide={(action,more)=>void decide(item.id,action,more)}/>:<article className="moderation-item" key={item.id}>
      <div className="section-label">
        <span>{contentLabel(item.type) ?? (item.type==='REPORT' ? t.profileReportItem : item.type==='NEW_STATION' ? t.profileNewStationItem : item.type==='NODE_LINK' ? 'Przypisanie gNB/eNB' : t.profileOlderItem)}</span>
        <span>{formatDate(item.createdAt)}</span>
      </div>
      {item.type==='AVATAR'?<h2>{item.userNick}</h2>:<>
      <h2>{item.data?.address || t.dbNoAddress} {item.data?.stationId ? `(${item.data.stationId})` : ''}</h2>
      <p>{item.userNick} · {item.data?.lat}, {item.data?.lng}</p>
      </>}
      {!contentLabel(item.type)&&<p>{item.type==='NEW_STATION'?`${item.data?.operator} · Maszt: ${item.data?.mastType || '—'} · Komórki: ${item.data?.cells?.length || 0}`:item.type==='NODE_LINK'?`${item.data?.operator} · ${item.data?.tech==='LTE'?'eNB':'gNB'} ${item.data?.nodeId} → stacja ${item.data?.stationId || item.data?.towerId}`:(item.data?.operators?.map((op:any)=>op.name).join(' · ') || '—')}</p>}
      <PassedOn from={item.passedOn}/>
      <p>{item.data?.notes}</p>
      {item.data?.editorNote&&<p>{say('Komentarz autora','Author’s comment','Коментар автора')}: {item.data.editorNote}</p>}
      {item.data?.editedBy&&<p>{say('Poprawione przez','Corrected by','Виправлено')}: {item.data.editedBy}</p>}
      {contentLabel(item.type)&&<ContentChange item={item}/>}
      {item.type==='NEW_STATION'&&item.data?.photos?.length>0&&<div className="moderation-photos">
        {item.data.photos.map((p:any)=><a key={p.url} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={p.caption||'Zdjęcie ze zgłoszenia'}/>{p.takenAt&&<small>{monthLabel(p.takenAt)}</small>}</a>)}
      </div>}
      {item.type==='NEW_STATION'&&!item.data?.cells?.length&&<p className="muted">Bez komórek: tylko położenie, adres{item.data?.photos?.length?' i zdjęcia':''}. Komórki można dodać później.</p>}
      {item.type==='NEW_STATION'&&item.data?.cells?.length>0&&(
        <div className="table-scroll">
          <table className="cell-table">
            <thead>
              <tr>
                <th>Tech</th>
                <th>Pasmo</th>
                <th>PCI</th>
                <th>EARFCN</th>
                <th>eNB/gNB</th>
                <th>Sektor</th>
                <th>Azymut</th>
              </tr>
            </thead>
            <tbody>
              {item.data.cells.map((c:any,i:number)=><tr key={i}>
                <td><strong>{c.tech}</strong></td>
                <td>{c.band}</td>
                <td>{c.pci}</td>
                <td>{c.earfcn}</td>
                <td>{c.nodeId || '—'}</td>
                <td>{c.cellId || '—'}</td>
                <td>{c.azimuth != null ? `${c.azimuth}°` : '—'}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      )}
      <details>
        <summary>JSON</summary>
        <pre>{JSON.stringify(item.data,null,2)}</pre>
      </details>
      {rejecting===item.id?<RejectReason busy={busy===item.id} onCancel={()=>setRejecting('')} onReject={reason=>void decide(item.id,'REJECT',{reason})}/>:<div className="moderation-actions">
        <button className="secondary-button" disabled={!!busy} onClick={()=>setRejecting(item.id)}><X size={16}/>{t.adminReject}</button>
        {item.type==='NEW_STATION'&&<button className="secondary-button" disabled={!!busy} onClick={()=>void edit(item)}><Pencil size={16}/>{say('Popraw','Edit','Виправити')}</button>}
        <button className="primary-button" disabled={!!busy} onClick={()=>void decide(item.id,'APPROVE')}><Check size={16}/>{busy===item.id?t.adminSaving:contentLabel(item.type)?'Zatwierdź':item.type==='NEW_STATION'?t.adminApprove:t.adminMarkApproved}</button>
      </div>}
    </article>)}
    {shown.length>limit&&<button type="button" className="secondary-button" onClick={()=>setLimit(l=>l+QUEUE_PAGE)}>{say(`Pokaż kolejne (zostało ${formatNumber(shown.length-limit)})`,`Show more (${formatNumber(shown.length-limit)} left)`,`Показати ще (залишилося ${formatNumber(shown.length-limit)})`)}</button>}
    </> : (
      <div className="empty-state spacious">
        <ShieldCheck size={36}/>
        <h2>{t.adminAllChecked}</h2>
        <p>{t.adminAllCheckedSub}</p>
        <button className="secondary-button" onClick={load}>{t.adminRefresh}</button>
      </div>
    )}
    {editing&&createPortal(<StationSubmissionDialog key={editing.item.id} submission={editing.item} submissionMast={editing.mast} onClose={()=>{setEditing(null);load();}} onSuccess={()=>{setEditing(null);load();onUpdate();}}/>,document.body)}
  </div>;
}
