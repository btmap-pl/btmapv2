import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {openDatabase} from '../server/database.ts';
import {createApp} from '../server/app.ts';
import {addCoverage,coverageMeta,coverageQuality,coverageStats,coverageTile,ensureCoverageSchema} from '../server/coverage.ts';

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
