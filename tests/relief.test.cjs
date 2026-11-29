const test = require('node:test');
const assert = require('node:assert/strict');
const Relief = require('../js/solar/relief');
const Reflection = require('../js/solar/reflection');
const Project = require('../js/project');
const panel = { normal:[0,0,1], corners:[[-2,-2,0],[2,-2,0],[2,2,0],[-2,2,0]] };
const sun = { vector:[-Math.SQRT1_2,0,Math.SQRT1_2], elevationDeg:45, radiusDeg:0.26 };
function model(nearHeight = () => 0, farHeight = () => 0) {
  const near = {}, far = {};
  for (let x = -3; x <= 2; x++) for (let y = -1; y <= 0; y++) {
    const values = new Int16Array(500 ** 2);
    for (let i = 0; i < values.length; i++) {
      values[i] = nearHeight(1000*x + 2*(i%500), 1000*y + 2*Math.floor(i/500))*4;
    }
    near[x+'_'+y] = {step:2, size:500, values};
  }
  for (let x = -5; x <= 4; x++) for (let y = -1; y <= 0; y++) {
    const values = new Int16Array(200 ** 2 * 2);
    for (let i = 0; i < values.length; i += 2) {
      values[i] = values[i+1] = farHeight(20000*x + 100*((i/2)%200));
    }
    far[x+'_'+y] = {step:100, size:200, values, paired:true};
  }
  return {origin:[0,0], base:20, extent:3, toGrid:(x,y)=>[x,y], data:{near,far}, bounds:new Map()};
}
const target = [100,0,100];
const evaluate = (relief, mask) => Reflection.evaluatePair({panel,target,beamSpreadDeg:8,relief,mask},sun);
test('le relief garde un trajet dégagé et masque les deux trajets séparément', () => {
  assert.equal(evaluate(model()).status,'potential');
  assert.match(evaluate(model(x=> x>=30&&x<65 ? 300 : 0)).message,/observateur/);
  assert.match(evaluate(model(x=> x<=-25&&x>-75 ? 300 : 0)).message,/Soleil/);
  assert.equal(evaluate(model(x=> x>150&&x<220 ? 300 : 0)).status,'potential');
});
test('une crête éloignée ou une lacune coupe la vue dans son seul secteur', () => {
  const relief = model(() => 0, x => x>=3900&&x<=4200 ? 1500 : 0);
  const slope = [0.995,0,0.1];
  assert.equal(Relief.sight(relief,[0,0,0],slope,Infinity),'blocked');
  assert.equal(Relief.sight(relief,[0,0,0],[-0.995,0,0.1],Infinity),'free');
  delete relief.data.far['0_0'];
  relief.bounds.clear();
  assert.equal(Relief.sight(relief,[0,0,0],slope,Infinity),'missing');
});
test('le même point doit passer à la fois le terrain et les bâtiments', () => {
  const top = 300;
  const a=[50,-90,-10], b=[50,0.1,-10], c=[50,0.1,top], d=[50,-90,top];
  const mask={groups:[{low:a,high:c,tris:[[a,b,c],[a,c,d]]}],complete:true,width:4,length:4,az:0};
  const relief=model((x,y)=> x>=-60&&x<-30&&y>=0 ? 300 : 0);
  assert.equal(evaluate(null,mask).status,'potential');
  assert.equal(evaluate(relief).status,'potential');
  assert.notEqual(evaluate(relief,mask).status,'potential');
});
test('l’option du relief est persistée et son absence laisse les anciens projets lisibles', () => {
  const project=Project.createProject();
  assert.equal(Project.parse(Project.serialize(project)).simulation.relief,undefined);
  project.simulation.relief=true;
  assert.equal(Project.parse(Project.serialize(project)).simulation.relief,true);
  assert.equal(evaluate({unavailable:true}).status,'indeterminate');
});

test('un morceau du disque visible au-dessus d’une crête peut encore atteindre l’observateur', () => {
  const tiny = {normal:[0,0,1],corners:[[-0.05,-0.05,0],[0.05,-0.05,0],[0.05,0.05,0],[-0.05,0.05,0]]};
  const flat = model();
  const center = Math.PI / 180 * 10;
  const direction = a => [-Math.cos(a),0,Math.sin(a)];
  const distantSun = {vector:direction(center),elevationDeg:10,radiusDeg:0.26};
  const angle = center + 0.24 * Math.PI / 180;
  const aims = [100,0,100*Math.tan(angle)];
  // Leave only the small top strip available; the center is clipped by
  // the terrain uncertainty and a higher ray remains a valid witness.
  const far = model(() => 0, x => x===-5000 ? 905 : 0);
  assert.notEqual(Relief.sight(far,[0,0,0],direction(center),Infinity),'free');
  assert.equal(Relief.sight(far,[0,0,0],direction(angle),Infinity),'free');
  const run = relief => Reflection.evaluatePair({panel:tiny,target:aims,beamSpreadDeg:1,relief},distantSun);
  assert.equal(run(flat).status,'potential');
  assert.equal(run(far).status,'potential');
});
