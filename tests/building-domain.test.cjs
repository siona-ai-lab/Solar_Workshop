const test = require('node:test');
const assert = require('node:assert/strict');
const {forField,select} = require('../js/solar/building-domain.js');
const field = {id:'A',center:{lat:46.2314,lng:7.3414}};
const domain = forField(field);
function building(vertices) {
  const [x,y] = domain.center;
  return {id:'test', origin:[x,y,0],bbox:[x-400,y-400,x+400,y+400],vertices,faces:{roof:[[0,1,2]]}};
}
test('Intersection exacte du disque fermé, même pour une façade ou un toit englobant',()=>{
  assert.ok(domain.intersectsBuilding(building([[300,0,0],[300,0,10],[310,2,0]]),1));
  assert.ok(!domain.intersectsBuilding(building([[300.01,0,0],[300.01,0,10],[310,2,0]]),1));
  assert.ok(domain.intersectsBuilding(building([[-390,-390,0],[390,-390,0],[0,390,0]]),1));
  assert.ok(!domain.intersectsBuilding(building([[299,299,0],[310,299,0],[310,310,0]]),1));
  assert.ok(!domain.contains(domain.center[0]+301,domain.center[1]));
});
test('Un téléchargement par cellule, un résultat par champ et couverture absente distincte du vide',async()=>{
  const seen=new Set();
  const fields=[field,{...field,id:'B'}];
  const results=await select(fields, async key=>{
    assert.ok(!seen.has(key)); seen.add(key);
    if(key===domain.cells[0])return null;
    return [{format:'siona-buildings-3d/1',id:key,sourceItem:'test',unitsPerMeter:1,
      buildings:[building([[0,0,0],[1,0,0],[0,1,0]])]}];
  });
  assert.equal(results.length,2);
  for(const r of results){assert.equal(r.buildings.length,1);assert.equal(r.complete,false);}
  assert.equal((await select([field],async()=>[]))[0].complete,true);
});
test('tampon depuis le bord d’un champ de 200 m et couloir jusqu’à une fenêtre distante',()=>{
  const geo=require('../js/geometry');
  const f={...field,widthM:40,lengthM:200,azimuthDeg:0};
  const d=forField(f,[{center:geo.offset(f.center,800,0)}]);
  assert.ok(d.contains(d.center[0],d.center[1]+390));
  const obstacle=(x,y)=>({origin:[...d.center,0],bbox:[d.center[0]+x,d.center[1]+y,d.center[0]+x+2,d.center[1]+y+2],
    vertices:[[x,y,0],[x+2,y,5],[x,y+2,5]],faces:{wall:[[0,1,2]]}});
  assert.ok(d.intersectsBuilding(obstacle(600,0),1));
  assert.ok(!d.intersectsBuilding(obstacle(400,180),1));
  // Disque de 300 m autour de l'observateur, pour le Soleil vu de ses yeux.
  assert.ok(d.intersectsBuilding(obstacle(600,180),1));
  assert.ok(d.regions.some(r=>r.eye&&r.r===300));
});
test('un obstacle doit couper le trajet en 3D, une occultation partielle conserve un témoin visible',()=>{
  const R=require('../js/solar/reflection');
  const panel={normal:[0,0,1],corners:[[-2,-2,0],[2,-2,0],[2,2,0],[-2,2,0]]};
  const sun={vector:[-Math.SQRT1_2,0,Math.SQRT1_2],elevationDeg:45,radiusDeg:0.26};
  function result(x,z,y){
    const a=[x,-100,z],b=[x,y,z],c=[x,y,z+200],d=[x,-100,z+200];
    const mask={groups:[{low:a,high:c,tris:[[a,b,c],[a,c,d]]}],complete:true,width:4,length:4,az:0};
    return R.evaluatePair({panel,target:[100,0,100],beamSpreadDeg:8,mask},sun).status;
  }
  assert.equal(result(50,-10,100),'clear');
  assert.equal(result(50,80,100),'potential');
  assert.equal(result(50,-10,0),'potential');
  assert.equal(result(150,-10,100),'potential');
  assert.equal(result(-50,80,100),'potential');
});

test('occultation du disque solaire et limite de 300 m sur le trajet incident',()=>{
  const R=require('../js/solar/reflection');
  const panel={normal:[0,0,1],corners:[[-2,-2,0],[2,-2,0],[2,2,0],[-2,2,0]]};
  const sun={vector:[-Math.SQRT1_2,0,Math.SQRT1_2],elevationDeg:45,radiusDeg:0.26};
  function result(x){
    const z=-x,tri=[[x,-30,z-25],[x,30,z-25],[x,0,z+25]];
    const mask={groups:[{low:tri[0],high:[x,30,z+25],tris:[tri]}],complete:true,width:4,length:4,az:0};
    return R.evaluatePair({panel,target:[100,0,100],beamSpreadDeg:8,mask},sun).status;
  }
  assert.equal(result(-50),'clear');
  assert.equal(result(-400),'potential');
});

test('double éblouissement : un bâtiment qui cache le Soleil à l’observateur annule l’exclusion',()=>{
  const R=require('../js/solar/reflection');
  const panel={normal:[0,0,1],corners:[[-2,-2,0],[2,-2,0],[2,2,0],[-2,2,0]]};
  const e=5*Math.PI/180, sun={vector:[-Math.cos(e),0,Math.sin(e)],elevationDeg:5,radiusDeg:0.26};
  const target=[100,0,100*Math.tan(e)];
  // Triangle suspendu à x = -50 : le rayon solaire de l'œil le traverse vers
  // z ≈ 22 m, celui du panneau passe dessous (z ≈ 4,5 m).
  function maskAt(y){
    const tri=[[-50,y-40,10],[-50,y+40,10],[-50,y,60]];
    const low=[0,1,2].map(i=>Math.min(...tri.map(p=>p[i]))),high=[0,1,2].map(i=>Math.max(...tri.map(p=>p[i])));
    return {groups:[{low,high,tris:[tri]}],complete:true,eyeCoverage:{o:true},width:4,length:4,az:0};
  }
  const evaluate=mask=>R.evaluatePair({panel,target,beamSpreadDeg:8,mask,observerId:'o'},sun);
  assert.equal(evaluate(null).status,'double');
  const hidden=evaluate(maskAt(0));
  assert.equal(hidden.status,'potential');
  assert.match(hidden.message,/Soleil direct masqué/);
  // Triangle écarté : le Soleil reste visible, l'exclusion s'applique.
  assert.equal(evaluate(maskAt(200)).status,'double');
  // Le disque déborde du triangle (bord à 0,1 m du rayon central) : pas de preuve.
  const t=(-50-target[0])/sun.vector[0], eye=target.map((v,i)=>v+t*sun.vector[i]);
  const edge=[[-50,-40,eye[2]-0.1],[-50,40,eye[2]-0.1],[-50,0,eye[2]+50]];
  const low=[0,1,2].map(i=>Math.min(...edge.map(p=>p[i]))),high=[0,1,2].map(i=>Math.max(...edge.map(p=>p[i])));
  assert.equal(evaluate({groups:[{low,high,tris:[edge]}],complete:true,eyeCoverage:{o:true},width:4,length:4,az:0}).status,'double');
});

test('double éblouissement : le point brillant est cherché dans la partie du champ encore visible',()=>{
  const R=require('../js/solar/reflection');
  const panel={normal:[0,0,1],corners:[[-30,-2,0],[5,-2,0],[5,2,0],[-30,2,0]]};
  const e=9.5*Math.PI/180, sun={vector:[-Math.cos(e),0,Math.sin(e)],elevationDeg:9.5,radiusDeg:0.26};
  const target=[40,0,65*Math.tan(e)]; // image du Soleil en x = -25, à 19° du Soleil
  // Mur en x = 31 : il cache à l'œil les points x < -5, sans cacher le Soleil.
  function maskAt(y){
    const base=target[2]*36/45,tri=[[31,y-400,base],[31,y+400,base],[31,y,base+3]];
    return {groups:[{low:[31,y-400,base],high:[31,y+400,base+3],tris:[tri]}],complete:true,eyeCoverage:{o:true},width:60,length:4,az:0};
  }
  const evaluate=mask=>R.evaluatePair({panel,target,beamSpreadDeg:17,mask,observerId:'o'},sun).status;
  assert.equal(evaluate(null),'double');
  assert.equal(evaluate(maskAt(1000)),'double');
  assert.equal(evaluate(maskAt(0)),'potential'); // premier point visible à plus de 20°
});

test('double éblouissement : sans données autour de l’œil, le reflet reste indéterminé',()=>{
  const R=require('../js/solar/reflection');
  const panel={normal:[0,0,1],corners:[[-2,-2,0],[2,-2,0],[2,2,0],[-2,2,0]]};
  const e=5*Math.PI/180, sun={vector:[-Math.cos(e),0,Math.sin(e)],elevationDeg:5,radiusDeg:0.26};
  const target=[100,0,100*Math.tan(e)];
  const evaluate=mask=>R.evaluatePair({panel,target,beamSpreadDeg:8,mask,observerId:'o'},sun);
  const empty=extra=>({groups:[],host:[],complete:true,width:4,length:4,az:0,...extra});
  // Cas relevé par Astra : bâtiments indisponibles autour de l'observateur.
  const unknown=evaluate(empty({}));
  assert.equal(unknown.status,'indeterminate');
  assert.match(unknown.message,/non établie/);
  assert.equal(evaluate(empty({eyeCoverage:{o:false}})).status,'indeterminate');
  assert.equal(evaluate(empty({eyeCoverage:{o:true}})).status,'double');
  // Un reflet laissé ouvert par le masque n'est exclu que si le Soleil est
  // prouvé visible depuis l'œil : il est alors double ou inexistant.
  const open=evaluate(empty({complete:false,eyeCoverage:{o:true}}));
  assert.equal(open.status,'double');
  assert.match(open.message,/reflet incertain/);
  assert.equal(evaluate(empty({complete:false,eyeCoverage:{o:false}})).status,'indeterminate');
  // Le bâtiment porteur, exclu pour le champ, peut cacher le Soleil à l'œil.
  const tri=[[-50,-40,10],[-50,40,10],[-50,0,60]];
  const host={low:[-50,-40,10],high:[-50,40,60],tris:[tri]};
  // Soleil caché à l'œil : un reflet ouvert reste indéterminé, jamais compté d'office.
  const openHidden=evaluate(empty({complete:false,eyeCoverage:{o:true},host:[host]}));
  assert.equal(openHidden.status,'indeterminate');
  assert.match(openHidden.message,/Couverture des bâtiments/);
  const hidden=evaluate(empty({host:[host]}));
  assert.equal(hidden.status,'potential');
  assert.match(hidden.message,/Soleil direct masqué/);
  // Sans masque, la règle de Blendtool reste inchangée.
  assert.equal(evaluate(null).status,'double');
});
