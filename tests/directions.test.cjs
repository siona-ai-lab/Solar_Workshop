const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/project');
const G = require('../js/geometry');
const R = require('../js/solar/reflection');
const S = require('../js/solar/sun');
const Dir = require('../js/solar/directions');

function project() {
  const p = P.createProject(); p.simulation.annualYear = 2026;
  p.fields.push({ ...P.createField({ lat:46.5, lng:7.4 }, 0), heightM:6, terrainAltitudeM:500, inclinationDeg:30, azimuthDeg:180 });
  return p;
}
const D = Math.PI / 180;
// Observer seen from the field centre in a given direction, at a given distance.
function along(field, id, azDeg, elDeg, distance) {
  const h = distance * Math.cos(elDeg * D);
  return { id, name:id, center:G.offset(field.center, h * Math.sin(azDeg * D), h * Math.cos(azDeg * D)),
    terrainAltitudeM:field.terrainAltitudeM + field.heightM + distance * Math.sin(elDeg * D), heightM:0 };
}
function reflects(field, observer) {
  const pair = R.preparePair(field, observer, R.surface(field));
  for (let t = Date.UTC(2026, 0, 1) + 30000; t < Date.UTC(2027, 0, 1); t += 120000) {
    if (['potential', 'double'].includes(R.evaluatePair(pair, S.position(t, field.center), true).status)) return true;
  }
  return false;
}

test('directions : la trajectoire du 21 juin suit le reflet du Soleil et un observateur posé dessus le reçoit', () => {
  const p = project(), field = p.fields[0];
  const first = Dir.compute(p, field.id);
  assert.ok(first.band.length > 100 && first.minElevationDeg <= -15);
  assert.ok(Math.abs(first.halfAngleDeg - (2.5 + 0.27)) < 0.02);
  const summer = first.keys.find(k => k.kind === 'summer').segments.flat();
  const [az, el] = summer[Math.floor(summer.length / 2)];
  p.observers.push(along(field, 'sur', az, el, 300), along(field, 'loin', 0, 70, 300),
    { id:'nord', name:'nord', center:G.offset(field.center, 0, 200), terrainAltitudeM:500, heightM:1.5 },
    { id:'vide', name:'vide', center:G.offset(field.center, 0, -100), terrainAltitudeM:null, heightM:1.5 });
  const states = Object.fromEntries(Dir.compute(p, field.id).observers.map(o => [o.id, o]));
  assert.equal(states.sur.state, 'possible');
  assert.ok(Math.abs(states.sur.elevationDeg - el) < 0.2 && Math.abs(states.sur.distanceM - 300) < 1);
  assert.ok(reflects(field, p.observers[0]));
  assert.equal(states.nord.state, 'behind');
  assert.equal(states.vide.state, 'incomplete');
  // Steep north: the reflecting Sun would sit 10° high due south, never seen at 46.5° N.
  // Classed with the zone-map test, "clear" must hold in the exact engine.
  assert.equal(states.loin.state, 'clear');
  assert.ok(!reflects(field, p.observers[1]));
});

test('directions : champ incomplet ou absent', () => {
  const p = project();
  p.fields[0].inclinationDeg = null;
  assert.equal(Dir.compute(p, p.fields[0].id).error, 'incomplete');
  assert.equal(Dir.compute(p, 'absent').error, 'missing');
});
