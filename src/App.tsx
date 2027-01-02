import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Map as MapIcon,ShieldCheck,Database,ChartNoAxesCombined,FolderDown,Sun,Moon,Plus,Minus,LocateFixed,Maximize,Radio,RadioTower,ArrowUpRight,SlidersHorizontal,PanelLeftClose,PanelLeftOpen,X,Info,ChevronRight,UserRound,List,Menu,RotateCcw,DatabaseZap,History,Route as RouteIcon,Crosshair,Radar,Compass,Languages,Settings as SettingsIcon,Signal,Sparkles} from 'lucide-react';
import type L from 'leaflet';
import MapView, { type HighlightedSector } from './components/MapView';
import BasemapPicker from './components/BasemapPicker';
import CoverageControl,{coverageTileUrl} from './components/CoverageControl';
import type {CoverageSelection} from './components/CoverageControl';
import FiltersPanel from './components/Filters';
import Search, { type SectorSelection } from './components/Search';
import TowerList from './components/TowerList';
import DetailsPanel from './components/DetailsPanel';
import ChangelogView from './components/ChangelogView';
import KmzView from './components/KmzView';
import {AuthDialog,ProfileDialog,SubmitDialog} from './components/Forms';
import {LogsView} from './components/LogsView';
import {DatabaseView,GuidesView,StatsView,readStatsCountry,statsSectionsFor,type StatsSection} from './components/Views';
import type {FlagCountry} from './components/CountryFlag';
import {AdminView} from './components/AdminPanel';
import {ModeratorPanel} from './components/ModeratorPanel';
import {Avatar,ProfileContext} from './components/Avatar';
import {UserProfileDialog} from './components/UserProfile';
import StationSubmissionDialog from './components/StationSubmissionDialog';
import TerrainProfileDialog from './components/TerrainProfileDialog';
import AreaEvaluationDialog from './components/AreaEvaluationDialog';
import SettingsDialog from './components/SettingsDialog';
import {useAuth} from './hooks/useAuth';
import {useTowers} from './hooks/useTowers';
import {usePemPlans} from './hooks/usePemPlans';
import {useRadiolines} from './hooks/useRadiolines';
import {api,formatNumber,post} from './lib/api';
import {DEFAULT_FILTERS,filterCount,readStored,saveStored} from './lib/constants';
import {getStoredBasemap} from './lib/basemaps';
import type {BasemapId} from './lib/basemaps';
import type {Bounds,Filters,Health,NodeLinkSuggestion,StationState,Theme,Tower,User,View} from './types';
import {I18nProvider, LANGS, detectLang, setSayLang, translations, type Lang, say } from './lib/i18n';
import {useFoundStations,useOwnStations,type FoundStation} from './hooks/useOwnStations';
import {FoundStationCard,FoundToggle} from './components/OwnStations';
import {OperatorButtons,SidebarOperator} from './components/OperatorPicker';
import {stateName} from './components/signIcon';
import {draftOf,type StationDraft} from './lib/routeDraft';
import {AppSettings, DEFAULT_SETTINGS, formatCoordinates, readSettings, saveSettings, startPlace} from './lib/settings';
import {COUNTRIES,countryAt,networksOf} from '../shared/countries';
import {fitsFilters} from '../shared/stationFilter';
import {pageAt,pageById} from '../shared/pages';

// "Mapa zasięgu" is the map with the crowdsourced coverage layer switched on.
const readCoverage=()=>pageAt(window.location.pathname)?.id==='coverage';
const readView=():View=>{
  const page=pageAt(window.location.pathname)?.id;
  if(page)return page==='coverage'?'map':page;
  // The admin panel has no address of its own.
  return window.history.state?.btmapView==='admin'?'admin':'map';
};
/** Address of a view; without a page of its own it is /btmap. */
const viewPath=(view:View)=>pageById(view)?.path??'/btmap';
/** For links inside the app: a plain click changes the view, any other (new tab, new window) is left to the browser. */
const onPlainClick=(action:()=>void)=>(e:React.MouseEvent)=>{if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();action();}};

export default function App(){
  const [theme,setTheme]=useState<Theme>(()=>{const stored=readStored<unknown>('btmap.theme',null);return stored==='light'?'light':'dark';});
  const [lang,setLang]=useState<Lang>(()=>{const stored=readStored<unknown>('btmap.lang',null);return LANGS.includes(stored as Lang)?stored as Lang:detectLang();});
  setSayLang(lang);
  const [settings,setSettings]=useState<AppSettings>(readSettings);
  const t = translations[lang];

  useEffect(()=>{saveStored('btmap.lang',lang);document.documentElement.lang=lang;},[lang]);
  useEffect(()=>{saveSettings(settings);},[settings]);

  const navItems=useMemo(()=>[
    {id:'map' as const,label:t.map,icon:MapIcon},
    {id:'coverage' as const,label:t.coverageMap,icon:Signal},
    {id:'database' as const,label:t.database,icon:Database},
    {id:'stats' as const,label:t.stats,icon:ChartNoAxesCombined},
    {id:'logs' as const,label:t.logs,icon:RouteIcon},
    {id:'kmz' as const,label:t.kmz,icon:FolderDown},
  ],[t]);
  const viewNames:Record<View,string>=useMemo(()=>({
    map:t.mapViewTitle,
    coverage:t.coverageMapTitle,
    database:t.databaseViewTitle,
    stats:t.statsViewTitle,
    kmz:t.kmzViewTitle,
    logs:t.logs,
    guides:t.guides,
    admin:t.admin,
    changelog:t.changelog,
  }),[t]);
  const [view,setView]=useState<View>(readView);
  const [statsSection,setStatsSection]=useState<StatsSection>('uke');
  // The statistics country (flag switch) decides which sections the side menu offers.
  const [statsCountry,setStatsCountryState]=useState<FlagCountry>(readStatsCountry);
  const setStatsCountry=(next:FlagCountry)=>{
    setStatsCountryState(next);
    if(!statsSectionsFor(next).includes(statsSection))setStatsSection('btmap');
  };
  const [statsExpanded,setStatsExpanded]=useState<boolean>(()=>readView()==='stats');
  const statsSubItems=useMemo(()=>[
    {id:'uke' as const,label:say('Rejestr UKE', 'UKE Registry')},
    {id:'radiolines' as const,label:say('Radiolinie UKE', 'UKE Microwave Links')},
    {id:'btmap' as const,label:statsCountry==='PL'?(say('Wewnętrzna baza', 'Internal Database')):(say('Stacje społeczności', 'Community stations'))},
    {id:'coverage' as const,label:say('Zasięg (pomiary)', 'Coverage (measured)')},
    {id:'contributors' as const,label:say('Najaktywniejsi', 'Top contributors', 'Найактивніші')},
    {id:'growth' as const,label:say('Nowe stacje i pasma', 'New Sites & Bands')},
    {id:'quality' as const,label:say('Jakość danych', 'Data Quality')},
  ].filter(item=>statsSectionsFor(statsCountry).includes(item.id)),[lang,statsCountry]);
  const [filters,setFilters]=useState<Filters>(DEFAULT_FILTERS);
  // Confirmed and unconfirmed stations on the map; none chosen means both.
  const [states,setStates]=useState<StationState[]>([]);
  const showConfirmed=!states.length||states.includes('confirmed'),showUnconfirmed=!states.length||states.includes('unconfirmed');
  const [showPem,setShowPem]=useState(false);
  const [showAzimuths,setShowAzimuths]=useState(false);
  const [showRadiolines,setShowRadiolines]=useState(false);
  const [showCoverage,setShowCoverage]=useState(readCoverage);
  const [coverage,setCoverage]=useState<CoverageSelection>({operator:'Play'});
  const [coverageVersion,setCoverageVersion]=useState('0');
  const [onlyNewRadiolines,setOnlyNewRadiolines]=useState(false);
  const [panel,setPanel]=useState<'filters'|'stations'|null>(null),[navCollapsed,setNavCollapsed]=useState(false),[mobileNav,setMobileNav]=useState(false);
  const [basemap,setBasemap]=useState<BasemapId>(getStoredBasemap);
  const [map,setMap]=useState<L.Map|null>(null),[bounds,setBounds]=useState<Bounds|null>(null),[selected,setSelected]=useState<Tower|null>(null);
  const [health,setHealth]=useState<Health|null>(null),[healthError,setHealthError]=useState(''),[query,setQuery]=useState(''),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0),[notice,setNotice]=useState('');
  const [dialog,setDialog]=useState<'auth'|'profile'|'submit'|'settings'|null>(null),[editTower,setEditTower]=useState<Tower|null>(null),[position,setPosition]=useState<[number,number]|null>(null),[locating,setLocating]=useState(false);
  const [createStationTower,setCreateStationTower]=useState<Tower|null|'blank'>(null);
  // A new station started from measurements in the log analyser, not from the middle of the map.
  /** Whose public profile is open. */
  const [profileNick,setProfileNick]=useState('');
  const [stationDraft,setStationDraft]=useState<StationDraft|null>(null);
  const [terrainTower, setTerrainTower] = useState<Tower | null>(null);
  const [terrainTarget, setTerrainTarget] = useState<[number, number] | null>(null);
  const [isPickingTerrainTarget, setIsPickingTerrainTarget] = useState(false);
  const [terrainSectorAzimuth, setTerrainSectorAzimuth] = useState<number | null>(null);

  const [evalTarget, setEvalTarget] = useState<[number, number] | null>(null);
  const [evalRadiusM, setEvalRadiusM] = useState<number>(500);
  const [isPickingEvalTarget, setIsPickingEvalTarget] = useState(false);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [highlightedSector, setHighlightedSector] = useState<HighlightedSector | null>(null);
  const [nodeLinkSuggestion, setNodeLinkSuggestion] = useState<NodeLinkSuggestion | null>(null);
  const getMapCenter = useCallback(() => { const c = map?.getCenter(); return c ? { lat: c.lat, lng: c.lng } : null; }, [map]);

  const openAreaEvaluation = (coords?: [number, number]) => {
    if (coords) {
      setEvalTarget(coords);
      setIsPickingEvalTarget(false);
    } else {
      setIsPickingEvalTarget(true);
      setPanel(null);
    }
  };
  const handleEvalTargetChange = (coords: [number, number]) => {
    setEvalTarget(coords);
    setIsPickingEvalTarget(false);
  };
  const handleCancelEvalPick = () => {
    setIsPickingEvalTarget(false);
  };
  const closeAreaEvaluation = () => {
    setEvalTarget(null);
    setIsPickingEvalTarget(false);
  };

  const openTerrainProfile = (tower: Tower) => {
    setTerrainTower(tower);
    setTerrainTarget(null);
    setTerrainSectorAzimuth(null);
    setIsPickingTerrainTarget(true);
  };
  const handleTerrainTargetChange = (coords: [number, number]) => {
    setTerrainTarget(coords);
    setIsPickingTerrainTarget(false);
  };
  const handleCancelPick = () => {
    setIsPickingTerrainTarget(false);
    if (!terrainTarget) {
      setTerrainTower(null);
    }
  };
  const closeTerrainProfile = () => {
    setTerrainTower(null);
    setTerrainTarget(null);
    setTerrainSectorAzimuth(null);
    setIsPickingTerrainTarget(false);
  };

  const terrainAzimuth = useMemo(() => {
    if (!terrainTower || !terrainTarget) return null;
    const dLat = (terrainTarget[0] - terrainTower.lat) * (Math.PI / 180);
    const dLng = (terrainTarget[1] - terrainTower.lng) * (Math.PI / 180);
    const y = Math.sin(dLng) * Math.cos(terrainTarget[0] * (Math.PI / 180));
    const x =
      Math.cos(terrainTower.lat * (Math.PI / 180)) * Math.sin(terrainTarget[0] * (Math.PI / 180)) -
      Math.sin(terrainTower.lat * (Math.PI / 180)) * Math.cos(terrainTarget[0] * (Math.PI / 180)) * Math.cos(dLng);
    return Math.round((Math.atan2(y, x) * (180 / Math.PI) + 360) % 360);
  }, [terrainTower, terrainTarget]);
  const {user,setUser,authenticate,logout}=useAuth();
  // The administrator's or the moderator's place in the menu, with what waits for them.
  const staff=user?.role==='ADMIN'||user?.role==='MODERATOR'?user.role:null;
  const staffName=staff==='ADMIN'?say('Administracja','Administration','Адміністрування'):say('Moderacja','Moderation','Модерація');
  const [waiting,setWaiting]=useState(0);
  const {result,loading,error}=useTowers(filters,bounds,query,view==='database'?'database':'map',page,refresh);
  const pem=usePemPlans(showPem&&view==='map',bounds,filters.operators,refresh);
  const pemCount=pem.data?.items.length??0;
  const pemUnit=pemCount===1?'pomiar':pemCount%10>=2&&pemCount%10<=4&&(pemCount%100<12||pemCount%100>14)?'pomiary':'pomiarów';
  const pemStatus=pem.loading?'Wczytywanie pomiarów SI2PEM…':pem.error?'Nie udało się wczytać pomiarów SI2PEM':!pem.data?.checkedAt?(pem.data?.error||'Wczytywanie z SI2PEM…'):pemCount===0?'Brak pomiarów SI2PEM w tym obszarze':`${pemCount} ${pemUnit} w obszarze${pem.data.hasMore?' · przybliż mapę, aby zobaczyć pozostałe':''}`;
  const radiolines=useRadiolines(showRadiolines&&view==='map',bounds,filters.operators,refresh,onlyNewRadiolines);
  const radiolinesStatus = (!onlyNewRadiolines && bounds && bounds.zoom < 8)
    ? (say('Przybliż mapę (Z8+), aby zobaczyć linie dosyłowe', 'Zoom in (Z8+) to view microwave links'))
    : radiolines.loading
    ? (say('Wczytywanie radiolinii…', 'Loading microwave links…'))
    : radiolines.data.length > 0
    ? t.radiolinesCount(radiolines.data.length)
    : t.radiolinesActive;
  const mapFrame=useRef<HTMLDivElement>(null);
  const pendingPlace=useRef<[number,number]|null>(null);
  const lastView=useRef(startPlace(settings));
  const mapReady=useCallback((instance:L.Map)=>{
    instance.setView(pendingPlace.current||lastView.current.center,pendingPlace.current?14:lastView.current.zoom);
    pendingPlace.current=null;setMap(instance);
  },[]);
  const boundsChanged=useCallback((value:Bounds)=>{
    lastView.current={center:[(value.minLat+value.maxLat)/2,(value.minLng+value.maxLng)/2],zoom:value.zoom};setBounds(value);
  },[]);
  useEffect(()=>{document.documentElement.dataset.theme=theme;saveStored('btmap.theme',theme);document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark'?'#08090b':'#f5f6f3');},[theme]);
  useEffect(()=>{saveStored('btmap.basemap',basemap);},[basemap]);
  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),7000);return()=>clearTimeout(timer);},[notice]);
  const loadHealth=useCallback(()=>{setHealthError('');api<Health>('/health').then(setHealth).catch(e=>setHealthError(e.message));},[]);
  useEffect(loadHealth,[loadHealth,refresh]);
  const [found,setFound]=useState<FoundStation|null>(null), [foundSector,setFoundSector]=useState<number|null>(null);
  const selectTower = useCallback((tower: Tower) => {
    if (isPickingEvalTarget) {
      handleEvalTargetChange([tower.lat, tower.lng]);
      return;
    }
    setSelected(tower);
    setFound(null);
    setPanel(null);
    if (terrainTower && terrainTower.id !== tower.id && !isPickingTerrainTarget) {
      closeTerrainProfile();
    }
    const url = new URL(window.location.href);
    // A station waiting for approval has no address anyone else could open.
    if (tower.waiting) url.searchParams.delete('station'); else url.searchParams.set('station', tower.id);
    window.history.replaceState({}, '', url);
  }, [terrainTower, isPickingTerrainTarget, isPickingEvalTarget]);
  const closeTower = () => {
    setSelected(null);
    setFound(null);
    setHighlightedSector(null);
    if (isPickingTerrainTarget) {
      handleCancelPick();
    }
    if (isPickingEvalTarget) {
      handleCancelEvalPick();
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('station');
    window.history.replaceState({}, '', url);
  };
  useEffect(()=>{if(view!=='map')return;const abort=new AbortController(),id=new URLSearchParams(window.location.search).get('station');if(id)api<Tower>(`/towers/${encodeURIComponent(id)}`,{signal:abort.signal}).then(selectTower).catch(e=>{if(e.name!=='AbortError')setNotice(e.message);});return()=>abort.abort();},[selectTower,view]);
  useEffect(()=>{
    const restore=()=>{const next=readView();setView(next);setShowCoverage(readCoverage());setPanel(null);setMobileNav(false);setSelected(null);if(next!=='map')setMap(null);};
    window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);
  },[]);
  useEffect(()=>{if(view==='changelog')document.getElementById('main-content')?.focus();},[view]);
  const pageId=view==='map'&&showCoverage?'coverage':view;
  const viewName=view==='admin'&&staff?staffName:viewNames[pageId];
  useEffect(()=>{document.title=(lang==='pl'&&pageById(pageId)?.title)||`${viewName} — BTMap`;},[pageId,lang,viewName]);
  useEffect(()=>{
    if(!staff){setWaiting(0);return;}
    const abort=new AbortController();
    const count=staff==='ADMIN'?api<{queue:{pending:Array<{n:number}>;moderatorRequests?:number}}>('/admin/overview',{signal:abort.signal}).then(o=>o.queue.pending.reduce((n,q)=>n+q.n,0)+(o.queue.moderatorRequests??0)):api<{total:number}>('/mod/queue',{signal:abort.signal}).then(q=>q.total);
    count.then(setWaiting).catch(()=>{if(!abort.signal.aborted)setWaiting(0);});
    return()=>abort.abort();
  },[staff,user?.id,refresh]);
  // The coverage layer can also be switched on and off on the map itself; the address follows it.
  useEffect(()=>{
    if(view!=='map')return;
    const url=new URL(window.location.href),path=viewPath(showCoverage?'coverage':'map');
    if(url.pathname!==path){url.pathname=path;window.history.replaceState(window.history.state,'',url);}
  },[view,showCoverage]);
  useEffect(()=>{
    if(map&&selected&&view==='map'){
      if(settings.smoothFlyTo&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
        map.flyTo([selected.lat,selected.lng],Math.max(map.getZoom(),14),{duration:0.65});
      }else{
        map.setView([selected.lat,selected.lng],Math.max(map.getZoom(),14));
      }
    }
  },[selected?.id,map,view,settings.smoothFlyTo]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dialog) {
        if (isPickingEvalTarget) {
          handleCancelEvalPick();
        } else if (evalTarget) {
          closeAreaEvaluation();
        } else if (isPickingTerrainTarget) {
          handleCancelPick();
        } else if (terrainTower || terrainTarget) {
          closeTerrainProfile();
        } else {
          closeTower();
          setPanel(null);
          setMobileNav(false);
        }
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [dialog, isPickingTerrainTarget, terrainTower, terrainTarget, isPickingEvalTarget, evalTarget]);
  const changeFilters=(value:Filters)=>{setFilters(value);setPage(0);};
  // The country in the middle of the map decides which operators, bands and regions the filters offer.
  const country=useMemo(()=>(bounds?countryAt((bounds.minLat+bounds.maxLat)/2,(bounds.minLng+bounds.maxLng)/2):countryAt(...lastView.current.center))??COUNTRIES.PL,[bounds]);
  // Stations of the user's own routes and their submissions waiting for approval.
  const [showFound,setShowFound]=useState<boolean>(()=>readStored('btmap.showFound',true));
  useEffect(()=>{saveStored('btmap.showFound',showFound);},[showFound]);
  const own=useOwnStations(user,view==='map'&&!showCoverage,!country.registry,refresh);
  // The filters of networks, technologies and bands hold for the unconfirmed stations too.
  const fits=(t:Tower)=>fitsFilters(t.operators,filters),fitsFound=(s:FoundStation)=>fitsFilters([{name:s.operator,bands:s.cells.map(c=>({tech:'LTE',band:c.band??''}))}],filters);
  const {shared,counts}=useFoundStations(user,view==='map'&&!showCoverage,!country.registry,refresh);
  const ownFound=useMemo(()=>showFound&&showUnconfirmed?own.found.filter(fitsFound):[],[own.found,showFound,showUnconfirmed,filters]);
  const ownWaiting=useMemo(()=>showUnconfirmed?own.waiting.filter(fits):[],[own.waiting,showUnconfirmed,filters]);
  // Of a station both on the user's own routes and on those of others, the user's own is shown.
  const usersFound=useMemo(()=>{const mine=new Set(own.found.map(s=>s.id));return showUnconfirmed?shared.filter(s=>!mine.has(s.id)&&fitsFound(s)):[];},[shared,own.found,showUnconfirmed,filters]);
  const allFound=useMemo(()=>[...ownFound,...usersFound],[ownFound,usersFound]);
  // What the count and the list next to the map hold: with the confirmed ones hidden, the unconfirmed in view.
  const inView=useMemo(()=>{
    if(showConfirmed||!bounds)return{items:result.items,total:result.total,hasMore:result.hasMore};
    const near=(p:{lat:number;lng:number})=>p.lat>=bounds.minLat&&p.lat<=bounds.maxLat&&p.lng>=bounds.minLng&&p.lng<=bounds.maxLng;
    const items=[...ownWaiting.filter(near),...allFound.filter(s=>near(s.estimate)).map(s=>({...draftOf(s,s.estimate).station,id:s.id,stationId:stateName(s.shared?'users':'log'),address:`${s.operator} ${s.node}`}) as Tower)];
    return{items,total:items.length,hasMore:false};
  },[showConfirmed,bounds,result,ownWaiting,allFound,lang]);
  const pickFound=useCallback((s:FoundStation|null)=>{
    setFound(s);setFoundSector(null);
    if(s){setSelected(null);setHighlightedSector(null);setPanel(null);const url=new URL(window.location.href);url.searchParams.delete('station');window.history.replaceState({},'',url);}
  },[]);
  const openListed=(t:Tower)=>{const s=allFound.find(f=>f.id===t.id);if(s)pickFound(s);else selectTower(t);};
  const showModerators=async()=>{
    try{setUser(await post<User>('/my/profile',{shareFound:true}));setNotice(say('Moderatorzy widzą teraz stacje z twoich tras, bez twojego nicku i tras. Wyłączysz to, edytując profil.','Moderators now see the stations of your routes, without your nick or the routes. To stop it, edit your profile.','Модератори тепер бачать станції з ваших маршрутів, без вашого ніка та маршрутів. Вимкнути це можна, редагуючи профіль.'));}
    catch(e){setNotice((e as Error).message);}
  };
  // Gone from the list (added, switched off, signed out): its card goes too.
  useEffect(()=>{if(found&&!allFound.some(s=>s.id===found.id))pickFound(null);},[allFound,found,pickFound]);
  useEffect(()=>{if(selected?.waiting&&!own.waiting.some(t=>t.id===selected.id))setSelected(null);},[own.waiting,selected]);
  // The station stays in sight next to its card, or above it on a phone.
  useEffect(()=>{
    if(!map||!found)return;
    const size=map.getSize(),narrow=window.innerWidth<=1000,at:[number,number]=[found.estimate.lat,found.estimate.lng];
    const zoom=Math.max(map.getZoom(),14),spot=map.project(at,zoom).add(narrow?[0,size.y*0.26]:[Math.min(210,size.x*0.15),0]);
    const centre=map.unproject(spot,zoom);
    if(settings.smoothFlyTo&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)map.flyTo(centre,zoom,{duration:0.5});else map.setView(centre,zoom);
  },[found?.id,map]);
  useEffect(()=>{
    // Choices that do not exist in the new country would hide every station there.
    setFilters(f=>{
      const operators=f.operators.filter(o=>country.operators.some(c=>c.name===o));
      const bands=f.bands.filter(b=>country.bands.includes(b));
      const province=country.provinces.includes(f.province)?f.province:'';
      const techs=f.techs.filter(x=>country.techs.includes(x));
      const source=country.registry?f.source:'ALL';
      return operators.length===f.operators.length&&bands.length===f.bands.length&&techs.length===f.techs.length&&province===f.province&&source===f.source
        ?f:{...f,operators,bands,techs,province,source};
    });
    if(!country.features.pem)setShowPem(false);
    if(!country.features.radiolines)setShowRadiolines(false);
    if(!country.features.coverage)setShowCoverage(false);
  },[country]);
  const changeView=(next:View)=>{
    if(next!=='map'){setSelected(null);setMap(null);}
    if(next!==view){const url=new URL(window.location.href);url.pathname=viewPath(next);url.hash='';if(next!=='map')url.searchParams.delete('station');window.history.pushState({...window.history.state,btmapView:next},'',url);}
    setView(next);setPanel(null);setMobileNav(false);
  };
  /** The map with or without the coverage layer. Each has its own address, so "back" leads from one to the other. */
  const openMap=(withCoverage:boolean)=>{
    if(view==='map'&&showCoverage!==withCoverage)window.history.pushState(window.history.state,'',window.location.href);
    changeView('map');setShowCoverage(withCoverage);
  };
  const openOnMap=(tower:Tower)=>{pendingPlace.current=[tower.lat,tower.lng];changeView('map');selectTower(tower);};
  const togglePanel=(next:'filters'|'stations')=>{closeTower();setPanel(panel===next?null:next);};
  const locate=()=>{
    if(!navigator.geolocation){setNotice('Wpisz miejscowość w wyszukiwarce — ta przeglądarka nie udostępnia lokalizacji.');return;}
    setLocating(true);
    navigator.geolocation.getCurrentPosition(p=>{
      setPosition([p.coords.latitude,p.coords.longitude]);
      if(settings.smoothFlyTo&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
        map?.flyTo([p.coords.latitude,p.coords.longitude],14);
      }else{
        map?.setView([p.coords.latitude,p.coords.longitude],14);
      }
      setLocating(false);
    },()=>{setLocating(false);setNotice('Nie udało się pobrać lokalizacji. Sprawdź zgodę przeglądarki lub wyszukaj miejscowość.');},{enableHighAccuracy:true,timeout:12000});
  };
  // On opening the map, ask for the location once (the browser's own prompt); with consent the map
  // flies to the user, on later visits too. A shared station link keeps its own view.
  const autoLocated=useRef(false);
  useEffect(()=>{
    if(!map||view!=='map'||autoLocated.current||!navigator.geolocation)return;
    autoLocated.current=true;
    if(new URLSearchParams(window.location.search).get('station'))return;
    const go=()=>navigator.geolocation.getCurrentPosition(p=>{
      setPosition([p.coords.latitude,p.coords.longitude]);
      map.setView([p.coords.latitude,p.coords.longitude],14);
    },()=>{},{enableHighAccuracy:false,timeout:10000,maximumAge:300000});
    const asked=readStored<boolean>('btmap.geoAsked',false);
    const perms=(navigator as Navigator&{permissions?:Permissions}).permissions;
    if(!perms?.query){if(!asked){saveStored('btmap.geoAsked',true);go();}return;}
    perms.query({name:'geolocation' as PermissionName}).then(st=>{
      if(st.state==='granted')go();
      else if(st.state==='prompt'&&!asked){saveStored('btmap.geoAsked',true);go();}
    }).catch(()=>{});
  },[map,view]);
  const openSubmit=(tower:Tower)=>{setEditTower(tower);setDialog(user?'submit':'auth');};
  const openCreateStation=(tower:Tower|null)=>{
    setStationDraft(null);
    setCreateStationTower(tower||'blank');
  };
  const handleAuth=async(mode:'login'|'register'|'google',data:unknown)=>{
    const u=await authenticate(mode,data);
    if(editTower){
      setCreateStationTower(editTower);
      setEditTower(null);
    }
    return u;
  };
  const fullscreen=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await mapFrame.current?.requestFullscreen();}catch{setNotice(t.fullscreenUnavailable);}};
  const basemapError=useCallback((message:string)=>{setBasemap('osm');setNotice(message);},[]);
  const filterTotal=filterCount(filters)+(view==='map'&&!showCoverage?states.length:0)+(showPem&&view==='map'?1:0)+(showAzimuths&&view==='map'?1:0)+(showRadiolines&&view==='map'?1:0);
  // On the coverage map the choice is the network whose coverage is drawn; elsewhere it filters the stations.
  const coverageShown=view==='map'&&showCoverage;
  const operatorChoice={networks:networksOf(country).map(o=>o.name),chosen:coverageShown?[coverage.operator]:filters.operators,single:coverageShown,
    onChange:(chosen:string[])=>coverageShown?setCoverage({operator:chosen[0]??coverage.operator,style:coverage.style}):changeFilters({...filters,operators:chosen})};
  const filterPanel=<aside className="floating-panel filter-drawer" aria-labelledby="station-filters-title">
    <div className="filter-drawer-heading"><h2 id="station-filters-title">{view==='map'?t.filterMapTitle:t.filterStationTitle}</h2><span className="filter-data-source"><DatabaseZap size={13} aria-hidden="true"/>{filters.source==='UKE'?t.filterSourceUke:filters.source==='BTMAP'?'BTMap':t.filterSourceAll}{showPem&&view==='map'?' · SI2PEM':''}{showRadiolines&&view==='map'?' · Radiolinie':''}</span><button className="icon-button" aria-label={t.close} onClick={()=>setPanel(null)}><X size={18}/></button></div>
    <div className="panel-scroll"><FiltersPanel filters={filters} onChange={changeFilters} pemEnabled={showPem} onPemChange={view==='map'?setShowPem:undefined} pemStatus={pemStatus} azimuthsEnabled={showAzimuths} onAzimuthsChange={view==='map'?setShowAzimuths:undefined} radiolinesEnabled={showRadiolines} onRadiolinesChange={view==='map'?setShowRadiolines:undefined} radiolinesStatus={radiolinesStatus} onlyNewRadiolines={onlyNewRadiolines} onOnlyNewRadiolinesChange={view==='map'?setOnlyNewRadiolines:undefined} country={country} states={states} onStatesChange={view==='map'&&!showCoverage?setStates:undefined} toAdd={counts[country.code]} viewer={!user?'guest':user.role==='ADMIN'?'admin':user.role==='MODERATOR'&&!user.modSuspended?'moderator':'user'}/></div>
    <div className="filter-drawer-footer"><p className="filter-results" role="status">{loading?t.filterLoading:error?t.filterLoadError:<><strong>{formatNumber(view==='map'?Math.min(inView.total, 1000):result.total)}</strong> {view==='database'?t.filterResultsInDb(''):t.filterResultsInArea('')}</>}</p><div className="filter-drawer-actions"><button className="filter-reset" disabled={!filterTotal} onClick={()=>{changeFilters(DEFAULT_FILTERS);if(view==='map'){setStates([]);setShowPem(false);setShowAzimuths(false);setShowRadiolines(false);}}}><RotateCcw size={14}/>{t.clear}{filterTotal>0&&<span>{filterTotal}</span>}</button><button className="primary-button" onClick={()=>setPanel(null)}>{t.ready}</button></div></div>
  </aside>;

  return <I18nProvider lang={lang} setLang={setLang}><ProfileContext.Provider value={setProfileNick}>
    <div className={`app-layout ${navCollapsed?'nav-compact':''} ${mobileNav?'nav-open':''}`}>
    <a className="skip-link" href="#main-content">{t.skipLink}</a>
    {mobileNav&&<button className="nav-scrim" aria-label={t.closeNav} onClick={()=>setMobileNav(false)}/>}
    <aside className="app-sidebar" aria-label={t.appMenu}>
      <button className="sidebar-brand" onClick={()=>changeView('map')} aria-label={t.brandAria}><span className="sidebar-brand-symbol"><Radio size={25}/></span><span className="sidebar-wordmark">btmap<span>.</span></span><span className="sidebar-version">v2</span></button>
      <nav className="side-nav" aria-label={t.mainNav}>{navItems.map(item=>item.id==='stats'?<div key={item.id} className={`side-nav-group ${statsExpanded?'is-expanded':''}`}><a href={viewPath('stats')} className={view===item.id?'active':''} aria-current={view===item.id?'page':undefined} aria-expanded={statsExpanded} title={item.label} onClick={onPlainClick(()=>{if(view!=='stats'){changeView('stats');setStatsExpanded(true);}else{setStatsExpanded(prev=>!prev);}})}><item.icon size={19}/><span>{item.label}</span></a>{statsExpanded&&<div className="side-subnav" role="group" aria-label={item.label}>{statsSubItems.map(sub=>{const isSubActive=view==='stats'&&statsSection===sub.id;return <button key={sub.id} type="button" className={`side-subnav-item ${isSubActive?'active':''}`} onClick={()=>{setStatsSection(sub.id);if(view!=='stats')changeView('stats');else setMobileNav(false);}}><span>{sub.label}</span></button>;})}</div>}</div>:(()=>{
        const active=item.id==='coverage'?view==='map'&&showCoverage:item.id==='map'?view==='map'&&!showCoverage:view===item.id;
        return <a key={item.id} href={viewPath(item.id)} className={active?'active':''} aria-current={active?'page':undefined} title={item.label} onClick={onPlainClick(()=>item.id==='map'||item.id==='coverage'?openMap(item.id==='coverage'):changeView(item.id))}><item.icon size={19}/><span>{item.label}</span>{active&&<span className="nav-active-dot"/>}</a>;
      })())}{staff&&<button type="button" className={view==='admin'?'active':''} aria-current={view==='admin'?'page':undefined} title={staffName} onClick={()=>changeView('admin')}><ShieldCheck size={19}/><span>{staffName}</span>{waiting>0&&<b className="nav-count">{waiting>99?'99+':waiting}</b>}</button>}</nav>
      <div className="sidebar-bottom"><a className="sidebar-about" href="/btmap/changelog" title="Changelog" aria-current={view==='changelog'?'page':undefined} onClick={onPlainClick(()=>changeView('changelog'))}><History size={18}/><span>Changelog</span></a><a className="sidebar-about" href={viewPath('guides')} title={t.guides} aria-current={view==='guides'?'page':undefined} onClick={onPlainClick(()=>changeView('guides'))}><Info size={18}/><span>{t.guides}</span></a><button className="sidebar-about" title={t.settings} onClick={()=>setDialog('settings')}><SettingsIcon size={18}/><span>{t.settings}</span></button>{(view==='map'||view==='database')&&<SidebarOperator {...operatorChoice}/>}<div className="sidebar-lang-wrap"><button type="button" className="sidebar-about sidebar-lang-compact-btn" onClick={()=>setLang(LANGS[(LANGS.indexOf(lang)+1)%LANGS.length])} title={t.switchLanguage} aria-label={t.switchLanguage}><Languages size={18}/><span className="sidebar-lang-compact-badge">{lang.toUpperCase()}</span></button><div className="sidebar-lang-toggle" title={t.switchLanguage}><Languages size={17} className="sidebar-lang-icon"/><span className="sidebar-lang-text">{t.language}</span><div className="lang-toggle-pills" role="group" aria-label={t.language}><button type="button" className={`lang-pill ${lang==='pl'?'is-active':''}`} onClick={()=>setLang('pl')} aria-pressed={lang==='pl'} title="Polski (PL)">PL</button><button type="button" className={`lang-pill ${lang==='en'?'is-active':''}`} onClick={()=>setLang('en')} aria-pressed={lang==='en'} title="English (ENG)">ENG</button><button type="button" className={`lang-pill ${lang==='uk'?'is-active':''}`} onClick={()=>setLang('uk')} aria-pressed={lang==='uk'} title="Українська (UKR)">UKR</button></div></div></div><div className="sidebar-account"><button onClick={()=>setDialog(user?'profile':'auth')} title={user?t.account:t.signIn}>{user?<Avatar nick={user.nick} src={user.avatarPending??user.avatar} className="sidebar-avatar"/>:<span className="sidebar-avatar"><UserRound size={19}/></span>}<span><strong>{user?user.nick:t.signIn}</strong><small>{user?t.account:t.accountDesc}</small></span><ArrowUpRight size={16}/></button></div></div>
    </aside>
    <section className="app-main">
      <header className="workspace-header"><div className="workspace-heading"><button className="icon-button desktop-nav-toggle" aria-label={navCollapsed?t.expandNav:t.collapseNav} onClick={()=>setNavCollapsed(!navCollapsed)}>{navCollapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</button><button className="icon-button mobile-nav-toggle" aria-label={t.openNav} onClick={()=>setMobileNav(!mobileNav)}><Menu size={21}/></button><span className="breadcrumb-parent">{view==='changelog'?'BTMap':t.breadcrumbParent}</span><ChevronRight className="breadcrumb-chevron" size={14}/><h1>{viewName}</h1></div><div className="workspace-actions"><button className="icon-button" onClick={()=>setDialog('settings')} aria-label={t.settings} title={t.settings}><SettingsIcon size={19}/></button><button className="icon-button theme-toggle" onClick={()=>setTheme(theme==='dark'?'light':'dark')} aria-label={theme==='dark'?t.themeLight:t.themeDark}>{theme==='dark'?<Sun size={19}/>:<Moon size={19}/>}</button></div></header>
      <main id="main-content" className="workspace-body" tabIndex={-1}>
        {view==='map'?<div className={`map-workspace ${selected?'has-details':''} ${panel?'has-drawer':''} ${found?'has-own-card':''}`} ref={mapFrame}>
          <MapView
            theme={theme}
            basemap={basemap}
            onBasemapError={basemapError}
            // The coverage map shows measured coverage only; stations would cover it.
            items={showCoverage || !showConfirmed ? [] : result.items}
            selected={selected}
            onSelect={selectTower}
            onBounds={boundsChanged}
            onReady={mapReady}
            radiolines={showRadiolines ? radiolines.data : []}
            coverageUrl={showCoverage ? coverageTileUrl(coverage, coverageVersion) : undefined}
            position={position}
            pemPlans={showPem?pem.data?.items:[]}
            terrainTower={terrainTower}
            terrainTarget={terrainTarget}
            terrainAzimuth={terrainSectorAzimuth ?? terrainAzimuth}
            onTerrainTargetChange={handleTerrainTargetChange}
            isPickingTerrainTarget={isPickingTerrainTarget}
            evalTarget={evalTarget}
            evalRadiusM={evalRadiusM}
            onEvalTargetChange={handleEvalTargetChange}
            isPickingEvalTarget={isPickingEvalTarget}
            showAzimuths={showAzimuths}
            highlightedSector={highlightedSector}
            settings={settings}
            own={showCoverage?undefined:{found:allFound,waiting:ownWaiting,picked:found,sector:foundSector,onPick:pickFound,selected:selected?.id,onSelect:selectTower}}
          />
          {highlightedSector && (
            <div className="sector-highlight-banner" role="status">
              <Radio size={16} className="sector-highlight-pulse" />
              <span className="sector-highlight-text">
                <strong>{t.sectorHighlightTitle}</strong>
                {highlightedSector.sectorNum ? ` · Sektor ${highlightedSector.sectorNum}` : ''}
                {` (${highlightedSector.azimuth}°)`}
                {highlightedSector.cellId ? ` · CID ${highlightedSector.cellId}` : ''}
                {highlightedSector.eci ? ` · ECI ${highlightedSector.eci}` : ''}
                {highlightedSector.nci ? ` · NCI ${highlightedSector.nci}` : ''}
              </span>
              <button
                type="button"
                className="sector-highlight-close"
                onClick={() => setHighlightedSector(null)}
                aria-label={t.clearSectorHighlight}
                title={t.clearSectorHighlight}
              >
                <X size={15} />
              </button>
            </div>
          )}
          {isPickingTerrainTarget && (
            <div className="tp-pick-banner" role="status">
              <Crosshair size={18} className="tp-pulse-icon" />
              <span>{t.terrainPickBanner(terrainTower?.stationId || terrainTower?.id || '')}</span>
              <button type="button" className="tp-pick-cancel" onClick={handleCancelPick}>{t.cancel}</button>
            </div>
          )}
          {isPickingEvalTarget && (
            <div className="ae-pick-banner" role="status">
              <Radar size={18} className="ae-pulse-radar" />
              <span>{t.evalPickBanner}</span>
              <button type="button" className="ae-pick-cancel" onClick={handleCancelEvalPick}>{t.cancel}</button>
            </div>
          )}
          <div className="map-hud"><div className="map-operators"><OperatorButtons {...operatorChoice}/></div>{!showCoverage&&<button className="map-summary" aria-label={t.stationsInArea} aria-expanded={panel==='stations'} onClick={()=>togglePanel('stations')}><Radio size={17}/><strong>{loading?'…':formatNumber(Math.min(inView.total, 1000))}</strong><span>{t.locationsCount}</span><span className="hud-divider"/><span className="hud-source">{!country.registry||filters.source==='BTMAP'?'BTMap':filters.source==='UKE'?'UKE':'BTMap + UKE'}</span><List size={16}/></button>}<div className="map-coordinates">{bounds?<><span>{t.mapCenter}</span>{formatCoordinates((bounds.minLat+bounds.maxLat)/2, (bounds.minLng+bounds.maxLng)/2, settings.coordFormat)}<span className="coordinate-zoom">Z{bounds.zoom}</span></>:t.mapLoading}</div>{!showCoverage&&!country.registry&&own.found.length>0&&<FoundToggle count={own.found.filter(s=>s.country===country.code).length} on={showFound} onChange={setShowFound}/>}</div>
          <div className={`map-searchbar ${isSearchActive ? 'search-active' : ''}`}>
            <Search
              getCenter={getMapCenter}
              onSelect={(tower, sector, nodeLink) => {
                selectTower(tower);
                setNodeLinkSuggestion(nodeLink ?? null);
                if (sector) {
                  setHighlightedSector({
                    towerId: tower.id,
                    ...sector,
                  });
                  if (settings.smoothFlyTo && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    map?.flyTo([tower.lat, tower.lng], Math.max(map?.getZoom() || 14, 16), { duration: 0.75 });
                  } else {
                    map?.setView([tower.lat, tower.lng], Math.max(map?.getZoom() || 14, 16));
                  }
                } else {
                  setHighlightedSector(null);
                }
              }}
              onPlace={(lat,lng)=>{
                closeTower();
                setPanel(null);
                if(settings.smoothFlyTo&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
                  map?.flyTo([lat,lng],14);
                }else{
                  map?.setView([lat,lng],14);
                }
              }}
              onError={setNotice}
              onActiveChange={setIsSearchActive}
            />
            <div className="map-searchbar-actions">
              {country.features.coverage&&<button
                type="button"
                className={`filter-trigger is-compactable ${showCoverage ? 'selected' : ''}`}
                onClick={() => setShowCoverage(prev => !prev)}
                aria-pressed={showCoverage}
                aria-label={say('Mapa zasięgu', 'Coverage map')}
                title={showCoverage ? (say('Ukryj mapę zasięgu', 'Hide coverage')) : (say('Pokaż zasięg zmierzony przez użytkowników', 'Show crowdsourced coverage'))}
              >
                <Signal size={17} />
                <span>{say('Zasięg', 'Coverage')}</span>
              </button>}
              {country.features.radiolines&&<button
                type="button"
                className={`filter-trigger is-compactable ${showRadiolines ? 'selected' : ''}`}
                onClick={() => setShowRadiolines(prev => !prev)}
                aria-pressed={showRadiolines}
                aria-label={say('Linie radiowe UKE', 'UKE Microwave Links')}
                title={showRadiolines ? (say('Ukryj linie radiowe', 'Hide microwave links')) : (say('Pokaż linie radiowe (dosył UKE)', 'Show microwave links'))}
              >
                <Radio size={17} />
                <span>{say('Radiolinie', 'Links')}</span>
                {showRadiolines && radiolines.data.length > 0 && <b>{radiolines.data.length}</b>}
              </button>}
              {country.features.areaEvaluation&&<button
                type="button"
                className={`filter-trigger is-compactable ${evalTarget || isPickingEvalTarget ? 'selected' : ''}`}
                onClick={() => {
                  if (evalTarget || isPickingEvalTarget) {
                    closeAreaEvaluation();
                  } else if (selected) {
                    openAreaEvaluation([selected.lat, selected.lng]);
                  } else {
                    setIsPickingEvalTarget(true);
                    setPanel(null);
                    setSelected(null);
                    setNotice(t.evalNoticePick);
                  }
                }}
                aria-label={t.audit}
                title={t.auditTooltip}
              >
                <Radar size={17} />
                <span>{t.audit}</span>
              </button>}
              <button
                type="button"
                className={`filter-trigger ${panel==='filters'||filterTotal?'selected':''}`}
                onClick={()=>togglePanel('filters')}
                aria-expanded={panel==='filters'}
                aria-label={t.filters}
                title={t.filters}
              >
                <SlidersHorizontal size={17}/>
                <span>{t.filters}</span>
                {filterTotal>0&&<b>{filterTotal}</b>}
              </button>
              <button
                type="button"
                className="filter-trigger is-primary"
                onClick={() => openCreateStation(null)}
                aria-label={t.addStation}
                title={t.addStationTooltip}
              >
                <RadioTower size={17} />
                <span>{t.addStation}</span>
              </button>
            </div>
          </div>
          {error&&<div className="map-error" role="alert">{error}<button onClick={()=>setRefresh(r=>r+1)}>{t.retry}</button></div>}
          {((showPem || showAzimuths || showRadiolines || showCoverage) && !panel && !selected) && (
            <div className="map-status-stack">
              {showCoverage && <CoverageControl country={country.code} value={coverage} onChange={setCoverage} onVersion={setCoverageVersion}/>}
              {showAzimuths && <div className="azimuth-map-status" role="status"><Compass size={13} aria-hidden="true"/><span>{bounds&&bounds.zoom<14?t.azimuthsZoomHint:t.azimuthsActive}</span></div>}
              {showRadiolines && (
                <div className="radioline-map-status" role="status">
                  <Radio size={13} aria-hidden="true"/>
                  <span>{radiolinesStatus}</span>
                  <button
                    type="button"
                    style={{ marginLeft: '8px', fontSize: '11px', padding: '2px 8px', borderRadius: '12px', border: onlyNewRadiolines ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.2)', background: onlyNewRadiolines ? 'rgba(16,185,129,0.25)' : 'transparent', color: onlyNewRadiolines ? '#10b981' : 'inherit', cursor: 'pointer' }}
                    onClick={() => setOnlyNewRadiolines(prev => !prev)}
                    title={say('Przełącz widok: tylko nowe radiolinie z ostatniego wykazu UKE', 'Toggle only new microwave links from latest UKE registry')}
                  >
                    {onlyNewRadiolines ? (say('★ Tylko nowe', '★ Only new')) : (say('Wszystkie', 'All'))}
                    {health?.stats.radiolines && ` (${new Intl.NumberFormat(lang === 'pl' ? 'pl-PL' : 'en', { notation: 'compact' }).format(onlyNewRadiolines ? health.stats.radiolines.new : health.stats.radiolines.total)})`}
                  </button>
                </div>
              )}
              {showPem && <div className="pem-map-status" role="status"><i aria-hidden="true"/>{pemStatus}{(pem.error||pem.data?.error)&&<button onClick={()=>setRefresh(r=>r+1)}>{t.retry}</button>}</div>}
            </div>
          )}
          <div className="map-tools">
            <div className="map-control-group"><button aria-label={t.zoomIn} title={t.zoomIn} onClick={()=>map?.zoomIn()}><Plus size={20}/></button><button aria-label={t.zoomOut} title={t.zoomOut} onClick={()=>map?.zoomOut()}><Minus size={20}/></button></div>
            <button
              type="button"
              className={`map-tool ${evalTarget || isPickingEvalTarget ? 'active' : ''}`}
              aria-label={t.audit}
              title={t.auditTooltip}
              onClick={() => {
                if (evalTarget || isPickingEvalTarget) {
                  closeAreaEvaluation();
                } else if (selected) {
                  openAreaEvaluation([selected.lat, selected.lng]);
                } else {
                  setIsPickingEvalTarget(true);
                  setPanel(null);
                  setSelected(null);
                  setNotice(t.evalNoticePick);
                }
              }}
            >
              <Radar size={19} />
            </button>
            <button className="map-tool" aria-label={t.myLocation} title={t.myLocation} disabled={locating} onClick={locate}><LocateFixed size={20}/></button>
            <button
              className="map-tool"
              aria-label={t.addStation}
              title={t.addStationTooltip}
              onClick={() => openCreateStation(null)}
            >
              <RadioTower size={19} />
            </button>
            <button
              type="button"
              className={`map-tool ${showRadiolines ? 'active' : ''}`}
              aria-label={say('Linie radiowe UKE', 'Microwave links')}
              title={showRadiolines ? (say('Ukryj linie radiowe', 'Hide microwave links')) : (say('Pokaż linie radiowe', 'Show microwave links'))}
              onClick={() => setShowRadiolines(!showRadiolines)}
            >
              <Radio size={19} />
            </button>
            <button className="map-tool fullscreen-tool" aria-label={t.fullscreen} title={t.fullscreen} onClick={()=>void fullscreen()}><Maximize size={19}/></button>
          </div>
          <BasemapPicker value={basemap} onChange={setBasemap}/>
          {!showCoverage&&(ownWaiting.length>0||allFound.length>0||(!country.registry&&!!counts[country.code]))&&<div className="map-legend" role="group" aria-label={say('Legenda mapy','Map legend','Легенда карти')}>
            {ownWaiting.length>0&&<span className="own-legend"><i style={{background:'var(--own-wait)'}}/>{stateName('wait')}</span>}
            {ownFound.length>0&&<span className="own-legend"><i style={{background:'var(--own-log)'}}/>{say('Z twoich tras','From your routes','З ваших маршрутів')}</span>}
            {usersFound.length>0&&<span className="own-legend"><i className="is-users"/>{say('Z tras użytkowników','From users’ routes','З маршрутів користувачів')}</span>}
            {!country.registry&&!!counts[country.code]&&<span className="own-legend" title={say('Stacje z tras wszystkich użytkowników w tym kraju, których nie ma jeszcze w bazie. Ich miejsca widzą tylko osoby, których telefon je złapał, i moderatorzy za ich zgodą.','Stations of all users’ routes in this country that are not in the database yet. Their places are seen only by the people whose phone used them, and by moderators with their consent.','Станції з маршрутів усіх користувачів у цій країні, яких ще немає в базі. Їхні місця бачать лише ті, чий телефон їх ловив, і модератори за їхньою згодою.')}>{say('Stacje do dodania','Stations to add','Станції для додавання')}: <b>{formatNumber(counts[country.code]!)}</b></span>}
          </div>}
          {found&&<FoundStationCard key={found.id} station={found} sector={foundSector} onSector={setFoundSector} onClose={()=>pickFound(null)} showsModerators={!!user?.shareFound} onShowModerators={showModerators} onAdd={()=>{setStationDraft(draftOf(found,found.estimate));setCreateStationTower('blank');}}/>}
          {panel==='filters'&&filterPanel}
          {panel==='stations'&&<aside className="floating-panel stations-drawer" aria-label={t.stationsInArea}><div className="floating-panel-heading"><div><h2>{t.stationsInArea}</h2><p>{t.databaseViewTitle} · {formatNumber(Math.min(inView.total, 1000))} {t.locationsCount}</p></div><button className="icon-button" aria-label={t.close} onClick={()=>setPanel(null)}><X size={19}/></button></div><div className="panel-scroll"><TowerList items={inView.items.slice(0, 1000)} total={Math.min(inView.total, 1000)} loading={loading} error={error} selected={selected?.id} onSelect={openListed} onRetry={()=>setRefresh(r=>r+1)} hasMore={inView.hasMore}/></div></aside>}
          {selected&&<DetailsPanel key={selected.id} tower={selected} nodeLinkSuggestion={nodeLinkSuggestion} onClose={closeTower} onNotice={setNotice} onOpenCreateStation={openCreateStation} onOpenTerrainProfile={openTerrainProfile} onOpenAreaEvaluation={openAreaEvaluation} user={user} onRequireAuth={()=>setDialog('auth')} onSelectTower={(id) => api<Tower>(`/towers/${encodeURIComponent(id)}`).then(selectTower).catch(e => setNotice((e as Error).message))} onSelectSector={(azimuth, sectorNum) => {
            setHighlightedSector({
              towerId: selected.id,
              azimuth,
              sectorNum,
            });
            if (map && map.getZoom() < 15) {
              if (settings.smoothFlyTo && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                map.flyTo([selected.lat, selected.lng], 16, { duration: 0.65 });
              } else {
                map.setView([selected.lat, selected.lng], 16);
              }
            }
          }}/>}
        </div>:<div className="page-workspace">{view==='database'?<><div className="database-filter-action"><button className="secondary-button" aria-expanded={panel==='filters'} onClick={()=>togglePanel('filters')}><SlidersHorizontal size={16}/>{t.filters}{filterTotal?` (${filterTotal})`:''}</button></div><DatabaseView result={result} loading={loading} error={error} query={query} onQuery={q=>{setQuery(q);setPage(0);}} page={page} onPage={setPage} onSelect={openOnMap} onRetry={()=>setRefresh(r=>r+1)} onOpenCreateStation={()=>openCreateStation(null)} source={filters.source}/>{panel==='filters'&&filterPanel}</>:view==='changelog'?<ChangelogView/>:view==='stats'?<StatsView health={health} error={healthError} onRetry={loadHealth} section={statsSection} onSectionChange={setStatsSection} country={statsCountry} onCountryChange={setStatsCountry} user={user} onUserChange={setUser} onSignIn={()=>setDialog('auth')}/>:view==='logs'?<LogsView user={user} theme={theme} onSignIn={()=>setDialog('auth')} onAddStation={draft=>{setStationDraft(draft);setCreateStationTower('blank');}}/>:view==='kmz'?<KmzView/>:view==='guides'?<GuidesView/>:user?.role==='ADMIN'?<AdminView user={user} stamp={refresh} onUpdate={()=>setRefresh(r=>r+1)} onAddStation={draft=>{setStationDraft(draft);setCreateStationTower('blank');}}/>:user?.role==='MODERATOR'?<ModeratorPanel key={user.id} user={user} theme={theme} onCount={setWaiting} onUpdate={()=>setRefresh(r=>r+1)}/>:<div className="empty-state"><h2>{t.adminRequired}</h2><button className="primary-button" onClick={()=>changeView('map')}>{t.backToMap}</button></div>}</div>}
      </main>
    </section>
    {notice&&<div className="toast" role="status"><Info size={19}/><span>{notice}</span><button className="icon-button" aria-label={t.close} onClick={()=>setNotice('')}><X size={17}/></button></div>}
    {profileNick&&<UserProfileDialog nick={profileNick} onClose={()=>setProfileNick('')}/>}
    {dialog==='auth'&&<AuthDialog onClose={()=>setDialog(null)} authenticate={handleAuth}/>}
    {dialog==='profile'&&user&&<ProfileDialog user={user} onUserChange={setUser} onShowPublic={()=>{setDialog(null);setProfileNick(user.nick);}} onClose={()=>setDialog(null)} onLogout={async()=>{await logout();setDialog(null);if(view==='admin')setView('map');}} onAdmin={()=>{setDialog(null);changeView('admin');}}/>}
    {dialog==='submit'&&user&&editTower&&<SubmitDialog tower={editTower} onClose={()=>setDialog(null)} onSuccess={()=>setRefresh(r=>r+1)}/>}
    {dialog==='settings'&&<SettingsDialog onClose={()=>setDialog(null)} settings={settings} onUpdate={setSettings} onReset={()=>setSettings(DEFAULT_SETTINGS)} theme={theme} onThemeChange={setTheme} lang={lang} onLangChange={setLang} onNotice={setNotice}/>}
    {createStationTower!==null&&<StationSubmissionDialog sourceTower={createStationTower==='blank'?stationDraft?.station??null:createStationTower} draftHint={createStationTower==='blank'?stationDraft?.hint:undefined} initialOperator={createStationTower==='blank'?stationDraft?.operator:null} initialNotes={createStationTower==='blank'?stationDraft?.notes:undefined} initialCenter={createStationTower==='blank'&&stationDraft?[stationDraft.lat,stationDraft.lng]:bounds?[(bounds.minLat+bounds.maxLat)/2,(bounds.minLng+bounds.maxLng)/2]:null} onClose={()=>setCreateStationTower(null)} onSuccess={()=>{setCreateStationTower(null);setRefresh(r=>r+1);setNotice(t.stationSubmissionSuccess);}}/>}
    {terrainTower!==null&&terrainTarget!==null&&<TerrainProfileDialog tower={terrainTower} targetCoords={terrainTarget} onTargetChange={setTerrainTarget} onSectorAzimuthChange={setTerrainSectorAzimuth} onPickOnMap={()=>setIsPickingTerrainTarget(true)} onClose={closeTerrainProfile}/>}
    {evalTarget!==null&&<AreaEvaluationDialog targetCoords={evalTarget} radiusM={evalRadiusM} onRadiusChange={setEvalRadiusM} onPickOnMap={()=>setIsPickingEvalTarget(true)} onClose={closeAreaEvaluation} onOpenTerrainProfile={openTerrainProfile}/>}
  </div>
  </ProfileContext.Provider></I18nProvider>;
}
