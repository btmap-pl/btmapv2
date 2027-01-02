import {useCallback,useEffect,useMemo,useState} from 'react';
import {Activity,Ban,Check,ClipboardList,Database,History,LayoutDashboard,LogOut,MessageSquare,RefreshCw,Search,Server,ShieldCheck,Signal,Trash2,Users,X} from 'lucide-react';
import type {User} from '../types';
import {api,del,formatDate,formatNumber,post} from '../lib/api';
import {say,useI18n} from '../lib/i18n';
import {reasonOf} from '../lib/moderation';
import {ModeratorsTab} from './ModeratorRole';
import {ModerationQueue} from './Views';
import type {StationDraft} from '../lib/routeDraft';

/** Admin panel: overview, moderation, users, comments, coverage data, activity log and maintenance. */

type Tab='overview'|'queue'|'moderators'|'history'|'users'|'comments'|'coverage'|'logs'|'system';

interface Overview {
  users:{total:number;new7d:number;admins:number;blocked:number;google:number;online:number};
  queue:{pending:Array<{type:string;n:number}>;approved30d:number;rejected30d:number;/** People asking for the moderator role. */moderatorRequests?:number};
  towers:Array<{source:string;n:number}>;
  content:{comments:number;comments7d:number;photos:number;radiolines:number;changes7d:number};
  coverage:Array<{operator:string;cells:number;samples:number;updated:string}>;
  metadata:Record<string,string>;
  jobs:Record<string,{running:boolean;startedAt?:string;finishedAt?:string;error?:string}>;
  system:{version:string|null;node:string;uptimeSec:number;memoryMb:number;databaseMb:number;syncs:string[]};
}
interface AdminUser { id:string; email:string; nick:string; role:string; points:number; createdAt:string; google:number; submissions:number; approved:number; comments:number; sessionUntil:number|null }
interface AdminComment { id:string; towerId:string; userNick:string; text:string; photoUrl?:string; createdAt:string; address?:string }
interface LogEntry { id:string; userNick:string; action:string; target:string; createdAt:string }
interface HistoryItem { id:string; type:string; status:string; userNick?:string; createdAt:string; data?:any; reason?:string|null; reasonCode?:string|null; /** Who decided, when it was a moderator. */ moderator?:string|null }

/** Kinds of submissions, as the administrators call them. */
const typeName=(type:string,L:Lx)=>({
  CELL:L('Komórka z logu','Cell from a log'),NEW_STATION:L('Stacja','Station'),NODE_LINK:L('Przypisanie eNB/gNB','eNB/gNB link'),REPORT:L('Uwaga','Report'),COMMENT:L('Komentarz','Comment'),COMMENT_DELETE:L('Usunięcie komentarza','Comment deletion'),
  PHOTO:L('Zdjęcie','Photo'),AVATAR:L('Zdjęcie profilowe','Profile photo'),PHOTO_EDIT:L('Opis zdjęcia','Photo caption'),PHOTO_MAIN:L('Zdjęcie główne','Main photo'),PHOTO_DELETE:L('Usunięcie zdjęcia','Photo deletion'),
} as Record<string,string>)[type]??type;
const dateTime=(v?:string|number|null)=>{
  if(v==null||v==='')return '—';
  const d=new Date(typeof v==='number'?v:Number.isFinite(Number(v))&&String(v).length>=12?Number(v):v);
  return Number.isNaN(d.getTime())?String(v):new Intl.DateTimeFormat('pl-PL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(d);
};
const uptime=(s:number)=>s>=86400?`${Math.floor(s/86400)} d ${Math.floor(s%86400/3600)} h`:s>=3600?`${Math.floor(s/3600)} h ${Math.floor(s%3600/60)} min`:`${Math.floor(s/60)} min`;

export function AdminView({user,onUpdate,onAddStation,stamp}:{user:User;onUpdate:()=>void;onAddStation?:(draft:StationDraft)=>void;stamp?:number}){
  const {lang}=useI18n();
  const L=(pl:string,en:string)=>lang==='pl'?pl:en;
  const [tab,setTab]=useState<Tab>(()=>{try{return (sessionStorage.getItem('btmap-admin-tab') as Tab)||'overview';}catch{return 'overview';}});
  const [overview,setOverview]=useState<Overview|null>(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const loadOverview=useCallback(()=>{api<Overview>('/admin/overview').then(setOverview).catch(e=>setError(e.message));},[]);
  useEffect(()=>{loadOverview();},[loadOverview]);
  // While a sync runs, its state refreshes on its own.
  useEffect(()=>{
    if(!overview||!Object.values(overview.jobs).some(j=>j.running))return;
    const t=setTimeout(loadOverview,5000);return ()=>clearTimeout(t);
  },[overview,loadOverview]);
  const open=(next:Tab)=>{setTab(next);setError('');setNotice('');try{sessionStorage.setItem('btmap-admin-tab',next);}catch{/* private mode */}};
  const pending=overview?.queue.pending.reduce((s,q)=>s+q.n,0)??0;
  const act=async(fn:()=>Promise<unknown>,done:string)=>{
    setError('');setNotice('');
    try{await fn();setNotice(done);loadOverview();}catch(e){setError((e as Error).message);}
  };

  const tabs:Array<[Tab,string,React.ReactNode,number?]>=[
    ['overview',L('Przegląd','Overview'),<LayoutDashboard size={15}/>],
    ['queue',L('Zgłoszenia','Submissions'),<ClipboardList size={15}/>,pending],
    ['moderators',say('Moderatorzy','Moderators','Модератори'),<ShieldCheck size={15}/>,overview?.queue.moderatorRequests],
    ['history',L('Historia decyzji','Decisions'),<History size={15}/>],
    ['users',L('Użytkownicy','Users'),<Users size={15}/>],
    ['comments',L('Komentarze','Comments'),<MessageSquare size={15}/>],
    ['coverage',L('Zasięg','Coverage'),<Signal size={15}/>],
    ['logs',L('Dziennik','Activity log'),<Activity size={15}/>],
    ['system',L('System','System'),<Server size={15}/>],
  ];

  return <section className="content-view admin-panel">
    <div className="page-heading">
      <div>
        <h1>{L('Panel administratora','Admin panel')}</h1>
        <p>{L(`Zalogowano jako ${user.nick}`,`Signed in as ${user.nick}`)}{overview?.system.version?` · BTMap ${overview.system.version}`:''}</p>
      </div>
      <button className="secondary-button" onClick={loadOverview}><RefreshCw size={15}/>{L('Odśwież','Refresh')}</button>
    </div>
    <nav className="admin-tabs" aria-label={L('Sekcje panelu','Panel sections')}>
      {tabs.map(([id,label,icon,badge])=><button key={id} className={tab===id?'selected':''} aria-current={tab===id?'page':undefined} onClick={()=>open(id)}>
        {icon}<span>{label}</span>{badge?<b>{badge}</b>:null}
      </button>)}
    </nav>
    {error&&<p className="form-error">{error}</p>}
    {notice&&<p className="admin-notice"><Check size={14}/>{notice}</p>}
    {tab==='overview'&&<OverviewTab overview={overview} L={L} onOpen={open}/>}
    {tab==='queue'&&<ModerationQueue stamp={stamp} onAddStation={onAddStation} onUpdate={()=>{onUpdate();loadOverview();}}/>}
    {tab==='moderators'&&<ModeratorsTab onUpdate={()=>{onUpdate();loadOverview();}}/>}
    {tab==='history'&&<HistoryTab L={L}/>}
    {tab==='users'&&<UsersTab me={user} L={L} act={act}/>}
    {tab==='comments'&&<CommentsTab L={L} act={act}/>}
    {tab==='coverage'&&<CoverageTab overview={overview} L={L} act={act}/>}
    {tab==='logs'&&<LogsTab L={L}/>}
    {tab==='system'&&<SystemTab overview={overview} L={L} act={act}/>}
  </section>;
}

type Lx=(pl:string,en:string)=>string;
type Act=(fn:()=>Promise<unknown>,done:string)=>Promise<void>;

function Card({label,value,sub,tone}:{label:string;value:React.ReactNode;sub?:React.ReactNode;tone?:'warn'|'good'}){
  return <div className={`admin-card${tone?` ${tone}`:''}`}><span>{label}</span><strong>{value}</strong>{sub&&<small>{sub}</small>}</div>;
}

function OverviewTab({overview,L,onOpen}:{overview:Overview|null;L:Lx;onOpen:(t:Tab)=>void}){
  if(!overview)return <p className="muted">{L('Wczytywanie…','Loading…')}</p>;
  const pending=overview.queue.pending.reduce((s,q)=>s+q.n,0);
  const towers=overview.towers.reduce((s,t)=>s+t.n,0);
  const coverage=overview.coverage.reduce((s,c)=>s+c.cells,0);
  return <>
    <div className="admin-grid">
      <button className="admin-card-link" onClick={()=>onOpen('queue')}><Card label={L('Czeka na moderację','Awaiting review')} value={formatNumber(pending)} tone={pending?'warn':'good'} sub={pending?overview.queue.pending.map(q=>`${typeName(q.type,L)}: ${q.n}`).join(' · '):L('Wszystko sprawdzone','All reviewed')}/></button>
      <button className="admin-card-link" onClick={()=>onOpen('users')}><Card label={L('Użytkownicy','Users')} value={formatNumber(overview.users.total)} sub={L(`+${overview.users.new7d} w 7 dni · ${overview.users.online} zalogowanych`,`+${overview.users.new7d} in 7 days · ${overview.users.online} signed in`)}/></button>
      <Card label={L('Stacje','Stations')} value={formatNumber(towers)} sub={overview.towers.map(t=>`${t.source}: ${formatNumber(t.n)}`).join(' · ')}/>
      <button className="admin-card-link" onClick={()=>onOpen('coverage')}><Card label={L('Kwadraty zasięgu','Coverage squares')} value={formatNumber(coverage)} sub={L(`${overview.coverage.length} operatorów`,`${overview.coverage.length} operators`)}/></button>
      <button className="admin-card-link" onClick={()=>onOpen('comments')}><Card label={L('Komentarze','Comments')} value={formatNumber(overview.content.comments)} sub={L(`+${overview.content.comments7d} w 7 dni · ${overview.content.photos} zdjęć`,`+${overview.content.comments7d} in 7 days · ${overview.content.photos} photos`)}/></button>
      <button className="admin-card-link" onClick={()=>onOpen('history')}><Card label={L('Decyzje (30 dni)','Decisions (30 days)')} value={formatNumber(overview.queue.approved30d+overview.queue.rejected30d)} sub={L(`${overview.queue.approved30d} zatwierdzonych · ${overview.queue.rejected30d} odrzuconych`,`${overview.queue.approved30d} approved · ${overview.queue.rejected30d} rejected`)}/></button>
      <Card label={L('Zmiany stacji (7 dni)','Station changes (7 days)')} value={formatNumber(overview.content.changes7d)}/>
      <button className="admin-card-link" onClick={()=>onOpen('system')}><Card label={L('Serwer','Server')} value={uptime(overview.system.uptimeSec)} sub={`${overview.system.memoryMb} MB RAM · ${L('baza','database')} ${overview.system.databaseMb} MB`}/></button>
    </div>
    <h2 className="admin-subheading">{L('Źródła danych','Data sources')}</h2>
    <SyncList overview={overview} L={L}/>
  </>;
}

function SyncList({overview,L,act}:{overview:Overview;L:Lx;act?:Act}){
  const m=overview.metadata;
  const rows:Array<[string,string,string,string|undefined]>=[
    ['uke',L('Wykaz stacji UKE','UKE station list'),m.ukeRegistryDate?L(`wykaz z ${m.ukeRegistryDate}`,`list of ${m.ukeRegistryDate}`):dateTime(m.ukeSyncAttemptAt),m.ukeSyncError],
    ['radiolines',L('Radiolinie UKE','UKE radio links'),m.radiolinesSnapshotDate?L(`${formatNumber(Number(m.radiolinesCount||0))} linii, stan na ${m.radiolinesSnapshotDate}`,`${formatNumber(Number(m.radiolinesCount||0))} links as of ${m.radiolinesSnapshotDate}`):'—',undefined],
    ['si2pem',L('Pomiary PEM (SI2PEM)','EMF measurements (SI2PEM)'),L(`sprawdzono ${dateTime(m.pemPlansCheckedAt)}`,`checked ${dateTime(m.pemPlansCheckedAt)}`),m.pemPlansError||undefined],
  ];
  return <div className="admin-list">{rows.map(([id,name,state,err])=>{
    const job=overview.jobs[id];
    const available=overview.system.syncs.includes(id);
    return <div className="admin-row" key={id}>
      <Database size={16}/>
      <div className="admin-row-main"><strong>{name}</strong><small>{job?.running?L('Synchronizacja trwa…','Sync running…'):state}{job?.error?` · ${job.error}`:err?` · ${err}`:''}{job?.finishedAt&&!job.running?L(` · ręcznie ${dateTime(job.finishedAt)}`,` · manual ${dateTime(job.finishedAt)}`):''}</small></div>
      {act&&<button className="secondary-button" disabled={!available||job?.running} onClick={()=>void act(()=>post(`/admin/sync/${id}`,{force:true}),L(`Uruchomiono: ${name}`,`Started: ${name}`))}><RefreshCw size={14}/>{L('Synchronizuj','Sync now')}</button>}
    </div>;
  })}</div>;
}

function HistoryTab({L}:{L:Lx}){
  const [status,setStatus]=useState<'ALL'|'APPROVED'|'REJECTED'>('ALL');
  const [items,setItems]=useState<HistoryItem[]|null>(null);
  useEffect(()=>{setItems(null);api<HistoryItem[]>(`/admin/history${status==='ALL'?'':`?status=${status}`}`).then(setItems).catch(()=>setItems([]));},[status]);
  return <>
    <div className="segmented admin-filter">{(['ALL','APPROVED','REJECTED'] as const).map(s=><button key={s} className={status===s?'selected':''} onClick={()=>setStatus(s)}>{s==='ALL'?L('Wszystkie','All'):s==='APPROVED'?L('Zatwierdzone','Approved'):L('Odrzucone','Rejected')}</button>)}</div>
    {!items?<p className="muted">{L('Wczytywanie…','Loading…')}</p>:!items.length?<p className="muted">{L('Brak rozpatrzonych zgłoszeń.','No reviewed submissions.')}</p>:
    <div className="table-scroll"><table className="data-table"><thead><tr><th>{L('Data','Date')}</th><th>{L('Rodzaj','Type')}</th><th>{L('Stacja','Station')}</th><th>{L('Autor','Author')}</th><th>{L('Decyzja','Decision')}</th></tr></thead>
      <tbody>{items.map(i=><tr key={i.id}><td>{formatDate(i.createdAt)}</td><td>{typeName(i.type,L)}</td><td>{i.type==='AVATAR'?'—':i.data?.address||i.data?.stationId||(i.type==='CELL'&&i.data?.cell?[i.data.cell.tech,i.data.cell.nodeId,i.data.cell.cellId].filter(v=>v!=null).join(' '):'—')}</td><td>{i.userNick||'—'}</td><td><span className={`status-tag${i.status==='APPROVED'?' approved':''}`}>{i.status==='APPROVED'?L('zatwierdzone','approved'):L('odrzucone','rejected')}</span>{i.moderator&&<small className="submission-reason muted">{L('Moderator','Moderator')}: {i.moderator}</small>}{(i.reason||i.reasonCode)&&<small className="submission-reason">{reasonOf(i.reasonCode,i.reason)}</small>}</td></tr>)}</tbody></table></div>}
  </>;
}

function UsersTab({me,L,act}:{me:User;L:Lx;act:Act}){
  const [q,setQ]=useState('');
  const [users,setUsers]=useState<AdminUser[]|null>(null);
  const load=useCallback(()=>{api<AdminUser[]>(`/admin/users?q=${encodeURIComponent(q)}`).then(setUsers).catch(()=>setUsers([]));},[q]);
  useEffect(()=>{const t=setTimeout(load,250);return ()=>clearTimeout(t);},[load]);
  const run=async(fn:()=>Promise<unknown>,done:string)=>{await act(fn,done);load();};
  const setRole=(u:AdminUser,role:string)=>run(()=>api(`/admin/users/${u.id}`,{method:'PATCH',body:JSON.stringify({role})}),L(`${u.nick}: rola ${role}`,`${u.nick}: role ${role}`));
  const setPoints=(u:AdminUser)=>{
    const value=window.prompt(L(`Punkty użytkownika ${u.nick}`,`Points of ${u.nick}`),String(u.points));
    if(value==null)return;
    void run(()=>api(`/admin/users/${u.id}`,{method:'PATCH',body:JSON.stringify({points:Number(value)})}),L(`${u.nick}: ${value} pkt`,`${u.nick}: ${value} points`));
  };
  return <>
    <div className="search-box admin-search"><Search size={15}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder={L('Szukaj po nicku lub e-mailu','Search by nick or e-mail')}/></div>
    {!users?<p className="muted">{L('Wczytywanie…','Loading…')}</p>:
    <div className="table-scroll"><table className="data-table"><thead><tr><th>{L('Użytkownik','User')}</th><th>{L('Rola','Role')}</th><th>{L('Punkty','Points')}</th><th>{L('Zgłoszenia','Submissions')}</th><th>{L('Komentarze','Comments')}</th><th>{L('Od','Since')}</th><th/></tr></thead>
      <tbody>{users.map(u=><tr key={u.id} className={u.role==='BLOCKED'?'admin-blocked':''}>
        <td><strong>{u.nick}</strong>{u.google?<span className="source-tag admin-tag">Google</span>:null}<small className="admin-email">{u.email}</small></td>
        <td><select value={u.role} disabled={u.id===me.id} onChange={e=>void setRole(u,e.target.value)} aria-label={L('Rola','Role')}>
          <option value="USER">{L('Użytkownik','User')}</option><option value="MODERATOR">Moderator</option><option value="ADMIN">{L('Administrator','Admin')}</option><option value="BLOCKED">{L('Zablokowany','Blocked')}</option>
        </select></td>
        <td><button className="link-button" onClick={()=>setPoints(u)}>{formatNumber(u.points)}</button></td>
        <td>{u.approved}/{u.submissions}</td>
        <td>{u.comments}</td>
        <td>{formatDate(u.createdAt)}</td>
        <td><div className="admin-actions">
          {u.id!==me.id&&u.role!=='BLOCKED'&&<button className="icon-button" title={L('Zablokuj','Block')} onClick={()=>window.confirm(L(`Zablokować ${u.nick}? Zostanie wylogowany ze wszystkich urządzeń.`,`Block ${u.nick}? They will be signed out everywhere.`))&&void setRole(u,'BLOCKED')}><Ban size={15}/></button>}
          {u.id!==me.id&&<button className="icon-button" title={L('Wyloguj ze wszystkich urządzeń','Sign out everywhere')} onClick={()=>void run(()=>post(`/admin/users/${u.id}/logout`,{}),L(`${u.nick}: wylogowano`,`${u.nick}: signed out`))}><LogOut size={15}/></button>}
        </div></td>
      </tr>)}</tbody></table></div>}
  </>;
}

function CommentsTab({L,act}:{L:Lx;act:Act}){
  const [items,setItems]=useState<AdminComment[]|null>(null);
  const load=()=>api<AdminComment[]>('/admin/comments').then(setItems).catch(()=>setItems([]));
  useEffect(()=>{void load();},[]);
  if(!items)return <p className="muted">{L('Wczytywanie…','Loading…')}</p>;
  if(!items.length)return <p className="muted">{L('Nie ma jeszcze komentarzy.','No comments yet.')}</p>;
  return <div className="admin-list">{items.map(c=><div className="admin-row" key={c.id}>
    <MessageSquare size={16}/>
    <div className="admin-row-main"><strong>{c.userNick} · {c.address||c.towerId}</strong><p>{c.text}</p>{c.photoUrl&&<a href={c.photoUrl} target="_blank" rel="noreferrer">{L('Zdjęcie','Photo')}</a>}<small>{dateTime(c.createdAt)}</small></div>
    <button className="icon-button danger" title={L('Usuń','Delete')} onClick={()=>window.confirm(L('Usunąć ten komentarz? Tego nie da się cofnąć.','Delete this comment? This cannot be undone.'))&&void act(()=>del(`/admin/comments/${c.id}`).then(load),L('Komentarz usunięty','Comment deleted'))}><Trash2 size={15}/></button>
  </div>)}</div>;
}

function CoverageTab({overview,L,act}:{overview:Overview|null;L:Lx;act:Act}){
  if(!overview)return <p className="muted">{L('Wczytywanie…','Loading…')}</p>;
  if(!overview.coverage.length)return <p className="muted">{L('Brak pomiarów zasięgu.','No coverage measurements yet.')}</p>;
  const max=Math.max(...overview.coverage.map(c=>c.cells));
  return <>
    <p className="admin-hint">{L('Kwadraty ~100 m z pomiarów aplikacji BTMap Mobile. Usunięcie danych operatora czyści jego warstwę na mapie zasięgu (np. po błędnych pomiarach).','~100 m squares from BTMap Mobile measurements. Deleting an operator clears its coverage layer (e.g. after bad measurements).')}</p>
    <div className="admin-list">{overview.coverage.map(c=><div className="admin-row" key={c.operator}>
      <Signal size={16}/>
      <div className="admin-row-main"><strong>{c.operator}</strong>
        <div className="admin-bar"><i style={{width:`${Math.max(2,c.cells/max*100)}%`}}/></div>
        <small>{L(`${formatNumber(c.cells)} kwadratów · ${formatNumber(c.samples)} pomiarów · ostatni ${formatDate(c.updated)}`,`${formatNumber(c.cells)} squares · ${formatNumber(c.samples)} samples · last ${formatDate(c.updated)}`)}</small></div>
      <button className="icon-button danger" title={L('Usuń pomiary operatora','Delete operator data')} onClick={()=>window.confirm(L(`Usunąć wszystkie pomiary zasięgu ${c.operator}? Tego nie da się cofnąć.`,`Delete all coverage data of ${c.operator}? This cannot be undone.`))&&void act(()=>del(`/admin/coverage/${encodeURIComponent(c.operator)}`),L(`Usunięto zasięg ${c.operator}`,`Deleted ${c.operator} coverage`))}><Trash2 size={15}/></button>
    </div>)}</div>
  </>;
}

const ACTION_LABELS:Record<string,[string,string]>={
  APPROVE:['zatwierdził zgłoszenie','approved a submission'],REJECT:['odrzucił zgłoszenie','rejected a submission'],
  'ZGŁOSZENIE':['wysłał zgłoszenie','sent a submission'],REGISTER_GOOGLE:['założył konto przez Google','signed up with Google'],
  ROLE_ADMIN:['nadał rolę administratora','made an admin'],ROLE_USER:['ustawił rolę użytkownika','set role user'],ROLE_BLOCKED:['zablokował konto','blocked an account'],
  ROLE_MODERATOR:['nadał rolę moderatora','made a moderator'],MOD_REQUEST:['prosi o rolę moderatora','asked for the moderator role'],MOD_GRANT:['nadał rolę moderatora','granted the moderator role'],MOD_REFUSE:['odmówił roli moderatora','refused the moderator role'],
  MOD_APPROVE:['zatwierdził zgłoszenie jako moderator','approved a submission as a moderator'],MOD_REJECT:['odrzucił zgłoszenie jako moderator','rejected a submission as a moderator'],MOD_FORWARD:['przekazał zgłoszenie administratorowi','passed a submission to the administrator'],
  MOD_UNDO:['cofnął swoją decyzję','undid their own decision'],MOD_TAKE_BACK:['cofnął decyzję moderatora','took a moderator’s decision back'],MOD_SUSPEND:['zawiesił moderatora','suspended a moderator'],MOD_RESTORE:['przywrócił moderatora','restored a moderator'],MOD_REMOVE:['odebrał rolę moderatora','took the moderator role away'],
  POINTS:['zmienił punkty','changed points'],LOGOUT_USER:['wylogował użytkownika','signed a user out'],DELETE_COMMENT:['usunął komentarz','deleted a comment'],
  DELETE_COVERAGE:['usunął pomiary zasięgu','deleted coverage data'],SYNC:['uruchomił synchronizację','started a sync'],CLEAR_CACHE:['wyczyścił pamięć podręczną','cleared the cache'],
};

function LogsTab({L}:{L:Lx}){
  const [items,setItems]=useState<LogEntry[]|null>(null);
  const [q,setQ]=useState('');
  useEffect(()=>{api<LogEntry[]>('/admin/logs').then(setItems).catch(()=>setItems([]));},[]);
  const shown=useMemo(()=>(items||[]).filter(l=>!q||`${l.userNick} ${l.action} ${l.target}`.toLowerCase().includes(q.toLowerCase())),[items,q]);
  if(!items)return <p className="muted">{L('Wczytywanie…','Loading…')}</p>;
  return <>
    <div className="search-box admin-search"><Search size={15}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder={L('Filtruj dziennik','Filter the log')}/></div>
    {!shown.length?<p className="muted">{L('Brak wpisów.','No entries.')}</p>:
    <div className="admin-list">{shown.map(l=>{const label=ACTION_LABELS[l.action];return <div className="admin-row compact" key={l.id}>
      <Activity size={14}/>
      <div className="admin-row-main"><strong>{l.userNick} <span className="muted">{label?L(label[0],label[1]):l.action}</span></strong><small>{l.target} · {dateTime(l.createdAt)}</small></div>
    </div>;})}</div>}
  </>;
}

function SystemTab({overview,L,act}:{overview:Overview|null;L:Lx;act:Act}){
  if(!overview)return <p className="muted">{L('Wczytywanie…','Loading…')}</p>;
  const s=overview.system;
  return <>
    <div className="admin-grid">
      <Card label={L('Wersja','Version')} value={s.version?`v${s.version}`:'—'} sub={`Node ${s.node}`}/>
      <Card label={L('Działa od','Uptime')} value={uptime(s.uptimeSec)}/>
      <Card label={L('Pamięć API','API memory')} value={`${s.memoryMb} MB`}/>
      <Card label={L('Baza danych','Database')} value={`${s.databaseMb} MB`} sub={L(`${formatNumber(overview.content.radiolines)} radiolinii`,`${formatNumber(overview.content.radiolines)} radio links`)}/>
      <Card label={L('Konta Google','Google accounts')} value={formatNumber(overview.users.google)} sub={L(`${overview.users.admins} adminów · ${overview.users.blocked} zablokowanych`,`${overview.users.admins} admins · ${overview.users.blocked} blocked`)}/>
    </div>
    <h2 className="admin-subheading">{L('Synchronizacje','Syncs')}</h2>
    <SyncList overview={overview} L={L} act={act}/>
    <h2 className="admin-subheading">{L('Konserwacja','Maintenance')}</h2>
    <div className="admin-list">
      <div className="admin-row"><RefreshCw size={16}/><div className="admin-row-main"><strong>{L('Wyczyść pamięć podręczną statystyk','Clear the statistics cache')}</strong><small>{L('Statystyki przeliczą się przy następnym otwarciu.','Statistics are recomputed on the next visit.')}</small></div>
        <button className="secondary-button" onClick={()=>void act(()=>post('/admin/cache/clear',{}),L('Pamięć podręczna wyczyszczona','Cache cleared'))}>{L('Wyczyść','Clear')}</button></div>
      <div className="admin-row"><X size={16}/><div className="admin-row-main"><strong>{L('Usuń wygasłe sesje','Remove expired sessions')}</strong><small>{L('Porządki w tabeli logowań.','Tidies the sign-in table.')}</small></div>
        <button className="secondary-button" onClick={()=>void act(()=>post('/admin/sessions/cleanup',{}),L('Wygasłe sesje usunięte','Expired sessions removed'))}>{L('Usuń','Remove')}</button></div>
      <div className="admin-row"><ShieldCheck size={16}/><div className="admin-row-main"><strong>{L('Kopia bazy','Database backup')}</strong><small>{L('Baza jest w /opt/btmap/data/btmap.sqlite na serwerze.','The database is /opt/btmap/data/btmap.sqlite on the server.')}</small></div></div>
    </div>
  </>;
}
