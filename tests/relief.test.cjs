const test = require('node:test');
const assert = require('node:assert/strict');
const Relief = require('../js/solar/relief');
const Reflection = require('../js/solar/reflection');
const Project = require('../js/project');
const panel = { normal:[0,0,1], corners:[[-2,-2,0],[2,-2,0],[2,2,0],[-2,2,0]] };
const sun = { vector:[-Math.SQRT1_2,0,Math.SQRT1_2], elevationDeg:45, radiusDeg:0.26 };
function model(nearHeight = () => 0, farHeight = () => 0) {
  const near = {}, far = {};
  // 2 m tiles over the whole near range along the x axis.
  const reach = Math.ceil(Relief.NEAR / 1000) + 1;
  for (let x = -reach; x < reach; x++) for (let y = -1; y <= 0; y++) {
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
  // Beyond the 2 m range, in the regional cells.
  const start = Relief.NEAR + 1900;
  const relief = model(() => 0, x => x>=start&&x<=start+300 ? 1500 : 0);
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
  // One regional cell beyond the 2 m range, between the two rays.
  const d = Relief.NEAR + 3000, z = (a, t) => 20 + t * Math.tan(a) + t * t / (2 * 6371000);
  const top = Math.round((z(center, d) + z(angle, d - 100)) / 2);
  const far = model(() => 0, x => x===-d ? top : 0);
  assert.notEqual(Relief.sight(far,[0,0,0],direction(center),Infinity),'free');
  assert.equal(Relief.sight(far,[0,0,0],direction(angle),Infinity),'free');
  const run = relief => Reflection.evaluatePair({panel:tiny,target:aims,beamSpreadDeg:1,relief},distantSun);
  assert.equal(run(flat).status,'potential');
  assert.equal(run(far).status,'potential');
});

// In model(), the panel reference is 20 m above flat ground at altitude 0.
const ray = (from, to) => {
  const d = to.map((v, i) => v - from[i]), length = Math.hypot(...d);
  return [from, d.map(v => v / length), length];
};
test('le sol sous l’observateur et sous le départ du panneau n’est pas testé', () => {
  const flat = model();
  // Car drivers: 1.1 and 1.2 m used to stay inside the ±1.25 m cell margin.
  for (const eye of [1.1, 1.2]) {
    assert.equal(Relief.sight(flat, ...ray([0,0,0], [150,0,eye - 20])), 'free');
  }
  // A panel point 0.5 m above the ground, with the Sun 20° high.
  const low = [0,0,-19.5], angle = 20 * Math.PI / 180;
  assert.equal(Relief.sight(flat, low, [-Math.cos(angle),0,Math.sin(angle)], Infinity), 'free');
  // A ray that stays within the margin beyond 3 m remains open.
  assert.equal(Relief.sight(flat, ...ray([0,0,0], [150,0,0.3 - 20])), 'unknown');
});
test('un obstacle au-delà de 3 m masque encore, un écart sous l’observateur est ignoré', () => {
  const observer = [150,0,1.1 - 20];
  const wall = model(x => x >= 140 && x < 146 ? 5 : 0);
  assert.equal(Relief.sight(wall, ...ray([0,0,0], observer)), 'blocked');
  assert.equal(Relief.blocksObserver(wall, panel, observer), true);
  // Ground 3 m higher right under the observer, e.g. an altitude entered by hand.
  const step = model(x => x >= 148 && x < 152 ? 3 : 0);
  assert.equal(Relief.sight(step, ...ray([0,0,0], observer)), 'free');
  assert.equal(Relief.blocksObserver(step, panel, observer), false);
});

test('double éblouissement : une crête qui cache le Soleil à l’observateur annule l’exclusion', () => {
  const e = 2 * Math.PI / 180, low = { vector:[-Math.cos(e),0,Math.sin(e)], elevationDeg:2, radiusDeg:0.26 };
  const eye = [100, 30, Math.hypot(100, 30) * Math.tan(e)];
  const run = relief => Reflection.evaluatePair({panel,target:eye,beamSpreadDeg:40,relief}, low);
  assert.equal(run(null).status, 'double');
  assert.equal(run(model()).status, 'double');
  // Crête limitée à 10 < y < 60 : elle coupe le Soleil vu par l'œil (y = 30),
  // pas le rayon incident sur le panneau (|y| ≤ 2).
  const ridge = model((x, y) => x >= -500 && x < -300 && y >= 10 && y < 60 ? 300 : 0);
  const result = run(ridge);
  assert.equal(result.status, 'potential');
  assert.match(result.message, /Soleil direct masqué/);
});

test('une section large à 2 m prouve encore le Soleil masqué, sauf brèche', () => {
  // A 600 m wide patch, a wall 3 km away: more than 4096 cells per section.
  const e = 10 * Math.PI / 180, s = [-Math.cos(e), 0, Math.sin(e)];
  const k = Math.tan(0.26 * Math.PI / 180), u = [0, 1, 0], v = [Math.sin(e), 0, Math.cos(e)];
  const dirs = [[-1,-1],[-1,1],[1,-1],[1,1]].map(([i, j]) => s.map((x, n) => x + k * i * u[n] + k * j * v[n]));
  const patch = [[-2,-300,0],[2,-300,0],[2,300,0],[-2,300,0]];
  const wall = model(x => x >= -3300 && x < -3000 ? 1500 : 0);
  assert.equal(Relief.blocksSun(wall, [patch], dirs), true);
  // One 2 m notch through the whole wall: the proof must fail.
  const notch = model((x, y) => x >= -3300 && x < -3000 && !(y >= 0 && y < 2) ? 1500 : 0);
  assert.equal(Relief.blocksSun(notch, [patch], dirs), false);
});

test('le Soleil masqué sur la seule partie utile du panneau suffit à exclure le reflet', () => {
  // 120 m square panel; only a strip near y = 40 can reflect toward the eye.
  const big = {normal:[0,0,1],corners:[[-60,-60,0],[60,-60,0],[60,60,0],[-60,60,0]]};
  const e = 10 * Math.PI / 180, low = {vector:[-Math.cos(e),0,Math.sin(e)],elevationDeg:10,radiusDeg:0.26};
  const eye = [200 * Math.cos(e), 40, 200 * Math.sin(e)];
  const run = relief => Reflection.evaluatePair({panel:big,target:eye,beamSpreadDeg:2,relief,doubleGlareDeg:0},low);
  assert.equal(run(model()).status,'potential');
  // A ridge 1.4 km away hides the Sun from y >= 25 only: the useful strip.
  const hidesStrip = run(model((x, y) => x >= -1500 && x < -1400 && y >= 25 ? 1000 : 0));
  assert.equal(hidesStrip.status,'clear');
  assert.match(hidesStrip.message,/Soleil masqué/);
  // The same ridge on the other part of the panel leaves the reflection.
  assert.equal(run(model((x, y) => x >= -1500 && x < -1400 && y < 25 ? 1000 : 0)).status,'potential');
});
