import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';
import {addCoverage,coverageMeta,coverageQuality,coverageStats,coverageTile,ensureCoverageSchema,LINE_ALPHA} from '../server/coverage.ts';

test('coverage keeps only grid counts and rejects implausible samples',()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);
  const ok={lat:52.4192,lng:21.3044,mcc:'260',mnc:'01',tech:'LTE',band:'1800',rsrp:-105};
  const accepted=addCoverage(db,{samples:[ok,{...ok,rsrp:-100},{...ok,lat:40},{...ok,mnc:'99'},{...ok,rsrp:5},{...ok,band:'foo'},{...ok,tech:'NR',band:'3500'}]});
  assert.equal(accepted,3);
  const rows=db.prepare('SELECT operator,tech,band,samples,rsrp_best FROM coverage ORDER BY tech').all();
  assert.deepEqual(rows.map(r=>({...r})),[{operator:'Plus',tech:'5G',band:'3500',samples:1,rsrp_best:-105},{operator:'Plus',tech:'LTE',band:'1800',samples:2,rsrp_best:-100}]);
  assert.equal(coverageMeta(db).layers.length,2);
  assert.throws(()=>addCoverage(db,{samples:new Array(501).fill(ok)}));
  db.close();
});

test('coverage tile is a png that is empty where nothing was measured',()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);
  addCoverage(db,{samples:[{lat:52.4192,lng:21.3044,mcc:'260',mnc:'06',tech:'LTE',band:'800',rsrp:-95}]});
  // z14 tile containing the point, and a far-away tile.
  const z=14,n=2**z,x=Math.floor((21.3044+180)/360*n),r=52.4192*Math.PI/180,y=Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n);
  const hit=coverageTile(db,z,x,y,{operator:'Play'}),miss=coverageTile(db,z,x+5,y,{operator:'Play'});
  assert.equal(hit.subarray(1,4).toString(),'PNG');
  assert.ok(hit.length>miss.length);
  assert.equal(coverageTile(db,z,x,y,{operator:'Play',band:'1800'}).length,miss.length);
  assert.throws(()=>coverageTile(db,z,x,y,{operator:'Nope'}));
  db.close();
});

test('coverage api accepts samples and serves tiles',async()=>{
  const db=openDatabase(':memory:');const server=createApp(db).listen(0);await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
  const post=await fetch(`${base}/api/coverage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({samples:[{lat:52.2,lng:21,mcc:'260',mnc:'02',tech:'LTE',band:'2600',rsrp:-90}]})});
  assert.deepEqual(await post.json(),{accepted:1});
  const meta=await (await fetch(`${base}/api/coverage/meta`)).json();
  assert.equal(meta.layers[0].operator,'T-Mobile');
  const tile=await fetch(`${base}/api/coverage/tiles/10/571/336.png?operator=T-Mobile`);
  assert.equal(tile.headers.get('content-type'),'image/png');
  assert.equal((await fetch(`${base}/api/coverage/tiles/10/99999/1.png?operator=T-Mobile`)).status,400);
  server.close();db.close();
});

test('coverage stats give each operator its share of the measured area and of its bands',()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);
  const at=(i:number)=>({lat:52.2+i*0.001,lng:21});
  const samples=[
    // Plus in 4 squares: 1800 everywhere, 800 in two; Play in 2 of the same squares, Orange in a fifth.
    ...[0,1,2,3].map(i=>({...at(i),mcc:'260',mnc:'01',tech:'LTE',band:'1800',rsrp:-90})),
    ...[0,1].map(i=>({...at(i),mcc:'260',mnc:'01',tech:'LTE',band:'800',rsrp:-115})),
    ...[0,1].map(i=>({...at(i),mcc:'260',mnc:'06',tech:'LTE',band:'800',rsrp:-112})),
    {...at(4),mcc:'260',mnc:'03',tech:'NR',band:'3600',rsrp:-100},
  ];
  addCoverage(db,{samples});
  const s=coverageStats(db);
  assert.equal(s.measured.cells,5);
  assert.equal(s.measured.samples,samples.length);
  assert.ok(s.measured.km2>0.05&&s.measured.km2<0.07);
  const plus=s.operators.find(o=>o.operator==='Plus')!,play=s.operators.find(o=>o.operator==='Play')!;
  assert.equal(plus.cells,4);
  assert.ok(Math.abs(plus.percent-80)<0.2);
  assert.ok(Math.abs(play.percent-40)<0.2);
  // Plus: 1800 covers everything, 800 half; the best band decides the signal class.
  assert.deepEqual(plus.bands.map(b=>[b.band,Math.round(b.percent)]),[['1800',100],['800',50]]);
  assert.deepEqual(plus.quality,{good:100,fair:0,poor:0});
  assert.deepEqual(play.quality,{good:0,fair:0,poor:100});
  assert.equal(s.operators.find(o=>o.operator==='Orange')!.techs[0].tech,'5G');
  assert.equal(coverageQuality('GSM',-80),'fair');
  db.close();
});

test('romanian and ukrainian measurements land on their networks, including band 2 (1900)',()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);
  const accepted=addCoverage(db,{samples:[
    // Vodafone RO B2 in Baia Mare, Orange RO n78, Kyivstar LTE in Kyiv, lifecell B40.
    {lat:47.66,lng:23.58,mcc:'226',mnc:'01',tech:'LTE',band:'1900',rsrp:-69},
    {lat:47.66,lng:23.58,mcc:'226',mnc:'10',tech:'NR',band:'3500',rsrp:-95},
    {lat:50.45,lng:30.52,mcc:'255',mnc:'03',tech:'LTE',band:'1800',rsrp:-90},
    {lat:50.45,lng:30.52,mcc:'255',mnc:'06',tech:'LTE',band:'2300',rsrp:-100},
  ]});
  assert.equal(accepted,4);
  assert.deepEqual(coverageStats(db,'RO').operators.map(o=>o.operator).sort(),['Orange RO','Vodafone RO']);
  assert.ok(coverageStats(db,'UA').operators.some(o=>o.operator==='Kyivstar'));
  db.close();
});

test('coverage by signal and by technology is drawn in the colours of its legend',async()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);ensureCoverageSchema(db); // adding the column twice is harmless
  const at=(lat:number,tech:string,band:string,rsrp:number,ca?:unknown)=>({lat,lng:21.0008,mcc:'260',mnc:'06',tech,band,rsrp,ca});
  addCoverage(db,{samples:[
    at(52.2005,'LTE','800',-120),at(52.2005,'LTE','1800',-80), // the best band counts
    at(52.2205,'LTE','1800',-100,true),at(52.2205,'GSM','900',-60),
    at(52.2405,'NR','3500',-110),at(52.2605,'GSM','900',-80,true), // 4G+ is LTE only
    at(52.2805,'LTE','1800',-100,'yes'),
  ]});
  assert.equal(coverageMeta(db).layers.find(l=>l.tech==='LTE'&&l.band==='1800')!.aggregated,1);
  const {default:sharp}=await import('sharp');
  const z=16,n=2**z;
  const colour=async(lat:number,style:'signal'|'tech'|undefined)=>{
    const px=(21.0008+180)/360*n*256,r=lat*Math.PI/180,py=(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n*256;
    const tile=coverageTile(db,z,Math.floor(px/256),Math.floor(py/256),{operator:'Play',style});
    const raw=await sharp(tile).raw().toBuffer(),i=(Math.floor(py%256)*256+Math.floor(px%256))*4;
    return '#'+[0,1,2].map(c=>raw[i+c].toString(16).padStart(2,'0')).join('');
  };
  assert.deepEqual(await Promise.all([52.2005,52.2205,52.2405,52.2605,52.2805].map(l=>colour(l,'tech'))),['#4aa8ff','#1d4ed8','#c026d3','#8a94a3','#4aa8ff']);
  assert.deepEqual(await Promise.all([52.2005,52.2205,52.2405].map(l=>colour(l,'signal'))),['#16a34a','#16a34a','#f97316']);
  assert.equal(await colour(52.2005,undefined),'#8c6ec8');
  db.close();
});

test('squares next to each other keep their own technology and join across tiles',async()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);
  const samples=[];
  for(let y=0;y<30;y++)for(let x=0;x<30;x++)samples.push({lat:52.2+y*0.001+0.0005,lng:21+x*0.0016+0.0008,mcc:'260',mnc:'06',tech:x<15?'LTE':'NR',band:x<15?'800':'3500',rsrp:-90});
  for(let i=0;i<samples.length;i+=500)addCoverage(db,{samples:samples.slice(i,i+500)});
  const {default:sharp}=await import('sharp');
  const z=14,n=2**z,y=Math.floor((1-Math.log(Math.tan(52.215*Math.PI/180)+1/Math.cos(52.215*Math.PI/180))/Math.PI)/2*n);
  const seen=new Map<string,number>();
  for(let x=Math.floor((21+180)/360*n);x<=Math.floor((21.048+180)/360*n);x++){
    const raw=await sharp(coverageTile(db,z,x,y,{operator:'Play',style:'tech'})).raw().toBuffer();
    for(let i=0;i<raw.length;i+=4)if(raw[i+3]===LINE_ALPHA){const c='#'+[0,1,2].map(k=>raw[i+k].toString(16).padStart(2,'0')).join('');seen.set(c,(seen.get(c)??0)+1);}
  }
  const total=[...seen.values()].reduce((a,b)=>a+b,0),pure=(seen.get('#4aa8ff')??0)+(seen.get('#c026d3')??0);
  assert.ok(pure/total>0.95,`mixed colours: ${(100-pure/total*100).toFixed(1)}%`);
  db.close();
});

test('odrzucone pomiary są liczone według powodu, bez miejsca i sieci, a kafelki się od nich nie odświeżają',()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);
  const kyiv={lat:50.45,lng:30.52,mcc:'255',mnc:'06',tech:'LTE',band:'1800',rsrp:-90,ca:true};
  // Zakłócany GPS: telefon w sieci lifecell, a pozycja w Limie.
  assert.equal(addCoverage(db,{samples:[{...kyiv,lat:-12.05,lng:-77.04},{...kyiv,lat:-12.05,lng:-77.04},{...kyiv,rsrp:5},{...kyiv,band:'x'},{...kyiv,mcc:'716'}]}),0);
  addCoverage(db,{samples:[{...kyiv,lat:-12.05,lng:-77.04}]});
  const rows=db.prepare("SELECT substr(key,20) AS why,value FROM coverage_meta WHERE key LIKE 'refused:%' ORDER BY why").all() as Array<{why:string;value:string}>;
  assert.deepEqual(rows.map(r=>[r.why,r.value]),[['band','1'],['network','1'],['place','3'],['signal','1']]);
  assert.equal(coverageMeta(db).version,'0');
  assert.equal(addCoverage(db,{samples:[kyiv]}),1);
  assert.notEqual(coverageMeta(db).version,'0');
});

test('a drive is drawn as a line about as wide as a street, close to where it went and whole across tiles',async()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);
  // About 6 km along a slanting road, a measurement every ~30 m.
  const road=(k:number)=>({lat:52.2+k*0.03,lng:21+k*0.08});
  const samples=Array.from({length:201},(_,i)=>({...road(i/200),mcc:'260',mnc:'06',tech:'LTE',band:'800',rsrp:-90}));
  addCoverage(db,{samples});
  const {default:sharp}=await import('sharp');
  const project=(lat:number,lng:number,z:number)=>{const r=lat*Math.PI/180,n=2**z*256;return [(lng+180)/360*n,(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n];};
  for(const z of [13,15,17]){
    const tiles=new Map<string,Buffer>();
    const alpha=async(px:number,py:number)=>{
      const x=Math.floor(px/256),y=Math.floor(py/256),key=`${x}/${y}`;
      if(!tiles.has(key))tiles.set(key,await sharp(coverageTile(db,z,x,y,{operator:'Play'})).raw().toBuffer());
      return tiles.get(key)![((Math.floor(py)-y*256)*256+Math.floor(px)-x*256)*4+3];
    };
    const metre=2**z*256/(40075016.7*Math.cos(52.2*Math.PI/180));
    const [ax,ay]=project(52.2,21,z),[bx,by]=project(52.23,21.08,z),len=Math.hypot(bx-ax,by-ay),nx=-(by-ay)/len,ny=(bx-ax)/len;
    for(let k=0.05;k<=0.95;k+=0.01){
      const {lat,lng}=road(k),[x,y]=project(lat,lng,z);
      // Walks across the road: one line, never missing, also where a tile ends.
      let width=0,sum=0;
      for(let d=-150*metre;d<=150*metre;d+=0.5){const a=await alpha(x+d*nx,y+d*ny)/LINE_ALPHA;width+=a/2;sum+=a/2*d;}
      assert.ok(width>=3&&width<=14,`z${z}: ${width.toFixed(1)} px wide at ${k.toFixed(2)}`);
      assert.ok(Math.abs(sum/width)<=35*metre+1,`z${z}: ${(sum/width/metre).toFixed(0)} m off the road at ${k.toFixed(2)}`);
    }
  }
  db.close();
});

test('a square remembers where it was measured only when asked to, to about 10 m, and the line goes there',async()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);
  // A road along the edge of its squares, 45 m from their middle.
  const road=(i:number)=>({lat:52.2001,lng:21+i*0.0008,mcc:'260',mnc:'06',tech:'LTE',band:'800',rsrp:-90});
  const drive=(exact:unknown,mnc:string)=>addCoverage(db,{samples:Array.from({length:60},(_,i)=>({...road(i),mnc,exact}))});
  drive(true,'06');drive(undefined,'02');drive('yes','03');
  const kept=db.prepare('SELECT operator,SUM(placed) AS n,SUM(place_x) AS x,SUM(place_y) AS y FROM coverage GROUP BY operator ORDER BY operator').all().map(r=>({...r}));
  assert.deepEqual(kept.filter(r=>r.operator!=='Play'),[{operator:'Orange',n:0,x:0,y:0},{operator:'T-Mobile',n:0,x:0,y:0}]);
  assert.equal(kept.find(r=>r.operator==='Play')!.n,60);
  const {default:sharp}=await import('sharp');
  const z=16,n=2**z*256,r=52.2001*Math.PI/180,px=(21.024+180)/360*n,py=(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n;
  const metres=40075016*Math.cos(r)/n;
  /** How far from the road the line crosses the middle of the drive. */
  const off=async(operator:string)=>{
    const ty=Math.floor(py/256),tx=Math.floor(px/256),rows:number[]=[];
    for(const d of [-1,0,1]){const raw=await sharp(coverageTile(db,z,tx,ty+d,{operator})).raw().toBuffer();for(let y=0;y<256;y++)if(raw[(y*256+Math.floor(px%256))*4+3]>120)rows.push((ty+d)*256+y+0.5);}
    return Math.abs(rows.reduce((a,b)=>a+b,0)/rows.length-py)*metres;
  };
  assert.ok(await off('Play')<8,`${await off('Play')} m`);
  assert.ok(await off('T-Mobile')>30);
  // A database from before: the columns are added, what was measured stays.
  const old=openDatabase(':memory:');
  old.exec("DROP TABLE IF EXISTS coverage;CREATE TABLE coverage(operator TEXT NOT NULL,tech TEXT NOT NULL,band TEXT NOT NULL,gy INTEGER NOT NULL,gx INTEGER NOT NULL,samples INTEGER NOT NULL,rsrp_sum INTEGER NOT NULL,rsrp_best INTEGER NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(operator,tech,band,gy,gx)) WITHOUT ROWID;INSERT INTO coverage VALUES('Play','LTE','800',52200,13125,3,-270,-80,'x')");
  ensureCoverageSchema(old);
  assert.deepEqual({...old.prepare('SELECT samples,ca,placed FROM coverage').get()},{samples:3,ca:0,placed:0});
  db.close();old.close();
});

test('a tight bend is drawn round the bend, without a short cut across it',async()=>{
  const db=openDatabase(':memory:');ensureCoverageSchema(db);
  // Places in grid steps from the corner of a square: in, round through two squares on the right, and back.
  const at=(x:number,y:number)=>({lat:(52200+y)*0.001+1e-6,lng:(13125+x)*0.0016+1e-6});
  addCoverage(db,{samples:[[0.5,0],[1.5,0.5],[1.5,1.5],[0.5,1.9]].map(([x,y])=>({...at(x,y),mcc:'260',mnc:'06',tech:'LTE',band:'800',rsrp:-90,exact:true}))});
  const {default:sharp}=await import('sharp');
  const z=17,n=2**z*256;
  const covered=async(x:number,y:number)=>{
    const p=at(x,y),r=p.lat*Math.PI/180,px=(p.lng+180)/360*n,py=(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n;
    const raw=await sharp(coverageTile(db,z,Math.floor(px/256),Math.floor(py/256),{operator:'Play'})).raw().toBuffer();
    return raw[(Math.floor(py%256)*256+Math.floor(px%256))*4+3]>0;
  };
  assert.deepEqual([await covered(1.55,1.05),await covered(0.55,1)],[true,false]);
  db.close();
});
