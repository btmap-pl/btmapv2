import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdirSync, existsSync, unlinkSync, readFileSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { getNewEntryWindow, getTowers, normalizeTower,withPemCounts } from './query.ts';
import { withAzimuths } from './azimuths.ts';
import {createPemService,towerForPemOperator} from './pem.ts';
import {createPemReportsService} from './pemReports.ts';
import {createPemPlansService} from './pemPlans.ts';
import {createPemPdfService} from './pemCatalog.ts';
import type {createSi2pemSync} from './si2pemSync.ts';
import type {Tower} from '../src/types.ts';
import {validateCell, validateStationSubmission} from '../shared/cellValidation.ts';
import { MAP_RADIOLINE_LIMIT } from '../shared/mapLimits.ts';
import { MAX_JSON_BODY_BYTES, MAX_PHOTO_BODY_BYTES, MAX_PHOTO_BYTES, MAX_TRACK_BODY_BYTES } from '../shared/uploadLimits.ts';
import {calculateTerrainProfile, TerrainDataUnavailableError} from './terrainProfile.ts';
import {evaluateAreaCoverage} from './areaEvaluation.ts';
import {getTelecomStats, invalidateStatsCache, warmStatsCache} from './stats.ts';
import {getTowerHistory, recordTowerChange} from './towerHistory.ts';
import {getKmzCatalog, generateKmzArchive} from './kmzExport.ts';
import type {CoverageStyle} from '../shared/coverage.ts';
import {addCoverage,coverageMeta,coverageVersion,coverageTile,createTileCache,ensureCoverageSchema,coverageStats} from './coverage.ts';
import {askedOfTrack, btmapId, cellSubmission, checkCells, cleanAsked, storedCell, withCell, type AskedCell, type CellSubmission} from './cellCheck.ts';
import {cleanNodeLinkRequest, resolveNodeLink, saveNodeLink, withNodeLinks, getNearestTowers} from './nodeLinks.ts';
import { countryAt } from '../shared/countries.ts';
import { addTracks, contributors, countCoverage, deleteAllTracks, deleteTrack, ensureTrackSchema, getTrack, listTracks, recentTracks, trackOfNetwork } from './tracks.ts';
import {routeStations, waitingStations} from './routeStations.ts';
import {foundStations} from './foundStations.ts';
import { matchTrackStations, heardAt } from './trackStations.ts';
import { describeCell, diffCells, stampCells } from '../shared/cellStamps.ts';
import { ensureGoogleSchema, googleAccount, googleKeys as defaultGoogleKeys, verifyGoogleIdToken, type GoogleKeyProvider } from './googleAuth.ts';
import { contentModeration, ensureContentSchema, isContentType } from './content.ts';
import { ensureModeratorSchema, hiddenStation, registerModeratorRoutes, type Applied } from './moderators.ts';
import { pointsFor, REASON_TEXT, type ReasonCode } from '../shared/moderation.ts';
import { AUTHOR_PHOTO, ensureProfileSchema, registerProfileRoutes, shownProfile } from './profile.ts';
import { cleanNick } from '../shared/profile.ts';
import { stationPeople } from './people.ts';
import { registerAdminRoutes, type SyncJobs } from './admin.ts';

type User = { id: string; email: string; nick: string; role: string; points: number; level: number };
const publicUser = (user: Record<string, unknown>) => ({ id:user.id, email:user.email, nick:user.nick, role:user.role, points:user.points, level:user.level, inRanking:Boolean(user.inRanking), showHelp:Boolean(user.showHelp), shareFound:Boolean(user.shareFound), ...(user.role==='MODERATOR'&&user.modSuspendedAt?{modSuspended:true}:{}), ...shownProfile(user), avatarPending:user.avatarPending??null });
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const text = (value: unknown, max = 500) => typeof value === 'string' ? value.trim().slice(0,max) : '';
/** The released version, read from package.json so it is stated in one place. */
const APP_VERSION = (() => {
  try { return String(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || 'unknown'); }
  catch { return 'unknown'; }
})();
/**
 * Answers 500 with a fixed message. The underlying error goes to the server log only: its text can
 * contain SQL, file paths or upstream URLs that are of no use to a visitor.
 */
const serverError = (res: Response, error: unknown, message: string) => {
  console.error(`[API] ${message}`, error);
  res.status(500).json({ error: message });
};
/** Optional numeric cell field: a finite number, or undefined so it is left out of the stored record. */
const cellNumber = (value: unknown) => value === null || value === undefined || String(value).trim() === '' || !Number.isFinite(Number(value)) ? undefined : Number(value);

export function createApp(
  db: DatabaseSync,
  si2pem?: ReturnType<typeof createSi2pemSync>,
  {
    trustProxy = process.env.TRUST_PROXY,
    googleClientId = process.env.GOOGLE_CLIENT_ID || '',
    googleKeys = defaultGoogleKeys,
    syncs = {},
  }: { trustProxy?: string; googleClientId?: string; googleKeys?: GoogleKeyProvider; syncs?: SyncJobs } = {},
) {
  const app = express();
  // Behind a reverse proxy req.ip is the proxy itself, so every visitor would share one rate-limit bucket.
  // TRUST_PROXY is the number of proxies in front of the API (1 for the bundled nginx) or an Express
  // "trust proxy" value such as "loopback". Leave it unset when the API is reachable directly:
  // otherwise clients could forge X-Forwarded-For and dodge the limit.
  if (trustProxy) app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === 'true' ? true : trustProxy);
  const getPem=createPemService();
  const getPemReports=si2pem?.reports||createPemReportsService(fetch,db);
  const pemPlans=si2pem?.plans||createPemPlansService(db);
  const getPemPdf=createPemPdfService(getPemReports,db);
  app.disable('x-powered-by');
  // Only the endpoints that take photos accept large bodies; everything else stays small.
  const jsonBody = express.json({ limit: MAX_JSON_BODY_BYTES });
  const photoBody = express.json({ limit: MAX_PHOTO_BODY_BYTES });
  const trackBody = express.json({ limit: MAX_TRACK_BODY_BYTES });
  app.use((req, res, next) => (/^\/api\/towers\/[^/]+\/(comments|photos)\/?$/.test(req.path) || /^\/api\/admin\/queue\/[^/]+\/?$/.test(req.path) || req.path === '/api/submit' ? photoBody : /^\/api\/tracks\/?$/.test(req.path) ? trackBody : jsonBody)(req, res, next));
  app.use((req,res,next) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.headers.origin) {
      // "null" (sandboxed pages, some redirects) and other unparsable values are simply not an allowed origin.
      let origin: URL;
      try { origin = new URL(req.headers.origin); } catch { return res.status(403).json({error:'Niedozwolone źródło żądania.'}); }
      const allowed = [req.headers.host, process.env.PUBLIC_HOST, 'localhost:5173','127.0.0.1:5173','localhost:5174','127.0.0.1:5174','localhost:5175','127.0.0.1:5175','localhost:4173','127.0.0.1:4173'];
      const isLocal = origin.hostname === 'localhost' || origin.hostname === '127.0.0.1';
      if (!allowed.includes(origin.host) && !isLocal) return res.status(403).json({error:'Niedozwolone źródło żądania.'});
    }
    next();
  });
  const sessionToken = (req: Request) => req.headers.cookie?.split(';').map(c=>c.trim()).find(c=>c.startsWith('btmap_session='))?.slice(14) || '';
  // A blocked account has no session that counts, even one that has not expired yet.
  const currentUser = (req: Request) => db.prepare("SELECT u.* FROM users u JOIN sessions s ON s.userId=u.id WHERE s.token=? AND s.expiresAt>? AND COALESCE(u.role,'USER')!='BLOCKED'").get(digest(sessionToken(req)), Date.now()) as (User & Record<string, unknown>) | undefined;
  const requireUser = (req: Request,res: Response,next: NextFunction) => { const user=currentUser(req); if(!user) return res.status(401).json({error:'Zaloguj się, aby kontynuować.'}); res.locals.user=user; next(); };
  const requireAdmin = (req: Request,res: Response,next: NextFunction) => { const user=currentUser(req); if(user?.role!=='ADMIN') return res.status(403).json({error:'Ta sekcja wymaga konta administratora.'}); res.locals.user=user; next(); };
  const BLOCKED = 'To konto zostało zablokowane przez administratora.';
  const log = (nick:string,action:string,target:string) => db.prepare('INSERT INTO logs (id,userNick,action,target,status,createdAt) VALUES (?,?,?,?,?,?)').run(randomUUID(),nick,action,target,'SUCCESS',new Date().toISOString());
  const setSession = (res:Response,id:string) => {
    const token=randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expiresAt<?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token),id,Date.now()+7*86400000);
    res.cookie('btmap_session',token,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',maxAge:7*86400000,path:'/'});
  };
  // Fixed-window limiter. Each use has its own counters; the key is the client IP unless a route keys by account.
  const limiter = (max:number,windowMs:number,keyOf:(req:Request,res:Response)=>string=req=>req.ip || 'local') => {
    const attempts = new Map<string,{count:number;until:number}>();
    return (req:Request,res:Response,next:NextFunction) => {
      const key=keyOf(req,res); const now=Date.now();
      if(attempts.size>1000) for(const [id,entry] of attempts) if(entry.until<now) attempts.delete(id);
      let entry=attempts.get(key); if(!entry || entry.until<now) entry={count:0,until:now+windowMs};
      entry.count++; attempts.set(key,entry);
      if(entry.count>max) return res.status(429).json({error:`Za dużo prób. Spróbuj ponownie za ${Math.max(1,Math.ceil((entry.until-now)/60000))} min.`});
      next();
    };
  };
  const byAccount = (req:Request,res:Response) => String(res.locals.user?.id || req.ip || 'local');
  const rateLimit = limiter(30,600000);
  // Comments award points and store photos; submissions fill the moderation queue.
  const commentLimit = limiter(20,600000,byAccount);
  // Up to ten photos are added to a station at once, each in a request of its own.
  const photoLimit = limiter(60,600000,byAccount);
  const submitLimit = limiter(30,3600000,byAccount);
  // These call external elevation services for every request.
  const terrainLimit = limiter(120,600000);
  const areaLimit = limiter(30,600000);
  app.get('/api/auth/me',(req,res)=>{ const user=currentUser(req); res.json(user?publicUser(user):null); });
  app.post('/api/auth/register',rateLimit,async(req,res)=>{
    const email=text(req.body.email,254).toLowerCase(), nick=cleanNick(text(req.body.nick,40)), password=text(req.body.password,128);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !nick || password.length<10) return res.status(400).json({error:'Podaj poprawny e-mail, nazwę (min. 2 znaki) i hasło (min. 10 znaków).'});
    if(db.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').get(email)) return res.status(409).json({error:'Ten adres e-mail ma już konto.'});
    if(db.prepare('SELECT id FROM users WHERE nick=? COLLATE NOCASE').get(nick)) return res.status(409).json({error:'Ta nazwa użytkownika jest już zajęta.'});
    const id=randomUUID(), hash=await bcrypt.hash(password,12);
    db.prepare('INSERT INTO users(id,email,nick,password,createdAt) VALUES (?,?,?,?,?)').run(id,email,nick,hash,new Date().toISOString());
    setSession(res,id); res.status(201).json(publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)!));
  });
  app.post('/api/auth/login',rateLimit,async(req,res)=>{
    const ident=text(req.body.email,254);
    // Phones start a word with a capital letter, so the case of an e-mail or nick does not matter.
    const user=db.prepare('SELECT * FROM users WHERE email=? COLLATE NOCASE OR nick=? COLLATE NOCASE ORDER BY nick=? DESC').get(ident,ident,ident) as Record<string,unknown> | undefined;
    if(!user?.password || !await bcrypt.compare(text(req.body.password,128),String(user.password))) return res.status(401).json({error:'Nieprawidłowy login, e-mail lub hasło.'});
    if(user.role==='BLOCKED') return res.status(403).json({error:BLOCKED});
    setSession(res,String(user.id)); res.json(publicUser(user));
  });
  // Sign-in with Google (Google Identity Services); off until GOOGLE_CLIENT_ID is set.
  ensureGoogleSchema(db);
  app.get('/api/auth/config',(_req,res)=>{ res.json({googleClientId:googleClientId||null}); });
  app.post('/api/auth/google',rateLimit,async(req,res)=>{
    if(!googleClientId) return res.status(404).json({error:'Logowanie przez Google nie jest włączone.'});
    let claims;
    try{ claims=await verifyGoogleIdToken(text(req.body.credential,4096),googleClientId,googleKeys); }
    catch(e){ return res.status(401).json({error:(e as Error).message}); }
    const account=googleAccount(db,claims);
    if((db.prepare('SELECT role FROM users WHERE id=?').get(account.id) as {role?:string}|undefined)?.role==='BLOCKED') return res.status(403).json({error:BLOCKED});
    if(account.created) log(String((db.prepare('SELECT nick FROM users WHERE id=?').get(account.id) as {nick:string}).nick),'REGISTER_GOOGLE',account.id);
    setSession(res,account.id); res.status(account.created?201:200).json(publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(account.id)!));
  });
  app.post('/api/auth/logout',(req,res)=>{ db.prepare('DELETE FROM sessions WHERE token=?').run(digest(sessionToken(req))); res.clearCookie('btmap_session',{path:'/'}); res.json({ok:true}); });
  let cachedStats: { at:number; data:unknown } | null=null;
  // Counting operators and technologies goes through every station and holds the server for seconds,
  // so it is repeated when stations are added, and otherwise every 10 minutes.
  let cachedCounts: { at:number; operators:unknown[]; technologies:unknown[] } | null=null;
  const stationsChanged=()=>{cachedStats=null;cachedCounts=null;invalidateStatsCache();};
  // Crowdsourced coverage map: anonymous measurements in, PNG tiles out.
  ensureCoverageSchema(db);
  const coverageTiles=createTileCache();
  // A phone uploads at most every few minutes; 120 batches per 10 min leaves room for retries.
  const coverageLimit=limiter(120,600000);
  // Crashes of the web app (its error screen), so they can be found in the server log.
  const clientErrorLimit = limiter(20,3600000);
  app.post('/api/client-errors',clientErrorLimit,(req,res)=>{
    const cut=(v:unknown,n:number)=>typeof v==='string'?v.slice(0,n).replace(/[\r\n]+/g,' | '):'';
    console.warn(`[client-error] ${cut(req.body?.message,300)} @ ${cut(req.body?.url,200)} :: ${cut(req.body?.stack,1500)} :: ${cut(req.body?.component,800)} :: ${cut(req.headers['user-agent'],160)}`);
    res.status(204).end();
  });
  // The app's own uploads keep its session alive: otherwise they would quietly stop a week after signing in.
  const keepSession=(req:Request)=>db.prepare('UPDATE sessions SET expiresAt=? WHERE token=? AND expiresAt<?').run(Date.now()+7*86400000,digest(sessionToken(req)),Date.now()+6*86400000);
  app.post('/api/coverage',coverageLimit,(req,res)=>{try{
    const accepted=addCoverage(db,req.body);
    // Anonymous unless the user asked to be in the ranking; then only the number is added to their account.
    const user=currentUser(req);
    if(user?.inRanking){countCoverage(db,String(user.id),accepted);keepSession(req);}
    res.json({accepted});
  }catch(e){res.status(400).json({error:(e as Error).message});}});
  // Routes sent from the app, visible to their owner only.
  ensureTrackSchema(db);
  const trackLimit=limiter(240,3600000,byAccount);
  app.post('/api/tracks',requireUser,trackLimit,(req,res)=>{try{const result=addTracks(db,String(res.locals.user.id),req.body);keepSession(req);res.status(201).json(result);}catch(e){res.status(400).json({error:(e as Error).message});}});
  app.get('/api/tracks',requireUser,(_req,res)=>{res.json({items:listTracks(db,String(res.locals.user.id))});});
  app.delete('/api/tracks',requireUser,(_req,res)=>{res.json({removed:deleteAllTracks(db,String(res.locals.user.id))});});
  // Where the user heard the cells of one station, on all their routes: the browser estimates its place from it.
  app.get('/api/tracks/heard',requireUser,(req,res)=>{try{
    res.json(heardAt(recentTracks(db,String(res.locals.user.id)),text(req.query.cell,40),text(req.query.plmn,6)||null));
  }catch(e){serverError(res,e,'Błąd odczytu pomiarów stacji.');}});
  // Stations of the user's own routes that BTMap does not have yet; ?station= asks for one, e.g. 25503|73310.
  app.get('/api/my/route-stations',requireUser,limiter(240,3600000,byAccount),(req,res)=>{try{
    res.json(routeStations(db,String(res.locals.user.id),text(req.query.station,20)||undefined));
  }catch(e){serverError(res,e,'Błąd odczytu stacji z tras.');}});
  // Of all routes: a number for everybody, and for moderators the stations of users who agreed to show them.
  const found=foundStations(db);
  app.get('/api/found-stations/count',(_req,res)=>{try{res.json({countries:found.counts()});}catch(e){serverError(res,e,'Błąd odczytu stacji z tras.');}});
  app.get('/api/found-stations',requireUser,limiter(240,3600000,byAccount),(_req,res)=>{
    const {role,modSuspendedAt}=res.locals.user;
    if(role!=='ADMIN'&&(role!=='MODERATOR'||modSuspendedAt))return res.status(403).json({error:'Te stacje widzą tylko moderatorzy.',code:'role'});
    try{res.json(found.shared());}catch(e){serverError(res,e,'Błąd odczytu stacji z tras.');}
  });
  app.get('/api/tracks/:id',requireUser,(req,res)=>{const track=getTrack(db,String(res.locals.user.id),String(req.params.id));if(!track)return res.status(404).json({error:'Nie znaleziono trasy.'});res.json(track);});
  // The stations of the route's cells; ?plmn= picks a SIM's network, ?operator= names one the route does not know.
  app.get('/api/tracks/:id/stations',requireUser,(req,res)=>{try{
    const track=getTrack(db,String(res.locals.user.id),String(req.params.id));if(!track)return res.status(404).json({error:'Nie znaleziono trasy.'});
    const plmn=text(req.query.plmn,6), points=track.plmns.includes(plmn)?trackOfNetwork(track.track,plmn):track.track;
    const matched=matchTrackStations(db,points,text(req.query.operator,40)||undefined,recentTracks(db,String(res.locals.user.id)));
    const cells=askedOfTrack(points,matched.operator), checks=checkCells(db,cells,matched.stations);
    res.json({...matched,cells:Object.fromEntries(cells.map((c,i)=>[c.key,{...c,check:checks[i]}]))});
  }catch(e){serverError(res,e,'Błąd dopasowania stacji.');}});
  // Cells of a file the user opened in the log analyser, compared with the database. Nothing is kept.
  const MAX_CHECKED=1000, MAX_SENT=200, MAX_WAITING_CELLS=1000;
  app.post('/api/cells/check',requireUser,limiter(600,3600000,byAccount),(req,res)=>{try{
    const list=Array.isArray(req.body?.cells)?req.body.cells:[];
    if(!list.length||list.length>MAX_CHECKED)return res.status(400).json({error:`Podaj od 1 do ${MAX_CHECKED} komórek.`});
    const cells=list.map(cleanAsked) as Array<AskedCell|null>, checks=checkCells(db,cells.filter((c):c is AskedCell=>!!c));
    let next=0;
    res.json({items:cells.map(c=>c?checks[next++]:{status:'none'})});
  }catch(e){serverError(res,e,'Błąd porównania komórek z bazą.');}});
  app.delete('/api/tracks/:id',requireUser,(req,res)=>{if(!deleteTrack(db,String(res.locals.user.id),String(req.params.id)))return res.status(404).json({error:'Nie znaleziono trasy.'});res.json({ok:true});});
  // Ranking of contributors: who is listed decides for themselves.
  app.get('/api/contributors',(req,res)=>{try{res.json(contributors(db,req.query.period==='all'?'all':'month'));}catch(e){serverError(res,e,'Błąd rankingu.');}});
  app.post('/api/my/ranking',requireUser,(req,res)=>{
    if(typeof req.body?.enabled!=='boolean')return res.status(400).json({error:'Podaj, czy pokazywać Cię w rankingu.'});
    db.prepare('UPDATE users SET inRanking=? WHERE id=?').run(req.body.enabled?1:0,String(res.locals.user.id));
    res.json(publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(String(res.locals.user.id))!));
  });
  app.get('/api/coverage/stats',(req,res)=>{try{res.json(coverageStats(db,typeof req.query.country==='string'?req.query.country:'PL'));}catch(e){serverError(res,e,'Błąd statystyk zasięgu.');}});
  app.get('/api/coverage/meta',(_req,res)=>{try{res.json(coverageMeta(db));}catch(e){serverError(res,e,'Błąd mapy zasięgu.');}});
  app.get('/api/coverage/tiles/:z/:x/:y.png',(req,res)=>{
    try{
      const z=Number(req.params.z),x=Number(req.params.x),y=Number(req.params.y);
      if(![z,x,y].every(Number.isInteger)||x<0||y<0||x>=2**z||y>=2**z)return res.status(400).json({error:'Nieprawidłowy kafelek.'});
      const filter={operator:String(req.query.operator||''),tech:req.query.tech?String(req.query.tech):undefined,band:req.query.band?String(req.query.band):undefined,style:req.query.style==='signal'||req.query.style==='tech'?req.query.style as CoverageStyle:undefined};
      const version=coverageVersion(db);
      const tile=coverageTiles.get(`${filter.operator}|${filter.tech}|${filter.band}|${filter.style}|${z}/${x}/${y}`,version,()=>coverageTile(db,z,x,y,filter));
      res.setHeader('Content-Type','image/png');
      // Short cache: new measurements show within minutes.
      res.setHeader('Cache-Control','public, max-age=300');
      res.end(tile);
    }catch(e){res.status(400).json({error:(e as Error).message});}
  });
  app.get('/api/health',(_req,res)=>{
    if(cachedStats && Date.now()-cachedStats.at<30000) return res.json(cachedStats.data);
    const count=(sql:string)=>Number(db.prepare(sql).get()!.count);
    if(!cachedCounts||Date.now()-cachedCounts.at>600000)cachedCounts={at:Date.now(),
      operators:db.prepare("SELECT json_extract(op.value,'$.name') AS name,COUNT(*) AS count FROM towers t,json_each(CASE WHEN json_valid(t.operators) THEN t.operators ELSE '[]' END) op WHERE t.status='APPROVED'  GROUP BY name ORDER BY count DESC").all(),
      technologies:db.prepare("SELECT CASE json_extract(b.value,'$.tech') WHEN 'NR' THEN '5G' ELSE json_extract(b.value,'$.tech') END AS name,COUNT(DISTINCT t.id) AS count FROM towers t,json_each(CASE WHEN json_valid(t.operators) THEN t.operators ELSE '[]' END) op,json_each(op.value,'$.bands') b WHERE t.status='APPROVED'  GROUP BY name ORDER BY count DESC").all()};
    const {operators,technologies}=cachedCounts;
    const provinces=db.prepare("SELECT province AS name,COUNT(*) AS count FROM towers WHERE status='APPROVED'  AND province IS NOT NULL AND province!='' GROUP BY province ORDER BY count DESC").all();
    const metadata=Object.fromEntries(db.prepare('SELECT * FROM metadata').all().map(r=>[r.key,r.value]));
    const btmapTowers=count("SELECT COUNT(*) AS count FROM towers WHERE status='APPROVED' AND source='BTMAP'");
    const ukeTowers=count("SELECT COUNT(*) AS count FROM towers WHERE status='APPROVED' AND source='UKE'");
    const totalTowers=count("SELECT COUNT(*) AS count FROM towers WHERE status='APPROVED'");
    // The isNew column is added by the radioline sync, so a database that never synced has none.
    let radiolines={total:0,new:0};
    try{const row=db.prepare('SELECT COUNT(*) AS total,COALESCE(SUM(isNew),0) AS fresh FROM radiolines').get()!;radiolines={total:Number(row.total),new:Number(row.fresh)};}
    catch{radiolines={total:count('SELECT COUNT(*) AS count FROM radiolines'),new:0};}
    const data={status:'ok',version:APP_VERSION,stats:{towers:totalTowers,btmapTowers,ukeTowers,operators,technologies,provinces,radiolines},metadata,newEntries:getNewEntryWindow(db)};
    cachedStats={at:Date.now(),data}; res.json(data);
  });
  app.get('/api/stats', (req, res) => {
    try {
      const source = typeof req.query.source === 'string' ? req.query.source : 'ALL';
      const stats = getTelecomStats(db, source, typeof req.query.country === 'string' ? req.query.country : 'PL');
      res.json(stats);
    } catch (e) {
      serverError(res, e, 'Błąd pobierania statystyk.');
    }
  });
  app.get('/api/kmz/catalog', (req, res) => {
    try {
      const type = typeof req.query.type === 'string' ? req.query.type : 'stations';
      const source = typeof req.query.source === 'string' ? req.query.source : 'ALL';
      res.json(getKmzCatalog(db, { type, source }));
    } catch (e) {
      serverError(res, e, 'Błąd generowania katalogu KMZ.');
    }
  });
  app.get('/api/kmz/download', (req, res) => {
    try {
      const type = typeof req.query.type === 'string' ? req.query.type : 'stations';
      const source = typeof req.query.source === 'string' ? req.query.source : 'ALL';
      const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
      const province = typeof req.query.province === 'string' ? req.query.province : '';
      const { buffer, filename } = generateKmzArchive(db, { type, source, scope, province });
      res.setHeader('Content-Type', 'application/vnd.google-earth.kmz');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (e) {
      serverError(res, e, 'Błąd generowania pliku KMZ.');
    }
  });
  app.get('/api/towers',(req,res)=>{try{const result=getTowers(db,req.query);res.json(req.query.q?{...result,items:withNodeLinks(db,result.items)}:result);}catch(e){res.status(400).json({error:(e as Error).message});}});
  // Stations near a point that may carry a cell whose eNB/gNB is not linked yet (see server/nodeLinks.ts).
  app.get('/api/towers/nearest',(req,res)=>{try{res.json({items:getNearestTowers(db,req.query)});}catch(e){res.status(400).json({error:(e as Error).message});}});
  app.get('/api/pem-plans',(req,res)=>{try{res.json(pemPlans.query(req.query));}catch(e){res.status(400).json({error:(e as Error).message});}});
  app.get('/api/terrain-profile', terrainLimit, async (req, res) => {
    try {
      const lat1 = Number(req.query.lat1);
      const lng1 = Number(req.query.lng1);
      const lat2 = Number(req.query.lat2);
      const lng2 = Number(req.query.lng2);
      if (!Number.isFinite(lat1) || !Number.isFinite(lng1) || !Number.isFinite(lat2) || !Number.isFinite(lng2)) {
        return res.status(400).json({ error: 'Podaj poprawne współrzędne nadajnika i odbiornika (lat1, lng1, lat2, lng2).' });
      }
      const txHeight = Number(req.query.txHeight) || 35;
      const rxHeight = Number(req.query.rxHeight) || 5;
      const freqMhz = Number(req.query.freq) || 1800;
      const azimuthDeg = req.query.azimuth !== undefined ? Number(req.query.azimuth) : undefined;
      const tiltDeg = req.query.tilt !== undefined ? Number(req.query.tilt) : undefined;
      const samples = Math.min(100, Math.max(10, Number(req.query.samples) || 75));
      const includeSurface = req.query.surface !== '0';

      const result = await calculateTerrainProfile({
        lat1,
        lng1,
        lat2,
        lng2,
        txHeight,
        rxHeight,
        freqMhz,
        azimuthDeg,
        tiltDeg,
        sampleCount: samples,
        includeSurface,
      });
      res.json(result);
    } catch (e) {
      // No elevation data is an upstream outage, reported as such instead of a profile over invented terrain.
      if (e instanceof TerrainDataUnavailableError) return res.status(502).json({ error: e.message });
      serverError(res, e, 'Błąd wyliczania profilu terenu.');
    }
  });
  app.get('/api/area-evaluation', areaLimit, async (req, res) => {
    try {
      const lat = Number(req.query.lat ?? req.query.centerLat);
      const lng = Number(req.query.lng ?? req.query.centerLng);
      const radiusM = req.query.radiusM ? Number(req.query.radiusM) : undefined;
      const areaKm2 = req.query.areaKm2 ? Number(req.query.areaKm2) : undefined;
      const targetName = typeof req.query.targetName === 'string' ? req.query.targetName : undefined;

      const result = await evaluateAreaCoverage(db, {
        centerLat: lat,
        centerLng: lng,
        radiusM,
        areaKm2,
        targetName,
      });
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: (e as Error).message || 'Błąd analizy terenu i oceny operatorów.' });
    }
  });
  app.post('/api/area-evaluation', areaLimit, async (req, res) => {
    try {
      const result = await evaluateAreaCoverage(db, req.body);
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: (e as Error).message || 'Błąd analizy terenu i oceny operatorów.' });
    }
  });
  app.use('/api/towers/:id',(req,res,next)=>{
    if(!db.prepare("SELECT id FROM towers WHERE id=?  AND status='APPROVED'").get(String(req.params.id))) return res.status(404).json({error:'Nie znaleziono stacji w bazie.'});
    next();
  });
  // The other BTMap stations on the same mast (one site), for the "same location" chips.
  app.get('/api/towers/:id/site',(req,res)=>{
    const row=db.prepare("SELECT siteId FROM towers WHERE id=? AND status='APPROVED'").get(String(req.params.id)) as {siteId:string|null}|undefined;
    if(!row)return res.status(404).json({error:'Nie znaleziono stacji.'});
    if(!row.siteId)return res.json({items:[]});
    const rows=db.prepare("SELECT * FROM towers WHERE siteId=? AND id<>? AND source='BTMAP' AND status='APPROVED' ORDER BY id LIMIT 20").all(row.siteId,String(req.params.id));
    res.json({items:rows.map(r=>normalizeTower(r,getNewEntryWindow(db)))});
  });
  app.get('/api/towers/:id/people',(req,res)=>{try{
    res.json({items:stationPeople(db,String(req.params.id))});
  }catch(e){serverError(res,e,'Błąd odczytu osób, które pomogły przy stacji.');}});
  app.get('/api/towers/:id',(req,res)=>{const row=db.prepare("SELECT * FROM towers WHERE id=? AND status='APPROVED' ").get(String(req.params.id)); if(!row)return res.status(404).json({error:'Nie znaleziono stacji.'});res.json(withNodeLinks(db,withAzimuths(db,withPemCounts(db,[normalizeTower(row,getNewEntryWindow(db))])))[0]);});
  app.get('/api/towers/:id/node-links',(req,res)=>{const row=db.prepare("SELECT id,stationId,operators FROM towers WHERE id=? AND status='APPROVED'").get(String(req.params.id)); if(!row)return res.status(404).json({error:'Nie znaleziono stacji.'}); res.json((withNodeLinks(db,[row])[0] as {nodeLinks?:unknown[]}).nodeLinks??[]);});
  app.get('/api/towers/:id/pem-reports',async(req,res)=>{
    const row=db.prepare("SELECT * FROM towers WHERE id=? AND status='APPROVED' ").get(String(req.params.id));
    if(!row)return res.status(404).json({error:'Nie znaleziono stacji w bazie.'});
    let tower:Tower;try{tower=towerForPemOperator(normalizeTower(row) as unknown as Tower,typeof req.query.operator==='string'?req.query.operator:undefined);}
    catch(e){return res.status(400).json({error:(e as Error).message});}
    try{res.json(await getPemReports(tower,req.query.refresh==='1'));}
    catch{res.status(502).json({error:'Nie udało się wczytać raportów SI2PEM. Spróbuj ponownie.'});}
  });
  app.get('/api/towers/:id/pem-reports/:reportId/pdf',async(req,res)=>{
    if(!/^[a-f0-9]{24}$/.test(String(req.params.reportId)))return res.status(404).json({error:'Nie znaleziono raportu.'});
    const row=db.prepare("SELECT * FROM towers WHERE id=? AND status='APPROVED' ").get(String(req.params.id));
    if(!row)return res.status(404).json({error:'Nie znaleziono stacji w bazie.'});
    let tower:Tower;try{tower=towerForPemOperator(normalizeTower(row) as unknown as Tower,typeof req.query.operator==='string'?req.query.operator:undefined);}
    catch(e){return res.status(400).json({error:(e as Error).message});}
    try{res.json(await getPemPdf(tower,String(req.params.reportId)));}
    catch{res.status(502).json({error:'Nie udało się odczytać tego PDF. Możesz otworzyć dokument źródłowy w przeglądarce.'});}
  });
  app.get('/api/towers/:id/pem',async(req,res)=>{
    const row=db.prepare("SELECT * FROM towers WHERE id=? AND status='APPROVED' ").get(String(req.params.id));
    if(!row)return res.status(404).json({error:'Nie znaleziono stacji w bazie.'});
    try{res.json(await getPem(normalizeTower(row) as unknown as Tower));}
    catch{res.status(502).json({error:'Nie udało się pobrać pomiarów SI2PEM. Spróbuj ponownie lub otwórz mapę SI2PEM.'});}
  });
  app.get('/api/radiolines', (req, res) => {
    const onlyNew = req.query.onlyNew === '1' || req.query.onlyNew === 'true';
    const rawBounds = ['minLat', 'maxLat', 'minLng', 'maxLng'].map(k => req.query[k] !== undefined ? Number(req.query[k]) : NaN);
    const hasBounds = rawBounds.every(x => Number.isFinite(x));

    if (!hasBounds && !onlyNew) return res.status(400).json({ error: 'Wybierz obszar mapy.' });
    const rawOperators = typeof req.query.operators === 'string' ? req.query.operators : '';
    const operators = rawOperators ? rawOperators.split(',').map(s => s.trim()).filter(Boolean) : [];

    let sql = 'SELECT * FROM radiolines WHERE 1=1';
    const params: (number | string)[] = [];

    if (hasBounds) {
      sql += ' AND ((latA BETWEEN ? AND ? AND lngA BETWEEN ? AND ?) OR (latB BETWEEN ? AND ? AND lngB BETWEEN ? AND ?))';
      params.push(...rawBounds, ...rawBounds);
    }

    if (onlyNew) {
      sql += ' AND isNew = 1';
    }

    if (operators.length > 0) {
      sql += ` AND operator IN (${operators.map(() => '?').join(',')})`;
      params.push(...operators);
    }
    const radiolineLimit = Math.min(MAP_RADIOLINE_LIMIT, 1000);
    sql += ` LIMIT ${radiolineLimit}`;
    return res.json(db.prepare(sql).all(...params));
  });
  // Static WebP photo uploads serving
  app.get('/api/uploads/:filename', (req, res) => {
    const filename = basename(String(req.params.filename));
    if (!/^[a-zA-Z0-9_-]+\.webp$/.test(filename)) {
      return res.status(400).json({ error: 'Nieprawidłowa nazwa pliku.' });
    }
    const filePath = resolve(process.cwd(), 'data', 'uploads', filename);
    if (!existsSync(filePath)) {
      return res.status(404).json({ error: 'Nie znaleziono pliku.' });
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(filePath);
  });

  // Station History & UKE Radio Evolution Timeline
  app.get('/api/towers/:id/history', (req, res) => {
    const history = getTowerHistory(db, String(req.params.id));
    if (!history) return res.status(404).json({ error: 'Nie znaleziono stacji w bazie.' });
    res.json(history);
  });

  // Station Comments & Field Photos. What users add, edit or delete waits for an administrator
  // (server/content.ts); a waiting comment or photo is shown only to its author.
  ensureContentSchema(db);
  ensureProfileSchema(db);
  ensureModeratorSchema(db);
  const content = contentModeration(db);
  const isAdminUser = (res: Response) => res.locals.user.role === 'ADMIN';
  const viewerNick = (req: Request) => String(currentUser(req)?.nick ?? '');
  const actor = (res: Response) => ({ id: String(res.locals.user.id), nick: String(res.locals.user.nick) });

  /** Saves an uploaded image as WebP under data/uploads; returns its URL, or an error for the client. */
  const storeImage = async (imageBase64: string, id: string, square?: number): Promise<{ url: string } | { error: string }> => {
    const raw = imageBase64.match(/^data:image\/[a-zA-Z0-9+.-]+;base64,(.+)$/)?.[1] ?? imageBase64;
    const buffer = Buffer.from(raw, 'base64');
    if (buffer.length > MAX_PHOTO_BYTES) return { error: 'Zdjęcie przekracza dopuszczalny rozmiar 15 MB.' };
    const uploadsDir = resolve(process.cwd(), 'data', 'uploads');
    if (!existsSync(uploadsDir)) mkdirSync(uploadsDir, { recursive: true });
    const filePath = resolve(uploadsDir, `${id}.webp`);
    try {
      // Auto-orient from EXIF, downscale phone-camera sizes, compress to WebP. A JPEG without its last
      // bytes opens in every gallery, so it is taken here as well; a file that is no photo still fails.
      const upright = sharp(buffer, { failOn: 'none' }).rotate();
      // A profile photo is small and square; finer colour edges cost it little.
      await (square
        ? upright.resize({ width: square, height: square, fit: 'cover' }).webp({ quality: 84, effort: 6, smartSubsample: true })
        : upright.resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82, effort: 4 })
      ).toFile(filePath);
    } catch {
      // Not an image, or a format the decoder cannot read: the sender's problem, not a server fault.
      try { unlinkSync(filePath); } catch { /* nothing was written */ }
      return { error: 'Nie udało się odczytać zdjęcia. Użyj pliku JPG, PNG lub WebP.' };
    }
    return { url: `/api/uploads/${id}.webp` };
  };
  const btmapTower = (towerId: string) => {
    const tower = db.prepare("SELECT id, source FROM towers WHERE id=? AND status<>'HIDDEN'").get(towerId) as { id: string; source: string } | undefined;
    if (!tower) return { status: 404, error: 'Nie znaleziono stacji.' };
    // Only stations of the BTMap database take comments and photos, not raw UKE permits.
    if (tower.source !== 'BTMAP' && tower.source !== 'User') return { status: 403, error: 'Komentarze i zdjęcia można dodawać wyłącznie do stacji w bazie BTMap. Stacje z surowego rejestru UKE ich nie obsługują.' };
    return null;
  };
  const PENDING_NOTE = 'Czeka na akceptację administratora.';
  /** "YYYY-MM", not in the future; '' clears it, anything else is invalid (undefined). */
  const takenMonth = (value: unknown): string | null | undefined => {
    if (value === null || value === '') return null;
    if (typeof value !== 'string' || !/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(value)) return undefined;
    // A new month begins up to 14 hours earlier in the east than in UTC.
    return value <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 7) ? value : undefined;
  };

  app.get('/api/towers/:id/comments', (req, res) => {
    res.json(db.prepare(`SELECT c.*, ${AUTHOR_PHOTO} FROM comments c WHERE c.towerId=? AND (c.status='APPROVED' OR (c.status='PENDING' AND c.userNick=?)) ORDER BY c.createdAt DESC LIMIT 200`).all(String(req.params.id), viewerNick(req)));
  });

  app.post('/api/towers/:id/comments', requireUser, commentLimit, async (req, res) => {
    try {
      const towerId = String(req.params.id);
      const bad = btmapTower(towerId);
      if (bad) return res.status(bad.status).json({ error: bad.error });
      const message = text(req.body.text, 2000);
      const imageBase64 = typeof req.body.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      if (!message && !imageBase64) return res.status(400).json({ error: 'Wpisz treść komentarza lub dołącz zdjęcie.' });
      const status = isAdminUser(res) ? 'APPROVED' : 'PENDING';
      const createdAt = new Date().toISOString();
      let photoUrl: string | null = null;
      // Read from the photo by the page, so a wrong one is left out and not reported to the author.
      const takenAt = imageBase64 ? takenMonth(req.body.takenAt ?? null) ?? null : null;
      if (imageBase64) {
        const photoId = randomUUID();
        const stored = await storeImage(imageBase64, photoId);
        if ('error' in stored) return res.status(400).json({ error: stored.error });
        photoUrl = stored.url;
        db.prepare('INSERT INTO photos (id, towerId, userNick, url, caption, createdAt, takenAt, isMain, status) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)')
          .run(photoId, towerId, res.locals.user.nick, photoUrl, message || null, createdAt, takenAt, status);
      }
      const commentId = randomUUID();
      db.prepare('INSERT INTO comments (id, towerId, userNick, text, photoUrl, createdAt, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(commentId, towerId, res.locals.user.nick, message, photoUrl, createdAt, status);
      if (status === 'APPROVED') {
        if (photoUrl) content.ensureMain(towerId);
        db.prepare('UPDATE users SET points = points + ? WHERE id = ?').run(photoUrl ? 15 : 5, res.locals.user.id);
      } else {
        content.enqueue('COMMENT', { towerId, commentId, text: message, photoUrl, ...(takenAt ? { takenAt } : {}) }, actor(res));
      }
      res.status(201).json({ id: commentId, towerId, userNick: res.locals.user.nick, text: message, photoUrl, createdAt, status, ...(status === 'PENDING' ? { note: PENDING_NOTE } : {}) });
    } catch (err) {
      serverError(res, err, 'Wystąpił błąd podczas dodawania komentarza.');
    }
  });

  app.delete('/api/towers/:towerId/comments/:commentId', requireUser, (req, res) => {
    const comment = db.prepare('SELECT * FROM comments WHERE id=? AND towerId=?').get(String(req.params.commentId), String(req.params.towerId)) as { id: string; towerId: string; userNick: string; text: string; photoUrl?: string; status: string } | undefined;
    if (!comment) return res.status(404).json({ error: 'Nie znaleziono komentarza.' });
    const isAuthor = comment.userNick === res.locals.user.nick;
    if (!isAuthor && !isAdminUser(res)) return res.status(403).json({ error: 'Brak uprawnień do usunięcia tego komentarza.' });
    // An administrator deletes at once; so does an author taking back a comment nobody has approved yet.
    if (isAdminUser(res) || comment.status !== 'APPROVED') {
      if (comment.status !== 'APPROVED') content.withdraw('COMMENT', 'commentId', comment.id);
      content.removeComment(comment.id);
      return res.json({ success: true, message: 'Komentarz został usunięty.' });
    }
    if (content.waiting('COMMENT_DELETE', 'commentId', comment.id)) return res.status(409).json({ error: 'Usunięcie tego komentarza już czeka na akceptację.' });
    content.enqueue('COMMENT_DELETE', { towerId: comment.towerId, commentId: comment.id, text: comment.text, photoUrl: comment.photoUrl ?? null }, actor(res));
    res.status(202).json({ success: true, pending: true, message: 'Usunięcie czeka na akceptację administratora.' });
  });

  // ---- Station photos: a gallery with one main photo, a caption and the month it was taken ----
  app.get('/api/towers/:id/photos', (req, res) => res.json(
    db.prepare(`SELECT c.*, ${AUTHOR_PHOTO} FROM photos c WHERE c.towerId=? AND (c.status='APPROVED' OR (c.status='PENDING' AND c.userNick=?)) ORDER BY c.status='APPROVED' DESC, c.isMain DESC, COALESCE(c.takenAt, substr(c.createdAt,1,7)) DESC, c.createdAt DESC`)
      .all(String(req.params.id), viewerNick(req))
      .map(p => ({ ...p, isMain: Boolean(p.isMain) })),
  ));
  registerProfileRoutes(app, db, { requireUser, limit: limiter(30, 3600000, byAccount), publicUser, storeImage, content, log, newId: randomUUID });
  const photoOwnerOrAdmin = (photo: { userNick: string }, res: Response) => photo.userNick === res.locals.user.nick || isAdminUser(res);
  const photoRow = (towerId: string, photoId: string) => db.prepare('SELECT * FROM photos WHERE id=? AND towerId=?').get(photoId, towerId) as { id: string; towerId: string; url: string; userNick: string; isMain: number; caption?: string; status: string } | undefined;
  const publicPhoto = (id: string, extra: Record<string, unknown> = {}) => { const p = db.prepare('SELECT * FROM photos WHERE id=?').get(id) as Record<string, unknown>; return { ...p, isMain: Boolean(p.isMain), ...extra }; };

  app.post('/api/towers/:id/photos', requireUser, photoLimit, async (req, res) => {
    try {
      const towerId = String(req.params.id);
      const bad = btmapTower(towerId);
      if (bad) return res.status(bad.status).json({ error: bad.error });
      const caption = text(req.body.caption, 500);
      const takenAt = takenMonth(req.body.takenAt ?? null);
      if (takenAt === undefined) return res.status(400).json({ error: 'Data zdjęcia: podaj miesiąc i rok (nie z przyszłości).' });
      const imageBase64 = typeof req.body.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      if (!imageBase64) return res.status(400).json({ error: 'Dołącz zdjęcie.' });
      const id = randomUUID();
      const stored = await storeImage(imageBase64, id);
      if ('error' in stored) return res.status(400).json({ error: stored.error });
      const status = isAdminUser(res) ? 'APPROVED' : 'PENDING';
      const makeMain = req.body.makeMain === true;
      db.prepare('INSERT INTO photos (id, towerId, userNick, url, caption, createdAt, takenAt, isMain, status) VALUES (?,?,?,?,?,?,?,0,?)')
        .run(id, towerId, res.locals.user.nick, stored.url, caption || null, new Date().toISOString(), takenAt, status);
      if (status === 'APPROVED') {
        // The first photo of a station becomes its main photo.
        if (makeMain) content.setMain(towerId, id); else content.ensureMain(towerId);
        db.prepare('UPDATE users SET points = points + 15 WHERE id = ?').run(res.locals.user.id);
        return res.status(201).json(publicPhoto(id));
      }
      content.enqueue('PHOTO', { towerId, photoId: id, url: stored.url, caption, takenAt, makeMain }, actor(res));
      res.status(201).json(publicPhoto(id, { note: PENDING_NOTE }));
    } catch (err) {
      serverError(res, err, 'Wystąpił błąd podczas dodawania zdjęcia.');
    }
  });

  // PATCH, and POST for clients without PATCH (Android's HttpURLConnection).
  const editPhoto = (req: Request, res: Response) => {
    const photo = photoRow(String(req.params.id), String(req.params.photoId));
    if (!photo) return res.status(404).json({ error: 'Nie znaleziono zdjęcia.' });
    if (!photoOwnerOrAdmin(photo, res)) return res.status(403).json({ error: 'Opis może zmienić autor zdjęcia albo administrator.' });
    const changes: { caption?: string; takenAt?: string | null } = {};
    if (req.body.caption !== undefined) changes.caption = text(req.body.caption, 500);
    if (req.body.takenAt !== undefined) {
      const takenAt = takenMonth(req.body.takenAt);
      if (takenAt === undefined) return res.status(400).json({ error: 'Data zdjęcia: podaj miesiąc i rok (nie z przyszłości).' });
      changes.takenAt = takenAt;
    }
    // An administrator's edit, or one to a photo still waiting for approval, applies at once.
    if (isAdminUser(res) || photo.status !== 'APPROVED') {
      // Whoever checks the photo has to see the words it will be published with.
      if (photo.status !== 'APPROVED' && !content.correctWaiting(photo, changes) && !isAdminUser(res)) return res.status(409).json({ error: 'Tego zdjęcia nie można teraz zmienić.' });
      if (changes.caption !== undefined) db.prepare('UPDATE photos SET caption=? WHERE id=?').run(changes.caption || null, photo.id);
      if (changes.takenAt !== undefined) db.prepare('UPDATE photos SET takenAt=? WHERE id=?').run(changes.takenAt, photo.id);
      return res.json(publicPhoto(photo.id));
    }
    content.enqueue('PHOTO_EDIT', { towerId: photo.towerId, photoId: photo.id, url: photo.url, before: { caption: photo.caption ?? null }, ...changes }, actor(res));
    res.status(202).json(publicPhoto(photo.id, { pending: true, note: 'Zmiana opisu czeka na akceptację administratora.' }));
  };
  app.patch('/api/towers/:id/photos/:photoId', requireUser, editPhoto);
  app.post('/api/towers/:id/photos/:photoId', requireUser, editPhoto);

  app.post('/api/towers/:id/photos/:photoId/main', requireUser, (req, res) => {
    const towerId = String(req.params.id);
    const photo = photoRow(towerId, String(req.params.photoId));
    if (!photo) return res.status(404).json({ error: 'Nie znaleziono zdjęcia.' });
    // Anyone signed in may propose the main photo; an administrator's choice applies at once.
    if (photo.status !== 'APPROVED') return res.status(400).json({ error: 'Zdjęcie czeka jeszcze na akceptację.' });
    if (photo.isMain) return res.json(publicPhoto(photo.id));
    if (isAdminUser(res)) { content.setMain(towerId, photo.id); return res.json(publicPhoto(photo.id)); }
    if (content.waiting('PHOTO_MAIN', 'photoId', photo.id)) return res.status(409).json({ error: 'Ta zmiana już czeka na akceptację.' });
    content.enqueue('PHOTO_MAIN', { towerId, photoId: photo.id, url: photo.url, caption: photo.caption ?? null }, actor(res));
    res.status(202).json(publicPhoto(photo.id, { pending: true, note: 'Zmiana zdjęcia głównego czeka na akceptację administratora.' }));
  });

  app.delete('/api/towers/:id/photos/:photoId', requireUser, (req, res) => {
    const towerId = String(req.params.id);
    const photo = photoRow(towerId, String(req.params.photoId));
    if (!photo) return res.status(404).json({ error: 'Nie znaleziono zdjęcia.' });
    if (!photoOwnerOrAdmin(photo, res)) return res.status(403).json({ error: 'Zdjęcie może usunąć autor albo administrator.' });
    if (isAdminUser(res) || photo.status !== 'APPROVED') {
      if (photo.status !== 'APPROVED') content.withdraw('PHOTO', 'photoId', photo.id);
      content.removePhoto(photo.id);
      return res.json({ ok: true });
    }
    if (content.waiting('PHOTO_DELETE', 'photoId', photo.id)) return res.status(409).json({ error: 'Usunięcie tego zdjęcia już czeka na akceptację.' });
    content.enqueue('PHOTO_DELETE', { towerId, photoId: photo.id, url: photo.url, caption: photo.caption ?? null }, actor(res));
    res.status(202).json({ ok: true, pending: true, message: 'Usunięcie czeka na akceptację administratora.' });
  });
  type StationData = {
    operator: string; stationId: string; address: string; province: string; lat: number; lng: number;
    mastType: string; owner: string; height: number | null; notes: string; cells: unknown; sourceTowerId: string | null;
    /** The BTMap station whose mast the submitter picked: both then belong to one site. */
    mastTowerId?: string | null;
  };
  /**
   * The history entry of a save: station fields that changed (with their old values) and, for an
   * update, the cells added, removed or changed. A new station lists what it was given.
   */
  const stationDiff = (before: Record<string, unknown> | undefined, clean: StationData, cells: ReturnType<typeof diffCells>) => {
    const diff: Record<string, { old: unknown; new: unknown }> = {};
    const value = (v: unknown) => (v == null || v === '' ? null : v);
    const fields: Array<[string, unknown]> = [
      ['stationId', clean.stationId], ['address', clean.address], ['mastType', clean.mastType], ['owner', clean.owner],
      ['height', clean.height], ['notes', clean.notes],
    ];
    for (const [key, next] of fields) {
      const old = before ? value(before[key]) : null;
      if (String(old ?? '') !== String(value(next) ?? '') && (before || value(next) != null)) diff[key] = { old, new: value(next) };
    }
    if (before && (Math.abs(Number(before.lat) - clean.lat) > 1e-6 || Math.abs(Number(before.lng) - clean.lng) > 1e-6)) {
      diff.position = { old: `${Number(before.lat).toFixed(6)}, ${Number(before.lng).toFixed(6)}`, new: `${clean.lat.toFixed(6)}, ${clean.lng.toFixed(6)}` };
    }
    if (cells.length) diff.__cells = { old: null, new: cells };
    return Object.keys(diff).length ? diff : undefined;
  };
  // Publishes a reviewed station as a BTMap record. The UKE permit row it was based on is never modified.
  const publishStation = (clean: StationData, userNick: string, titles: { updated: string; created: string }, /** The hidden record of a taken-back approval, used again. */ hidden: string | null = null) => {
    if (!clean.operator || !Number.isFinite(clean.lat) || !Number.isFinite(clean.lng)) {
      throw new Error('Zgłoszenie nie zawiera operatora lub poprawnych współrzędnych stacji.');
    }
    // A BTMap station is updated in place; a registry station gets its BTMap counterpart.
    const newId = clean.sourceTowerId
      ? (clean.sourceTowerId.startsWith('BTMAP_') ? clean.sourceTowerId : 'BTMAP_' + clean.sourceTowerId.replace(/^UKE_/, ''))
      : hidden ?? ('BTMAP_' + randomUUID().slice(0, 12));
    // The BTMap record as it was before this save (none for a new station), for the history.
    const existing = db.prepare('SELECT stationId, address, mastType, owner, height, notes, lat, lng, operators FROM towers WHERE id=? AND status<>\'HIDDEN\'').get(newId) as Record<string, unknown> | undefined;
    // Cells as they were before this save: the BTMap record, or the registry station it starts from.
    const previousRow = (db.prepare("SELECT operators FROM towers WHERE id=? AND status<>'HIDDEN'").get(newId)
      ?? (clean.sourceTowerId ? db.prepare('SELECT operators FROM towers WHERE id=?').get(clean.sourceTowerId) : undefined)) as { operators?: string } | undefined;
    let previousCells: Array<Record<string, unknown>> | null = null;
    if (previousRow) {
      try {
        const prevOps = JSON.parse(String(previousRow.operators || '[]')) as Array<{ name?: string; bands?: Array<Record<string, unknown>> }>;
        previousCells = (prevOps.find(o => o.name === clean.operator) ?? prevOps[0])?.bands ?? [];
      } catch { previousCells = []; }
    }
    const ops = [{
      name: clean.operator,
      stationIds: clean.stationId ? [clean.stationId] : [],
      // No cells in the submission (place and photos first): the station keeps the ones it has.
      bands: !(Array.isArray(clean.cells) && clean.cells.length) ? (previousCells ?? []) : stampCells(clean.cells.map((c: any) => ({
        tech: c.tech,
        band: c.band,
        pci: c.pci,
        earfcn: c.earfcn,
        azimuth: c.azimuth,
        // Stored only as entered: a 5G cell without a mode is not assumed to be NSA.
        mode: c.tech === '5G' && (c.mode === 'NSA' || c.mode === 'SA') ? c.mode : undefined,
        isIot: Boolean(c.isIot),
        cellType: c.cellType || 'macro',
        // Cell identity reported from the field. Without these a published station cannot be found by eNB/gNB or cell id.
        nodeId: cellNumber(c.nodeId),
        cellId: cellNumber(c.cellId),
        lac: cellNumber(c.lac),
        tac: cellNumber(c.tac),
        rnc: cellNumber(c.rnc),
        bsic: cellNumber(c.bsic),
        bandwidth: cellNumber(c.bandwidth),
      })), previousCells, new Date().toISOString())
    }];
    // One site (mast) is shared only when the submitter picked another BTMap station's mast:
    // the new station joins that station's site, which is opened on it if it had none.
    const mast = clean.mastTowerId && clean.mastTowerId !== newId
      ? db.prepare("SELECT id, siteId FROM towers WHERE id=? AND source='BTMAP' AND status='APPROVED'").get(clean.mastTowerId) as { id: string; siteId: string | null } | undefined
      : undefined;
    const siteId = mast ? (mast.siteId || mast.id) : null;
    if (mast && !mast.siteId) db.prepare('UPDATE towers SET siteId=? WHERE id=?').run(siteId, mast.id);
    db.prepare(`
      INSERT INTO towers (
        id, stationId, address, province, lat, lng, operators,
        mastType, owner, height, notes, source, addedBy, status, createdAt, country, siteId
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BTMAP', ?, 'APPROVED', ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        addedBy = CASE WHEN towers.status='HIDDEN' THEN excluded.addedBy ELSE towers.addedBy END,
        createdAt = CASE WHEN towers.status='HIDDEN' THEN excluded.createdAt ELSE towers.createdAt END,
        status = 'APPROVED',
        siteId = COALESCE(excluded.siteId, towers.siteId),
        stationId = excluded.stationId,
        address = excluded.address,
        province = excluded.province,
        lat = excluded.lat,
        lng = excluded.lng,
        operators = excluded.operators,
        mastType = excluded.mastType,
        owner = excluded.owner,
        height = excluded.height,
        notes = excluded.notes,
        country = excluded.country,
        source = 'BTMAP'
    `).run(
      newId,
      clean.stationId || null,
      clean.address || '',
      clean.province || '',
      clean.lat,
      clean.lng,
      JSON.stringify(ops),
      clean.mastType || null,
      clean.owner || null,
      clean.height || null,
      clean.notes || null,
      userNick,
      new Date().toISOString(),
      countryAt(clean.lat, clean.lng)?.code ?? 'PL',
      siteId
    );
    recordTowerChange(db, {
      towerId: newId,
      userNick,
      changeType: clean.sourceTowerId ? 'UPDATED' : 'CREATED',
      title: clean.sourceTowerId ? titles.updated : titles.created,
      description: clean.notes || 'Zaktualizowano dane stacji w bazie BTMap.',
      diff: stationDiff(existing, clean, existing && previousCells ? diffCells(previousCells, ops[0].bands as Array<Record<string, unknown>>) : []),
    });
    return newId;
  };
  /** A submission's photos (at most 10), stored now; they join the station when it is published. */
  const MAX_SUBMISSION_PHOTOS = 10;
  type SentPhoto = { url: string; caption: string | null; takenAt?: string | null };
  const storeSubmissionPhotos = async (raw: unknown): Promise<{ photos: SentPhoto[] } | { error: string }> => {
    const list = Array.isArray(raw) ? raw.slice(0, MAX_SUBMISSION_PHOTOS) : [];
    const photos: SentPhoto[] = [];
    for (const item of list) {
      const image = typeof item?.imageBase64 === 'string' ? item.imageBase64.trim() : '';
      if (!image) continue;
      const stored = await storeImage(image, randomUUID());
      if ('error' in stored) { photos.forEach(p => content.unlinkUpload(p.url)); return { error: stored.error }; }
      photos.push({ url: stored.url, caption: text(item.caption, 500) || null, takenAt: takenMonth(item.takenAt ?? null) ?? null });
    }
    return { photos };
  };
  /** Puts a published submission's photos on its station (the moderator approved them with it). */
  const attachSubmissionPhotos = (towerId: string, photos: unknown, userNick: string) => {
    if (!Array.isArray(photos) || !photos.length) return;
    const now = new Date().toISOString();
    for (const p of photos as Array<Partial<SentPhoto>>) {
      if (typeof p?.url !== 'string') continue;
      // There already when the station was published before and the decision taken back.
      if (db.prepare('SELECT 1 FROM photos WHERE url=?').get(p.url)) { db.prepare("UPDATE photos SET status='APPROVED' WHERE url=? AND towerId=? AND status='PENDING'").run(p.url, towerId); continue; }
      db.prepare("INSERT INTO photos (id, towerId, userNick, url, caption, createdAt, takenAt, isMain, status) VALUES (?,?,?,?,?,?,?,0,'APPROVED')")
        .run(randomUUID(), towerId, userNick, p.url, p.caption ?? null, now, p.takenAt ?? null);
    }
    content.ensureMain(towerId);
  };

  /** A sent station as the queue keeps it, or what is wrong with it. Its photos are stored apart. */
  const cleanStation=(data:Record<string,any>)=>{
    const azimuths=Array.isArray(data.azimuths)?data.azimuths.map(Number):[];
    const technologies=Array.isArray(data.technologies)?data.technologies:[];
    const station={
      operator:text(data.operator,50),
      stationId:text(data.stationId,50),
      address:text(data.address,300),
      province:text(data.province,50),
      lat:Number(data.lat),
      lng:Number(data.lng),
      mastType:text(data.mastType,100),
      owner:text(data.owner,100),
      notes:text(data.notes,2000),
      azimuths,
      technologies,
    };
    const validation=validateStationSubmission({...station,height:Number(data.height)||undefined,cells:Array.isArray(data.cells)?data.cells:[]});
    if(!validation.valid){
      const error=Object.values(validation.stationErrors)[0]||
        Object.values(validation.cellErrors).flatMap(e=>Object.values(e))[0]||
        'Formularz zawiera błędy walidacji.';
      return {error,details:validation};
    }
    return {clean:{
      ...station,
      height:Number(data.height)||null,
      cells:data.cells,
      sourceTowerId:text(data.sourceTowerId,200)||null,
      mastTowerId:text(data.mastTowerId,200)||null,
      // For the moderator; a published station has no place for these.
      name:text(data.name,200)||undefined,
      backhaul:text(data.backhaul,50)||undefined,
      mastDescription:text(data.mastDescription,500)||undefined,
      editorNote:text(data.editorNote,2000)||undefined,
      photos:[] as SentPhoto[],
    }};
  };

  app.post('/api/submit',requireUser,submitLimit,async(req,res)=>{
    const type=req.body.type, data=req.body.data || {};
    if(type==='NEW_STATION'){
      const checked=cleanStation(data);
      if('error' in checked) return res.status(400).json(checked);
      const clean=checked.clean;
      const stored=await storeSubmissionPhotos(data.photos);
      if('error' in stored) return res.status(400).json({error:stored.error});
      clean.photos=stored.photos;
      const id=randomUUID();
      if (res.locals.user.role === 'ADMIN') {
        const newId = publishStation(clean, res.locals.user.nick || 'BTMAP', {
          updated: 'Weryfikacja parametrów stacji w BTMap',
          created: 'Utworzenie stacji w bazie BTMap',
        });
        attachSubmissionPhotos(newId, clean.photos, res.locals.user.nick);
        db.prepare('INSERT INTO queue(id,type,data,userNick,createdAt,userId,status) VALUES(?,?,?,?,?,?,?)').run(id,'NEW_STATION',JSON.stringify(clean),res.locals.user.nick,new Date().toISOString(),res.locals.user.id,'APPROVED');
        log(res.locals.user.nick,'NOWA_STACJA_AUTO_APPROVE',id);
        stationsChanged();
        return res.status(201).json({id,status:'APPROVED',towerId:newId});
      }
      db.prepare('INSERT INTO queue(id,type,data,userNick,createdAt,userId) VALUES(?,?,?,?,?,?)').run(id,'NEW_STATION',JSON.stringify(clean),res.locals.user.nick,new Date().toISOString(),res.locals.user.id);
      log(res.locals.user.nick,'NOWA_STACJA',id);
      return res.status(201).json({id,status:'PENDING'});
    }
    if(type==='NODE_LINK'){
      const request=cleanNodeLinkRequest(data);
      if('error' in request) return res.status(400).json({error:request.error});
      const link=resolveNodeLink(db,request);
      if('error' in link) return res.status(400).json({error:link.error});
      const tower=db.prepare('SELECT address,lat,lng FROM towers WHERE id=?').get(link.towerId) as {address:string;lat:number;lng:number};
      const clean={...link,address:tower.address,lat:tower.lat,lng:tower.lng,notes:text(data.notes,500)};
      const id=randomUUID();
      const approved=res.locals.user.role==='ADMIN';
      if(approved) saveNodeLink(db,link,res.locals.user.nick);
      db.prepare('INSERT INTO queue(id,type,data,userNick,createdAt,userId,status) VALUES(?,?,?,?,?,?,?)').run(id,'NODE_LINK',JSON.stringify(clean),res.locals.user.nick,new Date().toISOString(),res.locals.user.id,approved?'APPROVED':'PENDING');
      log(res.locals.user.nick,approved?'POWIAZANIE_NODE_AUTO_APPROVE':'POWIAZANIE_NODE',id);
      return res.status(201).json({id,status:approved?'APPROVED':'PENDING'});
    }
    if(type!=='REPORT') return res.status(400).json({error:'Nieobsługiwany typ zgłoszenia.'});
    const towerId=text(data.towerId,200), notes=text(data.notes,2000), category=text(data.category,40);
    const tower=db.prepare("SELECT * FROM towers WHERE id=?  AND status='APPROVED'").get(towerId);
    if(!tower) return res.status(404).json({error:'Nie znaleziono stacji w bazie.'});
    if(notes.length<10) return res.status(400).json({error:'Opisz problem w co najmniej 10 znakach.'});
    if(!['location','bands','other'].includes(category)) return res.status(400).json({error:'Wybierz rodzaj uwagi.'});
    const clean={towerId,notes,category,address:tower.address,lat:tower.lat,lng:tower.lng,operators:JSON.parse(String(tower.operators||'[]'))};
    const id=randomUUID(); db.prepare('INSERT INTO queue(id,type,data,userNick,createdAt,userId) VALUES(?,?,?,?,?,?)').run(id,type,JSON.stringify(clean),res.locals.user.nick,new Date().toISOString(),res.locals.user.id);
    log(res.locals.user.nick,'ZGŁOSZENIE',id);res.status(201).json({id,status:'PENDING'});
  });
  // Cells picked in the log analyser: each becomes a submission of its own, compared here once more.
  app.post('/api/submit/cells',requireUser,limiter(60,3600000,byAccount),(req,res)=>{try{
    const list=Array.isArray(req.body?.cells)?req.body.cells as Array<Record<string,unknown>>:[];
    if(!list.length||list.length>MAX_SENT)return res.status(400).json({error:`Zaznacz od 1 do ${MAX_SENT} komórek.`});
    const user=res.locals.user, source={kind:req.body.source?.kind==='file'?'file' as const:'route' as const,name:text(req.body.source?.name,120)};
    let room=MAX_WAITING_CELLS-Number((db.prepare("SELECT COUNT(*) AS n FROM queue WHERE type='CELL' AND status='PENDING' AND userId=?").get(user.id) as {n:number}).n);
    const asked=list.map(cleanAsked), checks=checkCells(db,asked.filter((c):c is AskedCell=>!!c));
    const insert=db.prepare('INSERT INTO queue(id,type,data,userNick,createdAt,userId) VALUES(?,?,?,?,?,?)'), taken=new Set<string>();
    let next=0;
    db.exec('BEGIN');
    try{
      const items=asked.map((c,i)=>{
        const check=c&&checks[next++];
        if(!c||!check||check.status==='none')return 'invalid';
        if(check.status==='known')return 'known';
        if(check.waiting)return 'waiting';
        // Without a station the moderator needs at least the place.
        if(check.doubt||(!check.station&&c.lat===null))return 'invalid';
        const azimuth=Number(list[i].azimuth), data=cellSubmission(db,c,check,source,typeof list[i].azimuth==='number'&&azimuth>=0&&azimuth<360?azimuth:null);
        const errors=validateCell(data.cell as never,data.operator,countryAt(Number(data.lat),Number(data.lng))).errors;
        if(errors.pci||errors.cellId||errors.nodeId)return 'invalid';
        if(taken.has(data.identity))return 'waiting';
        if(room--<=0)return 'full';
        taken.add(data.identity);
        insert.run(randomUUID(),'CELL',JSON.stringify(data),user.nick,new Date().toISOString(),user.id);
        return 'sent';
      });
      db.exec('COMMIT');
      const sent=items.filter(i=>i==='sent').length;
      if(sent)log(user.nick,'KOMORKI_Z_LOGU',String(sent));
      res.status(201).json({sent,items});
    }catch(e){db.exec('ROLLBACK');throw e;}
  }catch(e){serverError(res,e,'Nie udało się wysłać zgłoszeń.');}});
  /** Puts one reviewed cell on its station: the one its number names, or the one the moderator picked. Returns the station. */
  const publishCell=(data:CellSubmission,picked:string,userNick:string):Applied=>{
    const asked=cleanAsked(data.asked);
    if(!asked)throw new Error('Zgłoszenie nie zawiera poprawnej komórki.');
    const [now]=checkCells(db,[asked]);
    const named=now.station?.kind==='exact'?now.station.id:data.towerId;
    const target=picked||named;
    if(!target)throw new Error('Wybierz stację, do której należy ta komórka.');
    if(now.status==='known'&&named&&btmapId(target)===btmapId(named))return {towerId:named};
    const tower=db.prepare("SELECT * FROM towers WHERE id IN (?,?) AND status='APPROVED' ORDER BY id=? DESC LIMIT 1").get(btmapId(target),target,btmapId(target)) as Record<string,unknown>|undefined;
    if(!tower)throw new Error('Nie znaleziono stacji w bazie.');
    const operators=JSON.parse(String(tower.operators||'[]')) as Array<{name?:string;bands?:Array<Record<string,unknown>>}>;
    const op=operators.find(o=>o.name===data.operator)??operators.find(o=>o.name===data.heardIn);
    if(!op)throw new Error(`Na tej stacji nie ma operatora ${data.operator}.`);
    if(tower.source!=='UKE'&&operators.length>1)throw new Error('Ta stacja ma kilku operatorów. Dodaj komórkę w formularzu stacji.');
    const cell={...storedCell(asked,db,{id:String(tower.id)}),...(data.cell.azimuth!==undefined?{azimuth:data.cell.azimuth}:{})};
    const cells=withCell(op.bands??[],cell);
    const title=`Komórka z logu: ${describeCell(cells.find(c=>c.tech===cell.tech&&Number(c.cellId)===cell.cellId&&Number(c.nodeId)===cell.nodeId)??cell)}`;
    const created=!db.prepare("SELECT 1 FROM towers WHERE id=? AND status='APPROVED'").get(btmapId(String(tower.id)));
    const towerId=publishStation({
      operator:String(op.name),stationId:String(tower.stationId??''),address:String(tower.address??''),province:String(tower.province??''),lat:Number(tower.lat),lng:Number(tower.lng),
      mastType:String(tower.mastType??''),owner:String(tower.owner??''),height:Number(tower.height)||null,notes:String(tower.notes??''),
      cells,sourceTowerId:String(tower.id),
    },userNick,{updated:title,created:title});
    return {towerId,created,operator:String(op.name),cell,before:(op.bands??[]).find((b,i)=>cells[i]!==b)??null};
  };
  /** The reason in one sentence for clients that know no codes, and its parts for the page, which translates them. */
  const why=(reason:unknown,code:unknown)=>{const label=REASON_TEXT[String(code) as ReasonCode]?.[0];return label?{reason:[label,reason].filter(Boolean).join('. '),reasonCode:code,reasonText:reason??null}:reason?{reason}:{};};
  app.get('/api/my/submissions',requireUser,(_req,res)=>res.json(db.prepare('SELECT id,type,status,createdAt,reason,reasonCode,data FROM queue WHERE userId=? ORDER BY createdAt DESC').all(res.locals.user.id)
    .map(({data,reason,reasonCode,...r})=>{
      const d=JSON.parse(String(data||'{}'));
      const title=r.type==='CELL'?describeCell(d.cell):[d.stationId,d.address].filter(Boolean).join(' · ');
      return {...r,...(title?{title}:{}),...why(reason,reasonCode)};
    })));
  // New stations on the map before anyone has checked them: for their author and the administration.
  app.get('/api/waiting-stations',requireUser,(_req,res)=>{try{res.json({items:waitingStations(db,res.locals.user,res.locals.user.role==='ADMIN')});}catch(e){serverError(res,e,'Błąd odczytu zgłoszeń.');}});
  app.use('/api/admin',requireAdmin);
  app.get('/api/admin/queue',(_req,res)=>{
    const items=db.prepare("SELECT * FROM queue WHERE status='PENDING' ORDER BY createdAt,rowid").all().map(r=>({...r,data:JSON.parse(String(r.data))})) as Array<Record<string,any>>;
    // Cells as they compare today: an earlier decision may have put their station in the database.
    const cells=items.filter(i=>i.type==='CELL'), checks=checkCells(db,cells.map(i=>i.data.asked as AskedCell));
    cells.forEach((i,n)=>{i.data.now=checks[n];const {errors}=validateCell(i.data.cell,i.data.operator,countryAt(Number(i.data.lat),Number(i.data.lng)));i.data.warnings=Object.values(i.data.cell.band?errors:{...errors,band:'Źródło nie podaje pasma tej komórki.'});});
    for(const i of items){const from=i.adminOnly?moderators.passedOn(String(i.id)):undefined;if(from)i.passedOn=from;}
    res.json(items);
  });
  // The administrator corrects a waiting station before deciding. It stays its author's submission.
  app.post('/api/admin/queue/:id',async(req,res)=>{try{
    const id=String(req.params.id), data=req.body.data||{};
    const item=db.prepare("SELECT type,data FROM queue WHERE id=? AND status='PENDING'").get(id);
    if(!item)return res.status(404).json({error:'Zgłoszenie jest już rozpatrzone lub nie istnieje.'});
    if(item.type!=='NEW_STATION')return res.status(400).json({error:'Poprawiać można tylko zgłoszenia stacji.'});
    const before=JSON.parse(String(item.data)) as Record<string,any>, checked=cleanStation(data);
    if('error' in checked)return res.status(400).json(checked);
    const sent=Array.isArray(data.photos)?data.photos as Array<Record<string,unknown>>:[], had=(before.photos||[]) as SentPhoto[];
    // Only photos of this very submission can be kept; any other address is ignored.
    const kept=had.filter(p=>sent.some(s=>s?.url===p.url));
    const stored=await storeSubmissionPhotos(sent.filter(s=>s?.imageBase64).slice(0,Math.max(0,MAX_SUBMISSION_PHOTOS-kept.length)));
    if('error' in stored)return res.status(400).json({error:stored.error});
    const after={
      ...before,...checked.clean,
      // Which station it updates and what its author wrote are not the moderator's to change.
      sourceTowerId:before.sourceTowerId??null,editorNote:before.editorNote,
      height:data.height===undefined?before.height??null:checked.clean.height,
      photos:[...kept,...stored.photos],
      editedBy:res.locals.user.nick,editedAt:new Date().toISOString(),
    };
    // Storing photos takes a moment: someone else may have decided in the meantime.
    if(!db.prepare("UPDATE queue SET data=? WHERE id=? AND status='PENDING'").run(JSON.stringify(after),id).changes){
      stored.photos.forEach(p=>content.unlinkUpload(p.url));
      return res.status(404).json({error:'Zgłoszenie jest już rozpatrzone lub nie istnieje.'});
    }
    had.filter(p=>!kept.includes(p)).forEach(p=>content.unlinkUpload(p.url));
    log(res.locals.user.nick,'POPRAWKA_ZGLOSZENIA',id);
    res.json({ok:true,data:after});
  }catch(e){serverError(res,e,'Nie udało się zapisać poprawek.');}});
  app.get('/api/admin/logs',(_req,res)=>res.json(db.prepare('SELECT * FROM logs ORDER BY createdAt DESC LIMIT 100').all()));
  /**
   * Carries out a decision about a waiting submission; the transaction is the caller's. Reviewing a REPORT
   * never changes station data. [keep]: what is refused is hidden instead of deleted, so that it can come back.
   */
  const applyDecision=(item:{id:string;type:string;data:string;userId:string|null;userNick:string|null},action:'APPROVE'|'REJECT',{picked='',reason=null,reasonCode=null,keep=false}:{picked?:string;reason?:string|null;reasonCode?:string|null;keep?:boolean}={}):Applied=>{
    const data=JSON.parse(String(item.data||'{}')) as Record<string,any>, author=String(item.userNick||'Moderator');
    let applied:Applied={};
    // Comments and photos (new ones, edits, deletions): server/content.ts applies or drops them, with the points.
    if(isContentType(item.type)){
      if(action==='APPROVE')content.approve(item);else if(keep)content.hide(item);else content.reject(item);
    }
    if(action==='APPROVE'){
      if(item.type==='TOWER')throw new Error('Starsze zgłoszenie nie jest już obsługiwane.');
      if(item.type==='NODE_LINK'){
        // Re-resolved at approval: the station may have changed since the link was submitted.
        const request=cleanNodeLinkRequest(data);
        if('error' in request)throw new Error(request.error);
        const link=resolveNodeLink(db,request);
        if('error' in link)throw new Error(link.error);
        saveNodeLink(db,link,author);
      }
      const entries=()=>Number((db.prepare('SELECT COALESCE(MAX(rowid),0) AS n FROM tower_history').get() as {n:number}).n), last=entries();
      if(item.type==='CELL')applied=publishCell(data as unknown as CellSubmission,picked,author);
      if(item.type==='NEW_STATION'){
        const hidden=hiddenStation(db,item.id), titles={updated:'Zatwierdzenie aktualizacji stacji przez moderatora',created:'Zatwierdzenie nowej stacji przez moderatora'};
        // Published before and taken back, with other people's changes on it since: shown again as it was.
        const asItWas=hidden&&!data.editedAt&&db.prepare('SELECT 1 FROM tower_history WHERE towerId=?').get(hidden)?hidden:null;
        if(asItWas){db.prepare("UPDATE towers SET status='APPROVED' WHERE id=?").run(asItWas);recordTowerChange(db,{towerId:asItWas,userNick:author,changeType:'CREATED',title:titles.created,description:text(data.notes,2000)||undefined});}
        const towerId=asItWas??publishStation({
          operator:text(data.operator,50),
          stationId:text(data.stationId,50),
          address:text(data.address,300),
          province:text(data.province,50),
          lat:Number(data.lat),
          lng:Number(data.lng),
          mastType:text(data.mastType,100),
          owner:text(data.owner,100),
          height:Number(data.height)||null,
          notes:text(data.notes,2000),
          cells:data.cells,
          sourceTowerId:text(data.sourceTowerId,200)||null,
          mastTowerId:text(data.mastTowerId,200)||null,
        },author,titles,hidden);
        attachSubmissionPhotos(towerId,data.photos,author);
        applied={towerId};
      }
      if(applied.towerId&&entries()>last)applied.historyId=String((db.prepare('SELECT id FROM tower_history WHERE towerId=? ORDER BY rowid DESC LIMIT 1').get(applied.towerId) as {id:string}).id);
      if(item.userId&&!isContentType(item.type))db.prepare('UPDATE users SET points=points+? WHERE id=?').run(pointsFor(item.type,data),item.userId);
    }
    // A rejected station takes its photos with it.
    if(action==='REJECT'&&!keep&&item.type==='NEW_STATION')for(const p of Array.isArray(data.photos)?data.photos:[]){db.prepare("DELETE FROM photos WHERE url=? AND status='PENDING'").run(String(p?.url));content.unlinkUpload(p?.url);}
    // The author reads the reason of a refusal among their submissions.
    db.prepare('UPDATE queue SET status=?,reason=?,reasonCode=?,adminOnly=0 WHERE id=?').run(action==='APPROVE'?'APPROVED':'REJECTED',action==='REJECT'?reason:null,action==='REJECT'?reasonCode:null,item.id);
    return applied;
  };
  app.post('/api/admin/moderate',(req,res)=>{
    const item=db.prepare("SELECT * FROM queue WHERE id=? AND status='PENDING'").get(text(req.body.id,200)) as Parameters<typeof applyDecision>[0]|undefined;
    if(!item)return res.status(404).json({error:'Zgłoszenie jest już rozpatrzone lub nie istnieje.'});
    const action=req.body.action as 'APPROVE'|'REJECT';
    if(!['APPROVE','REJECT'].includes(action))return res.status(400).json({error:'Nieprawidłowa decyzja.'});
    db.exec('BEGIN');
    try {
      const {towerId}=applyDecision(item,action,{picked:text(req.body.towerId,200),reason:text(req.body.reason,500)||null});
      log(res.locals.user.nick,action,item.id);db.exec('COMMIT');
      // One more cell on a station, a comment or a refusal does not change the counts enough to count again.
      if(action==='APPROVE'&&item.type==='NEW_STATION')stationsChanged();
      res.json(towerId?{ok:true,towerId}:{ok:true});
    } catch(e){db.exec('ROLLBACK');res.status(400).json({error:(e as Error).message});}
  });
  const moderators=registerModeratorRoutes(app,db,{requireUser,limit:limiter(200,600000,byAccount),content,apply:applyDecision,onStations:stationsChanged,log});
  registerAdminRoutes(app, db, { version: APP_VERSION, syncs: { ...(si2pem ? { si2pem } : {}), ...syncs }, onDataChanged: stationsChanged, log, moderatorRequests: moderators.waitingRequests });
  app.use('/api',(_req,res)=>res.status(404).json({error:'Nie znaleziono tej funkcji API.'}));
  app.use((error:Error&{type?:string},_req:Request,res:Response,_next:NextFunction)=>{
    if(error.type==='entity.too.large')return res.status(413).json({error:'Przesyłane dane są za duże. Zdjęcie może mieć maksymalnie 15 MB.'});
    console.error(error.message);res.status(500).json({error:'Nie udało się wykonać operacji. Spróbuj ponownie.'});});
  return app;
}
