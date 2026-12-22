const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../js/project');
const G = require('../js/geometry');
const R = require('../js/solar/reflection');
const S = require('../js/solar/sun');
const A = require('../js/solar/annual');
const createRunner = require('../js/solar/annual-runner');
function example() {
  const project = P.createProject();
  project.simulation = { instantUTC: '2026-03-20T12:00:00.000Z', annualYear: 2026 };
  const origin = { lat: 46.5197, lng: 6.6323 };
  const east = { lat: 46.51969999874551, lng: 6.632836575838155 };
  project.fields = [origin, east].map((center, index) => ({
    ...P.createField(center, index), azimuthDeg: 0, inclinationDeg: 25,
    heightM: 10, terrainAltitudeM: 500
  }));
  project.observers = [{ ...P.createObserver({ lat: 46.520145163511394, lng: 6.632354386982115 }),
    terrainAltitudeM: 500, heightM: 4.304916404104228 }];
  return project;
}
const finish = (iterator) => { let step; while (!(step = iterator.next()).done) {} return step.value; };
const near = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
let full;
function reference() { return full ||= finish(A.run(example(), 2026)); }

test('année sauvegardée, anciens v2 lisibles, validation stricte et signature indépendante de l’instant', () => {
  const p = example(); assert.equal(p.simulation.annualYear, 2026);
  p.simulation.annualYear = 2024; assert.equal(P.parse(P.serialize(p)).simulation.annualYear, 2024);
  for (const value of [1901, 2100, 2026.5, null, '2026']) {
    const invalid = structuredClone(p); invalid.simulation.annualYear = value; assert.throws(() => P.validateProject(invalid));
  }
  const sig = A.signature(p, 2024);
  p.simulation.instantUTC = '2026-07-01T12:00:00.000Z'; p.map.zoom--;
  assert.equal(A.signature(p, 2024), sig);
  assert.notEqual(A.signature(p, 2025), sig);
  p.fields[0].beamSpreadDeg++; assert.notEqual(A.signature(p, 2024), sig);
  p.fields[0].beamSpreadDeg--; p.observers[0].heightM++; assert.notEqual(A.signature(p, 2024), sig);
});

test('année suisse complète : frontières UTC, bissextile et journées de 23/25 heures', () => {
  const days = A.calendar(2026), leap = A.calendar(2024);
  assert.equal(days.length, 365); assert.equal(leap.length, 366);
  assert.equal(new Date(days[0].startMs).toISOString(), '2025-12-31T23:00:00.000Z');
  assert.equal(new Date(days.at(-1).endMs).toISOString(), '2026-12-31T23:00:00.000Z');
  for (const [date, hours] of [['2026-03-29',23], ['2026-10-25',25]]) {
    const d = days.find(d => d.date === date); assert.equal((d.endMs-d.startMs)/3600000, hours);
  }
  assert.ok(leap.some(d=>d.date==='2024-02-29'));
  assert.equal(A.calendar(1902).length,365); assert.equal(A.calendar(2099).length,365);
});

test('union multi-champs : simultanéité, inclusion, contact exact, trous et entrées non mutées', () => {
  const spans = [{startMs:10,endMs:20},{startMs:0,endMs:15},{startMs:20,endMs:30},{startMs:4,endMs:6},{startMs:40,endMs:50}];
  const before = JSON.stringify(spans);
  assert.deepEqual(A.union(spans), [{startMs:0,endMs:30},{startMs:40,endMs:50}]);
  assert.equal(JSON.stringify(spans),before);
  assert.deepEqual(A.subtract([{startMs:0,endMs:60}], A.union(spans)), [{startMs:30,endMs:40},{startMs:50,endMs:60}]);
  assert.deepEqual(A.subtract([{startMs:0,endMs:10}], [{startMs:10,endMs:20}]),[{startMs:0,endMs:10}]);
});

test('agrégation : deux champs pendant 15 minutes donnent 15 minutes, inconnus distincts', () => {
  const minute = 60000, days = [{date:'2026-01-01',startMs:0,endMs:60*minute}];
  const hit = {startMs:10*minute,endMs:25*minute};
  const o = A.aggregate('o', [{potential:[hit],unknown:[]},{potential:[hit],unknown:[{startMs:0,endMs:60*minute}]}],days);
  near(o.lowerBoundMinutes,15); near(o.unknownMinutes,45); assert.equal(o.complete,false);
  near(o.days[0].potentialMinutes,15); near(o.maxDailyMinutes,15); assert.equal(o.daysWithPotential,1);
  assert.deepEqual(o.dailyBins,[1,0,0,0]);
  const missing = A.aggregate('o',[{potential:[],unknown:[{startMs:0,endMs:60*minute}]}],days);
  assert.equal(missing.lowerBoundMinutes,0); assert.equal(missing.unknownMinutes,60); assert.equal(missing.complete,false);
});

test('cumuls journaliers : coupure à minuit, heure répétée comptée en temps réel', () => {
  const days = A.calendar(2026);
  const a = Date.parse('2026-10-24T21:50Z'), b = Date.parse('2026-10-25T02:10Z');
  const sums = A.daily([{startMs:a,endMs:b}],days);
  near(sums[days.findIndex(d=>d.date==='2026-10-24')],10);
  near(sums[days.findIndex(d=>d.date==='2026-10-25')],250);
  near(sums.reduce((x,y)=>x+y,0),260);
  assert.match(A.localTime(Date.parse('2026-10-25T00:30Z')),/02:30:00\+02:00$/);
  assert.match(A.localTime(Date.parse('2026-10-25T01:30Z')),/02:30:00\+01:00$/);
});

test('affinement des frontières : transition analytique à 17.3 secondes et trois états', () => {
  const spans = [];
  const f = t => t < 17300 ? 'clear' : t < 41500 ? 'potential' : 'unknown';
  A.bridge(f,0,f(0),60000,f(60000),(status,a,b)=>spans.push({status,startMs:a,endMs:b}));
  const hits = A.union(spans.filter(s=>s.status==='potential'));
  near(hits[0].startMs,17300,1000); near(hits.at(-1).endMs,41500,1000);
  near(A.duration(spans),1);
  // Explicit sampling limitation: identical ends do not trigger a search inside.
  let calls=0; A.bridge(()=>{calls++; return 'potential';},0,'clear',60000,'clear',()=>{});
  assert.equal(calls,0);
  const reasons = [];
  A.bridge(() => { throw new Error('Une différence de motif ne raffine pas la durée'); },
    0, 'unknown:tuile', 60000, 'unknown:relief',
    (value, startMs, endMs) => reasons.push({ value, startMs, endMs }), 1000, () => 'unknown');
  assert.deepEqual(reasons, [
    { value: 'unknown:tuile', startMs: 0, endMs: 30000 },
    { value: 'unknown:relief', startMs: 30000, endMs: 60000 }
  ]);
  assert.deepEqual(A.union(reasons), [{ startMs: 0, endMs: 60000 }]);
});

test('optimisation angulaire conservatrice comparée au moteur instantané, proche et lointain', () => {
  const p=example(), f=p.fields[0];
  for(let i=0;i<80;i++) {
    f.inclinationDeg = i%85; f.azimuthDeg=(i*137)%360;
    const o={...p.observers[0],heightM: i%2?150:10, center:G.offset(f.center,Math.sin(i)*(i%2?500:10),Math.cos(i)*(i%3?100:2))};
    const panel=R.surface(f), prepared=R.preparePair(f,o,panel);
    for(let h=0;h<24;h++) {
      const sun=S.position(Date.UTC(2026,i%12,15,h),f.center);
      assert.equal(R.evaluatePair(prepared,sun,true).status,R.pair(f,o,sun,panel).status);
    }
  }
});

test('année réelle multi-champs : couverture 525600 minutes, sommes cohérentes et fusion effective', () => {
  const r=reference(), o=r.observers[0]; assert.equal(r.samples,525600); assert.equal(r.observers.length,1);
  assert.ok(r.refinements>0); assert.equal(r.pairs.length,2);
  near(o.lowerBoundMinutes / 60, 329.29, 0.01); assert.equal(o.unknownMinutes,0); assert.equal(o.complete,true);
  near(o.days.reduce((s,d)=>s+d.potentialMinutes,0),o.lowerBoundMinutes);
  near(o.days.reduce((s,d)=>s+d.unknownMinutes,0),o.unknownMinutes);
  assert.ok(o.lowerBoundMinutes <= r.pairs.reduce((s,p)=>s+A.duration(p.potential),0));
  for(const spans of [o.potential,o.unknown,...r.pairs.flatMap(p=>[p.potential,p.unknown])]) spans.forEach((s,i)=>{
    assert.ok(s.startMs>=r.startMs && s.endMs<=r.endMs && s.endMs>s.startMs);
    if(i) assert.ok(spans[i-1].endMs<s.startMs);
  });
  assert.deepEqual(A.subtract(o.unknown,o.potential),o.unknown);
});

test('année avec deux faisceaux simultanés : durée fusionnée strictement inférieure à la somme', () => {
  const p=example(); p.fields.forEach(f=>f.beamSpreadDeg=60);
  assert.ok(R.calculate(p).rows.every(row=>row.status==='potential'));
  const r=finish(A.run(p));
  assert.ok(r.observers[0].lowerBoundMinutes < r.pairs.reduce((sum,pair)=>sum+A.duration(pair.potential),0));
});

test('frontières physiques annuelles confrontées à un balayage indépendant à la seconde', () => {
  const r=reference(), p=example(), day=r.observers[0].days.find(d=>d.date==='2026-03-20');
  const panel=p.fields.map(f=>R.surface(f));
  let minutes=0;
  for(let t=Date.parse('2026-03-19T23:00Z')+500;t<Date.parse('2026-03-20T23:00Z');t+=1000) {
    if(p.fields.some((f,i)=>R.pair(f,p.observers[0],S.position(t,f.center),panel[i]).status==='potential')) minutes+=1/60;
  }
  near(day.potentialMinutes,minutes,0.1);
});

test('entrées manquantes, hors domaine et absence connue : jamais de faux bilan complet', () => {
  const p=example(); p.observers[0].heightM=null;
  let r=finish(A.run(p,2024)); assert.equal(r.complete,false); assert.equal(r.observers[0].unknownMinutes,366*1440);
  assert.equal(r.observers[0].days.length,366); assert.match(r.pairs[0].issue,/Altitude/);
  p.observers[0].heightM=0; p.observers[0].center=G.offset(p.fields[0].center,5000,0);
  r=finish(A.run(p)); assert.equal(r.complete,false); assert.match(r.pairs[0].issue,/2 km/);
  p.fields=[p.fields[0]]; p.fields[0].inclinationDeg=0;
  p.observers[0].center=p.fields[0].center;
  r=finish(A.run(p)); assert.equal(r.complete,true); assert.equal(r.observers[0].unknownMinutes,0); assert.equal(r.observers[0].lowerBoundMinutes,0);
  p.observers=[]; assert.throws(()=>finish(A.run(p)),/observateur/);
});

test('CSV : totaux, jours, périodes par champ et fusion, heures UTC et locales, échappement', () => {
  const p=example();
  // Observer low above the plane, east of a horizontal roof: grazing sunlight
  // can reach it near sunset on some days.
  const f=p.fields[0]; p.fields=[f]; f.inclinationDeg=0;
  p.observers[0].center=G.offset(f.center,100,0);
  p.observers[0].terrainAltitudeM=f.terrainAltitudeM;
  p.observers[0].heightM=f.heightM+1;
  p.observers.push({...p.observers[0], id:'incomplet', heightM:null});
  const r=finish(A.run(p));
  assert.equal(r.observers[0].unknownMinutes,0);
  // Grazing sunset light seen within 20° of the Sun: double glare, excluded from the evaluation.
  assert.ok(r.observers[0].doubleMinutes>0);
  assert.equal(r.observers[0].lowerBoundMinutes,0);
  near(r.observers[0].days.reduce((t,d)=>t+d.doubleMinutes,0), r.observers[0].doubleMinutes, 1e-6);
  r.names.observers[0].name='=FORMULE;"essai"\nseconde ligne';
  for(const kind of ['summary','daily','intervals']) {
    const csv=A.csv(r,kind); assert.ok(csv.startsWith('\uFEFF')); assert.ok(csv.includes("'=FORMULE;"));
    assert.ok(csv.includes('""essai""')); assert.ok(csv.includes(A.VERSION)); assert.ok(csv.includes('2026'));
  }
  const csv=A.csv(r,'intervals'); assert.ok(csv.includes('"union"')); assert.ok(csv.includes('"champ"'));
  assert.ok(csv.includes('"unknown"')); assert.ok(csv.includes('"double"'));
  assert.match(A.csv(r,'daily'),/double_eblouissement_exclu_min/); for (const kind of ['daily','summary','intervals']) assert.match(A.csv(r,kind),/angle_double_eblouissement_deg/); assert.match(A.csv(r,'summary'),/double_eblouissement_exclu_h/); assert.match(csv,/\+0[12]:00/); assert.match(csv,/\.\d{3}Z/);
});

test('runner : annulation, erreur et messages tardifs ne publient jamais un ancien résultat', () => {
  const workers=[]; let received=[];
  class FakeWorker { constructor(){workers.push(this);} terminate(){this.stopped=true;} postMessage(data){this.data=data;} }
  const runner=createRunner({Worker:FakeWorker,location:{protocol:'http:'},clearTimeout(){}});
  const callbacks={result:r=>received.push(r),error:e=>received.push(e.message),progress:p=>received.push(p)};
  runner.start(example(),2026,callbacks); const first=workers[0]; runner.cancel();
  first.onmessage({data:{id:first.data.id,type:'result',result:'old'}}); assert.deepEqual(received,[]); assert.equal(first.stopped,true);
  runner.start(example(),2024,callbacks); const second=workers[1];
  second.onmessage({data:{id:second.data.id,type:'progress',progress:0.4}});
  second.onmessage({data:{id:second.data.id,type:'result',result:'current'}});
  second.onerror(); assert.deepEqual(received,[0.4,'current']); assert.equal(second.stopped,true);
});

test('mode fichier : calcul découpé annulable et résultat identique pour un cas statique', () => {
  let queue=[], received=[], clock=0;
  const platform={location:{protocol:'file:'},performance:{now:()=>clock+=10},setTimeout(fn){queue.push(fn);return queue.length;},clearTimeout(){}};
  const runner=createRunner(platform), p=example();
  runner.start(p,2026,{result:r=>received.push(r),progress:()=>{}});
  queue.shift()(); runner.cancel(); while(queue.length)queue.shift()(); assert.deepEqual(received,[]);
  p.observers[0].heightM=null;
  runner.start(p,2026,{result:r=>received.push(r)}); while(queue.length)queue.shift()();
  assert.equal(received.length,1); assert.deepEqual(received[0],finish(A.run(p,2026)));
});

test('vrai script worker : chargement local, projet validé, résultat et erreur structurés', () => {
  const messages=[], base=path.join(__dirname,'../js/solar'); let context;
  const sandbox={console, Intl, TextEncoder, performance, postMessage:msg=>messages.push(msg)};
  sandbox.self=sandbox;
  sandbox.importScripts=(...files)=>files.forEach(file=>vm.runInContext(fs.readFileSync(path.resolve(base,file.split('?')[0]),'utf8'),context));
  context=vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(base,'annual-worker.js'),'utf8'),context);
  const p=example(); p.observers[0].heightM=null;
  context.onmessage({data:{id:7,project:p,year:2026}});
  assert.equal(messages.at(-1).type,'result'); assert.equal(messages.at(-1).id,7); assert.equal(messages.at(-1).result.complete,false);
  context.onmessage({data:{id:8,project:{},year:2026}});
  assert.equal(messages.at(-1).type,'error'); assert.equal(messages.at(-1).id,8);
});

test('interface : année saisie conservée avant changement de focus, saisie invalide non enregistrée', () => {
  const elements=new Map();
  const element=id=>{
    if(!elements.has(id)) elements.set(id,{value:'',handlers:{},addEventListener(type,fn){this.handlers[type]=fn;},setAttribute(){},checkValidity(){return Number.isInteger(Number(this.value)) && Number(this.value)>=1902 && Number(this.value)<=2099;},get valueAsNumber(){return Number(this.value);}});
    return elements.get(id);
  };
  const p=example();p.simulation.annualYear=2024;
  const sandbox={document:{getElementById:element,activeElement:null},SolarAnnualRunner:()=>({cancel(){}})};
  sandbox.window={addEventListener(){}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/annual-ui.js'),'utf8'),sandbox);
  let ui;
  ui=new sandbox.window.SolarAnnualUI({getProject:()=>p,setYear:year=>{p.simulation.annualYear=year;ui.sync(p);return true;},validateInputs:()=>true});
  ui.sync(p);element('annual-year').value='2026';
  element('annual-year').handlers.input();
  assert.equal(p.simulation.annualYear,2026);assert.equal(Number(element('annual-year').value),2026);
  element('annual-year').value='202';element('annual-year').handlers.input();
  assert.equal(p.simulation.annualYear,2026);assert.equal(element('annual-year').value,'202');
});

test('le bilan annuel classe les reflets possibles comme indéterminés si les bâtiments manquent', () => {
  const project = example();
  project.simulation.buildings = true;
  const masked = finish(A.run(project, 2026));
  assert.ok(reference().observers.some(o => o.lowerBoundMinutes > 0));
  assert.ok(masked.observers.some(o => o.unknownMinutes > 0));
  assert.ok(masked.observers.every(o => o.lowerBoundMinutes === 0));
  assert.match(A.csv(masked, 'summary'), /masque_batiments_3d/);
});

test('le masque du relief classe les reflets non vérifiables comme indéterminés dans le bilan', () => {
  const project = example();
  project.simulation.relief = true;
  const withoutData = finish(A.run(project, 2026));
  const baseline = reference();
  // Without relief data the Sun is not proven visible: double glare stays open too.
  assert.deepEqual(withoutData.pairs.map(p => p.unknown), baseline.pairs.map(p => A.union([...p.potential, ...p.double])));
  assert.ok(withoutData.observers.every(observer => observer.lowerBoundMinutes === 0));
  assert.match(A.csv(withoutData, 'summary'), /edition_relief.*horizon_relief_km/);
  for (const pair of withoutData.pairs.filter(pair => pair.unknown.length)) {
    assert.deepEqual(A.union(pair.diagnostics), pair.unknown);
    assert.ok(pair.diagnostics.every(span => span.reason === 'Couverture du relief incomplète.'));
  }
  assert.match(A.csv(withoutData, 'intervals'), /Couverture du relief incomplète/);
});

test('terrain plat couvert, mêmes intervalles en instantané et en annuel', () => {
  const p = example();
  p.fields = p.fields.slice(0, 1);
  const field = p.fields[0];
  const origin = require('../js/terrain').lv95(field.center);
  const near = {}, far = {};
  const nearTile = {step:2, size:500, values:new Int16Array(500**2).fill(500*4)};
  const farTile = {step:100, size:200, paired:true, values:new Int16Array(200**2*2).fill(500)};
  const nearSpan = Math.ceil(require('../js/solar/relief').NEAR / 1000) + 2;
  for (const [tiles, size, span, tile] of [[near, 1000, nearSpan, nearTile], [far, 20000, 6, farTile]]) {
    const e = Math.floor(origin.easting/size), n = Math.floor(origin.northing/size);
    for (let x = e-span; x<=e+span; x++) for (let y = n-span; y<=n+span; y++) tiles[x+'_'+y]=tile;
  }
  const baseline = finish(A.run(p,2026));
  p.simulation.relief = true;
  p.reliefData = {edition:'terrain-plat',fields:{[field.id]:true},near,far};
  assert.equal(R.calculate(p).rows[0].status, 'potential');
  const masked = finish(A.run(p,2026));
  assert.deepEqual(masked.pairs[0].potential,baseline.pairs[0].potential);
  assert.deepEqual(masked.pairs[0].unknown,[]);
});

test('double éblouissement : compté une fois, et seulement hors des reflets simples d’un autre champ', () => {
  const days=A.calendar(2026), m=60000, t=days[10].startMs+12*3600000;
  const o=A.aggregate('o',[
    {potential:[{startMs:t,endMs:t+10*m}],double:[],unknown:[]},
    {potential:[],double:[{startMs:t+5*m,endMs:t+20*m},{startMs:t+15*m,endMs:t+25*m}],unknown:[]}],days);
  near(o.lowerBoundMinutes,10); near(o.doubleMinutes,15); near(o.days[10].doubleMinutes,15);
  assert.equal(o.complete,true);
});
