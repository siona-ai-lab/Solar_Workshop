const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/project');
const G = require('../js/geometry');
const S = require('../js/solar/sun');
const R = require('../js/solar/reflection');
const D = Math.PI / 180;
const near = (x, y, t = 1e-8) => assert.ok(Math.abs(x - y) <= t, `${x} != ${y} ± ${t}`);
const norm = (v) => Math.hypot(...v);
const unit = (v) => v.map((x) => x / norm(v));
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b)))));
// Grazing tests check the optics: a double glare is still a reflection that reaches the observer.
const optics = (result) => result.status === 'double' ? 'potential' : result.status;
function field() { return { ...P.createField({ lat: 46.5, lng: 6.6 }), inclinationDeg: 0, heightM: 10, terrainAltitudeM: 500 }; }
function observer() { return { ...P.createObserver(G.offset(field().center, 0, 100)), heightM: 110, terrainAltitudeM: 500 }; }
const sun = { vector: unit([0, -1, 1]), elevationDeg: 45, radiusDeg: 0.2666 };

test('migration v1 non destructive : valeurs conservées, géométrie à confirmer, ouverture 5°', () => {
  const old = P.createProject(); old.version = 1; old.fields = [field()];
  delete old.observers; delete old.simulation;
  delete old.fields[0].beamSpreadDeg; delete old.fields[0].geometryConfirmed;
  old.fields[0].heightM = 0; old.fields[0].inclinationDeg = null;
  const original = JSON.stringify(old), next = P.parse(original);
  assert.equal(JSON.stringify(old), original);
  assert.equal(next.version, 2); assert.equal(next.fields[0].heightM, 0);
  assert.equal(next.fields[0].inclinationDeg, null);
  assert.equal(next.fields[0].geometryConfirmed, false);
  assert.equal(next.fields[0].beamSpreadDeg, 5);
  assert.deepEqual(next.observers, []);
  assert.deepEqual(P.parse(P.serialize(next)), next);
});

test('projet v2 conserve observateurs et conventions, rejette données invalides et identités partagées', () => {
  const project = P.createProject(); project.fields = [field()]; project.observers = [observer()];
  project.observers[0].heightM = 0;
  assert.deepEqual(P.parse(P.serialize(project)), project);
  for (const value of [-1, 91, null, '5', NaN]) {
    const bad = structuredClone(project); bad.fields[0].beamSpreadDeg = value;
    assert.throws(() => P.validateProject(bad));
  }
  const bad = structuredClone(project); bad.observers[0].id = bad.fields[0].id;
  assert.throws(() => P.validateProject(bad), /identifiant/);
  project.fields[0].geometryConfirmed = 'true'; assert.throws(() => P.validateProject(project), /booléen/);
});

test('position solaire confrontée à la table SPA A5.1 (17 octobre 2003, Colorado)', () => {
  // Independent reference data: https://www.nlr.gov/docs/fy08osti/34302.pdf pp. A15–A16.
  // Compare geometric geocentric elevation using the published declination and hour angle,
  // not the refracted zenith. No SPA source code is included or executed.
  const actual = S.position('2003-10-17T19:30:30Z', { lat: 39.742476, lng: -105.1786 });
  const phi = 39.742476 * D, decl = -9.31434 * D, h = 11.105900 * D;
  const expected = Math.asin(Math.sin(phi)*Math.sin(decl) + Math.cos(phi)*Math.cos(decl)*Math.cos(h)) / D;
  near(actual.elevationDeg, expected, 0.01);
  near(actual.azimuthDeg, 194.34024, 0.01);
  near(actual.radiusDeg, 0.266563 / 0.9965422974, 0.00001);
  near(norm(actual.vector), 1);
});

test('Soleil : jour/nuit, saisons, hémisphères, année bissextile et limites', () => {
  assert.ok(S.position('2026-06-21T12:00:00Z', {lat: 46.5, lng: 0}).elevationDeg > 66);
  assert.ok(S.position('2026-12-21T12:00:00Z', {lat: 46.5, lng: 0}).elevationDeg < 21);
  assert.ok(S.position('2026-06-21T00:00:00Z', {lat: 46.5, lng: 0}).elevationDeg < 0);
  assert.ok(S.position('2026-12-21T12:00:00Z', {lat: -46.5, lng: 0}).elevationDeg > 66);
  const before = S.position('2024-02-29T23:59:59Z', field().center).vector;
  const after = S.position('2024-03-01T00:00:01Z', field().center).vector;
  assert.ok(angle(before, after) / D < 0.01);
  for (const date of ['bad', '2100-01-01T00:00:00Z', '1900-01-01T00:00:00Z']) assert.throws(() => S.position(date, field().center));
});

test('heure suisse : printemps inexistant, automne ambigu, dates impossibles et indépendance du fuseau système', () => {
  assert.deepEqual(S.resolveZurich('2026-03-29T02:30'), []);
  assert.deepEqual(S.resolveZurich('2026-10-25T02:30'), ['2026-10-25T00:30:00.000Z','2026-10-25T01:30:00.000Z']);
  assert.deepEqual(S.resolveZurich('2026-02-30T12:00'), []);
  assert.deepEqual(S.resolveZurich('2026-06-21T14:00'), ['2026-06-21T12:00:00.000Z']);
  assert.deepEqual(S.resolveZurich('2026-01-21T14:00'), ['2026-01-21T13:00:00.000Z']);
});

test('surface 3D : coplanarité, pente descendante, altitude au centre et confirmation', () => {
  const f = field(); f.inclinationDeg = 30; f.azimuthDeg = 90;
  const p = R.surface(f);
  p.corners.forEach((v) => near(dot(v, p.normal), 0, 1e-10));
  assert.ok(p.corners.filter((v) => v[0] > 0).every((v) => v[2] < 0));
  near(p.areaM2, f.widthM*f.lengthM / Math.cos(30*D));
  assert.ok(p.minHeightM < f.heightM && p.maxHeightM > f.heightM);
  const physical = JSON.stringify(p);
  f.terrainAltitudeM += 100; assert.equal(JSON.stringify(R.surface(f)), physical);
  f.inclinationDeg = 90; assert.throws(() => R.surface(f), /0 à 85/);
  f.inclinationDeg = 20; f.geometryConfirmed = false; assert.throws(() => R.surface(f), /Confirmez/);
});

test('coordonnées ENU WGS84 : axes, différences verticales et antiméridien', () => {
  const origin = { lat: 0, lng: 0 };
  const p = R.local(origin, { lat: 0, lng: 0.001 });
  near(p[0], 111.3194908, 0.0001); near(p[1], 0);
  near(R.local(origin, origin, 12)[2], 12);
  const crossDateLine = R.local({lat: 0, lng: 179.999}, {lat: 0, lng: -179.999});
  near(crossDateLine[0], 222.6389815, 0.001);
});

test('réflexion : conservation de longueur, inversion des composantes tangentielles et réciprocité', () => {
  const n = unit([0.2, 0.3, 1]), s = unit([-0.1, -0.6, 0.8]);
  const r = R.reflect(s, n);
  near(norm(r), 1); near(dot(n, r), dot(n, s));
  R.reflect(r, n).forEach((v, i) => near(v, s[i]));
  assert.deepEqual(R.reflect([0, -0.6, 0.8], [0, 0, 1]), [0, 0.6, 0.8]);
});

test('surface finie : rayon central dans la surface même si tous les coins manquent le faisceau', () => {
  const square = [[-1,-1,0],[1,-1,0],[1,1,0],[-1,1,0]], o = [0,0,10];
  const result = R.closestDirection(square, [0,0,1], o, [0,0,1]);
  near(result.angleRad, 0); result.point.forEach((v) => near(v, 0));
  assert.ok(square.every((p) => angle([0,0,1], o.map((v,i) => v-p[i])) > 0.1));
});

test('minimum sur une arête intérieure, coins et rayon presque parallèle au plan', () => {
  const square = [[-1,-1,0],[1,-1,0],[1,1,0],[-1,1,0]], o = [0,0,10];
  const r = unit([0.2,0,1]);
  const result = R.closestDirection(square, [0,0,1], o, r);
  near(result.point[0], -1); near(result.point[1], 0);
  near(result.angleRad, Math.atan(0.2)-Math.atan(0.1));
  const corner = R.closestDirection(square, [0,0,1], o, unit([1,1,1]));
  assert.deepEqual(corner.point, [-1,-1,0]);
  assert.ok(Number.isFinite(R.closestDirection(square, [0,0,1], o, unit([1,0,1e-14])).angleRad));
});

test('minimum angulaire confronté à un balayage indépendant de la surface et de ses arêtes', () => {
  const square = [[-2,-1,0],[2,-1,0],[2,1,0],[-2,1,0]];
  for (let i = 0; i < 35; i++) {
    const o = [Math.sin(i)*5, Math.cos(i*3)*4, 2+i/4], r = unit([Math.sin(i*0.7), Math.cos(i*1.3), 0.5]);
    const exact = R.closestDirection(square, [0,0,1], o, r).angleRad;
    let brute = Infinity;
    for (let x = -40; x <= 40; x++) for (let y = -20; y <= 20; y++) brute = Math.min(brute, angle(r, [o[0]-x/20, o[1]-y/20, o[2]]));
    assert.ok(exact <= brute + 1e-10);
    assert.ok(brute - exact < 0.025, `${exact} vs ${brute}`);
  }
});

test('couple champ/observateur : reflet, hors faisceau, dos, nuit et données inconnues', () => {
  const f = field(), o = observer(), panel = R.surface(f);
  assert.equal(R.pair(f,o,sun,panel).status, 'potential');
  const hit = R.pair(f,o,sun,panel); near(hit.halfAngleDeg, 2.5 + sun.radiusDeg);
  o.center = G.offset(f.center, 100, 0); assert.equal(R.pair(f,o,sun,panel).status, 'clear');
  o.center = f.center; o.heightM = 1; assert.match(R.pair(f,o,sun,panel).message, /derrière/);
  o.heightM = 110; assert.match(R.pair(f,o,{...sun,elevationDeg:-10},panel).message, /horizon/);
  o.heightM = null; assert.equal(R.pair(f,o,sun,panel).status, 'incomplete');
});

test('disque sur l’horizon : un reflet accessible depuis le bord du panneau est détecté', () => {
  const f = { ...field(), inclinationDeg: 45, beamSpreadDeg: 0 };
  const panel = R.surface(f);
  // South-facing panel reflects the horizontal southern ray vertically.
  const horizon = { vector: [0, -1, 0], elevationDeg: 0, radiusDeg: 0.27 };
  for (const [east, expected] of [[10, 'potential'], [12, 'clear']]) {
    const o = { ...observer(), center: G.offset(f.center, east, 0) };
    const pair = R.preparePair(f, o, panel);
    for (const fast of [false, true]) {
      assert.equal(optics(R.evaluatePair(pair, horizon, fast)), expected);
    }
  }
});

test('incidence rasante sur la face : conserver le contact avec le cône du disque entier', () => {
  const f = { ...field(), inclinationDeg: 45, azimuthDeg: 0, beamSpreadDeg: 4 };
  const panel = R.surface(f);
  const tangent = { vector: unit([0, -1, 1]), elevationDeg: 45, radiusDeg: 0.27 };
  // Place the observer relative to the uphill edge, where the angle is minimal.
  const edge = panel.corners.reduce((a, b) => a[1] < b[1] ? a : b);
  for (const [separation, expected] of [[2.1, 'potential'], [2.27, 'potential'], [2.28, 'clear']]) {
    const slope = (-45 + separation) * D;
    const target = [0, edge[1] + 100 * Math.cos(slope), edge[2] + 100 * Math.sin(slope)];
    const angularRadius = Math.asin(Math.max(...panel.corners.map(norm)) / norm(target));
    const prepared = { panel, target, beamSpreadDeg: f.beamSpreadDeg, angularRadius };
    for (const fast of [false, true]) {
      assert.equal(optics(R.evaluatePair(prepared, tangent, fast)), expected);
    }
  }
});

test('distances hors domaine et observateurs coplanaires restent indéterminés', () => {
  const f = field(), o = observer(), panel = R.surface(f);
  o.center = G.offset(f.center, 3000, 0); assert.equal(R.pair(f,o,sun,panel).status, 'unsupported');
  o.center = f.center; o.heightM = f.heightM; assert.equal(R.pair(f,o,sun,panel).status, 'indeterminate');
});

test('plusieurs champs/observateurs : résultats complets par couple, aucune absence inventée', () => {
  const p = P.createProject(); p.fields = [field()]; p.fields.push(P.duplicateField(p.fields[0], 1));
  p.fields[1].terrainAltitudeM = 500; // Fixture: the new location has independently known terrain.
  p.observers = [observer(), P.createObserver(G.offset(field().center, 100, 200), 1)];
  p.simulation.instantUTC = '2026-06-21T12:00:00.000Z';
  const r = R.calculate(p); assert.equal(r.rows.length, 4); assert.equal(r.complete, false);
  assert.equal(r.rows.filter((row) => row.status === 'incomplete').length, 2);
  const signature = R.signature(p);
  p.map.zoom--; assert.equal(R.signature(p), signature);
  p.fields[0].beamSpreadDeg++; assert.notEqual(R.signature(p), signature);
  p.fields[0].beamSpreadDeg--; p.observers[0].heightM++; assert.notEqual(R.signature(p), signature);
  p.observers[0].heightM--; p.fields[0].azimuthDeg += 180; assert.notEqual(R.signature(p), signature);
});

test('même faisceau total : refléter seulement le croissant au-dessus de l’horizon', () => {
  const f = { ...field(), inclinationDeg: 45, lengthM: 0.5, widthM: 0.5, beamSpreadDeg: 0 };
  const panel = R.surface(f);
  const ray = elevation => [0, -Math.cos(elevation*D), Math.sin(elevation*D)];
  // Centre below the horizon, with only the uppermost 0.02° visible.
  const grazingSun = { vector: ray(-0.25), elevationDeg: -0.25, radiusDeg: 0.27 };
  for (const [elevation, expected] of [[-0.12, 'clear'], [0.01, 'potential']]) {
    const target = R.reflect(ray(elevation), panel.normal).map(v => v * 1500);
    const prepared = { panel, target, beamSpreadDeg: 0, angularRadius: Math.asin(Math.max(...panel.corners.map(norm)) / norm(target)) };
    assert.ok(R.closestDirection(panel.corners, panel.normal, target, R.reflect(grazingSun.vector, panel.normal)).angleRad < grazingSun.radiusDeg * D);
    for (const fast of [false, true]) assert.equal(optics(R.evaluatePair(prepared, grazingSun, fast)), expected);
  }
});

test('double découpe horizon/face : comparaison avec un balayage indépendant du disque', () => {
  const f = { ...field(), azimuthDeg: 0, inclinationDeg: 80, widthM: 0.8, lengthM: 1 };
  const panel = R.surface(f);
  // Near east, parameterize incident directions by east/north/up = (1,y,z).
  // On this tangent plane, distances in radians are bounded by planar distances.
  const centre = unit([1, -0.14*D, -0.14*D]);
  const sun = { vector: centre, elevationDeg: Math.asin(centre[2])/D, radiusDeg: 0.27 };
  const height = v => Math.asin(v);
  const halfMaterial = 0.06*D;
  const counts = { clear: 0, potential: 0 };
  for (const y of [0.015, 0.06, 0.11, 0.25]) for (const z of [-0.12, -0.03, 0.015, 0.07, 0.13]) {
    const target = R.reflect(unit([1,y*D,z*D]), panel.normal).map(v => v * 900);
    if (dot(target,panel.normal) <= 0.001) continue;
    const prepared = { target, panel, beamSpreadDeg: 2*halfMaterial/D, angularRadius: Math.asin(Math.max(...panel.corners.map(norm))/norm(target)) };
    // A cell-centre ray proves a hit. A whole cell can be excluded using its
    // angular radius and the triangle inequality, independently of the solver.
    let witness = false, possible = false;
    const step = 0.01*D, margin = step/Math.sqrt(2);
    for (let i = -45; i <= 20 && !witness; i++) for (let j = -45; j <= 20 && !witness; j++) {
      const ray = unit([1,i*step,j*step]);
      const clearance = Math.min(sun.radiusDeg*D-angle(ray,centre), height(ray[2]), height(dot(ray,panel.normal)));
      if (clearance < -margin) continue;
      const separation = R.closestDirection(panel.corners,panel.normal,target,R.reflect(ray,panel.normal)).angleRad;
      possible ||= separation <= halfMaterial+margin;
      witness = clearance >= 0 && separation <= halfMaterial;
    }
    if (possible && !witness) continue; // Only assert cases certified by the grid.
    const expected = witness ? 'potential' : 'clear';
    counts[expected]++;
    for (const fast of [false,true]) assert.equal(optics(R.evaluatePair(prepared,sun,fast)),expected);
  }
  assert.ok(counts.potential >= 3 && counts.clear >= 3, JSON.stringify(counts));
});

test('aucun reflet si les portions au-dessus de l’horizon et devant la face sont disjointes', () => {
  const panel = R.surface({ ...field(), azimuthDeg: 0, inclinationDeg: 80 });
  const target = R.reflect(unit([1,0.001,0.001]), panel.normal).map(x => 900*x);
  const pair = { target, panel, beamSpreadDeg: 4, angularRadius: Math.asin(Math.max(...panel.corners.map(norm))/norm(target)) };
  for (const [north, up, expected] of [[-0.185,-0.22,'clear'], [-0.16,-0.20,'potential']]) {
    const vector = unit([1,north*D,up*D]);
    const sun = { vector, radiusDeg: 0.27, elevationDeg: Math.asin(vector[2])/D };
    assert.ok(Math.abs(sun.elevationDeg) < sun.radiusDeg);
    assert.ok(Math.abs(Math.asin(dot(vector, panel.normal))/D) < sun.radiusDeg);
    for (const fast of [false,true]) assert.equal(optics(R.evaluatePair(pair,sun,fast)),expected);
  }
});

test('double éblouissement : reflet à moins de 20° du Soleil direct, vu depuis l’observateur', () => {
  // Horizontal mirror: the observer sees the field at the Sun's depression, i.e. 2 × elevation from the Sun.
  const panel = { normal:[0,0,1], corners:[[-2,-2,0],[2,-2,0],[2,2,0],[-2,2,0]] };
  const at = (elevationDeg) => {
    const e = elevationDeg * D, sun = { vector:[-Math.cos(e),0,Math.sin(e)], elevationDeg, radiusDeg:0.26 };
    return R.evaluatePair({ panel, target:[100,0,100*Math.tan(e)], beamSpreadDeg:5 }, sun);
  };
  assert.equal(at(5).status, 'double');      // 10° from the Sun
  assert.match(at(5).message, /Double éblouissement/);
  assert.equal(at(9.9).status, 'double');    // 19.8°
  assert.equal(at(10.1).status, 'potential'); // 20.2°
  assert.equal(at(30).status, 'potential');
  assert.equal(R.DOUBLE_GLARE_DEG, 20);
});

test('double éblouissement : mesuré au point le plus brillant, pas au centre d’un grand champ proche', () => {
  const panel = { normal:[0,0,1], corners:[[-30,-2,0],[30,-2,0],[30,2,0],[-30,2,0]] };
  // The mirror image of the Sun sits at x = glint: seen from the eye, it is 2 × elevation from the Sun.
  const at = (elevationDeg, glint) => {
    const e = elevationDeg * D, sun = { vector:[-Math.cos(e),0,Math.sin(e)], elevationDeg, radiusDeg:0.26 };
    const target = [40,0,(40-glint)*Math.tan(e)];
    const centreDeg = angle(target.map(x=>-x), sun.vector) / D;
    return { status: R.evaluatePair({ panel, target, beamSpreadDeg:5 }, sun).status, centreDeg };
  };
  const far = at(9.5, -25); // 19° at the glint
  assert.ok(far.centreDeg > 24); assert.equal(far.status, 'double');
  const close = at(10.5, 25); // 21° at the glint
  assert.ok(close.centreDeg < 15); assert.equal(close.status, 'potential');
});

test('double éblouissement : comparaison annuelle avec une recherche indépendante du point brillant', () => {
  // Dense grid on the panel, no use of closestDirection.
  const f = { ...field(), azimuthDeg:17.5, inclinationDeg:15, widthM:27, lengthM:9.2, heightM:9 };
  const o = { ...P.createObserver(G.offset(f.center, -31, 78)), heightM:4.5, terrainAltitudeM:503 };
  const panel = R.surface(f), prepared = R.preparePair(f, o, panel), [a,b,,d] = panel.corners, grid = [];
  for (let i = 0; i <= 80; i++) for (let j = 0; j <= 40; j++) grid.push(a.map((x,k) => x + (b[k]-x)*i/80 + (d[k]-x)*j/40));
  const seen = { double:0, potential:0 };
  for (let t = Date.parse('2026-01-01T00:00Z'); t < Date.parse('2027-01-01T00:00Z'); t += 11 * 60000) {
    const sun = S.position(t, f.center), status = R.evaluatePair(prepared, sun).status;
    if (!(status in seen)) continue;
    const reflected = R.reflect(sun.vector, panel.normal);
    let best = Infinity, point;
    for (const p of grid) {
      const off = angle(prepared.target.map((x,k) => x-p[k]), reflected);
      if (off < best) { best = off; point = p; }
    }
    const separation = angle(point.map((x,k) => x-prepared.target[k]), sun.vector) / D;
    if (Math.abs(separation - 20) < 0.5) continue; // grid resolution
    assert.equal(status, separation < 20 ? 'double' : 'potential', new Date(t).toISOString());
    seen[status]++;
  }
  assert.ok(seen.double > 50 && seen.potential > 20, JSON.stringify(seen));
});

test('angle de double éblouissement réglable : 0 à 20°, absent = 20°, inclus dans la signature', () => {
  const panel = { normal:[0,0,1], corners:[[-2,-2,0],[2,-2,0],[2,2,0],[-2,2,0]] };
  const at = (elevationDeg, doubleGlareDeg) => {
    const e = elevationDeg * D, sun = { vector:[-Math.cos(e),0,Math.sin(e)], elevationDeg, radiusDeg:0.26 };
    return R.evaluatePair({ panel, target:[100,0,100*Math.tan(e)], beamSpreadDeg:5, doubleGlareDeg }, sun).status;
  };
  assert.equal(at(9, undefined), 'double'); // 18° from the Sun, 20° by default
  assert.equal(at(9, 17), 'potential');
  assert.equal(at(8, 17), 'double');        // 16°
  assert.equal(at(1, 0), 'potential');      // 0° excludes nothing
  const p = P.createProject();
  assert.equal(p.simulation.doubleGlareDeg, undefined);
  assert.equal(R.doubleGlareDeg(p), 20);
  const base = R.signature(p);
  p.simulation.doubleGlareDeg = 17;
  assert.equal(P.validateProject(p).simulation.doubleGlareDeg, 17);
  assert.notEqual(R.signature(p), base);
  p.simulation.doubleGlareDeg = 20;
  assert.equal(P.validateProject(p).simulation.doubleGlareDeg, undefined); // normalised to the default
  for (const bad of [-1, 20.5, 25, NaN, '17']) {
    p.simulation.doubleGlareDeg = bad;
    assert.throws(() => P.validateProject(p));
  }
});
