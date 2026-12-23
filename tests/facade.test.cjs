const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Facade = require('../js/solar/facade');
const R = require('../js/solar/reflection');
const P = require('../js/project');
const A = require('../js/solar/annual');
const S = require('../js/solar/assessment');
const Directions = require('../js/solar/directions');
const Terrain = require('../js/terrain');
const D = Math.PI / 180;
// Site fictif : le 20 mars 2026 à 13:00, la toiture renvoie un reflet vers la fenêtre.
function load() {
  const project = P.createProject();
  project.simulation = { instantUTC: '2026-03-20T12:00:00.000Z', annualYear: 2026 };
  project.fields = [Object.assign(P.createField(project.map.center, 0), {"center": {"lat": 46.5197, "lng": 6.6323}, "widthM": 20, "lengthM": 30, "azimuthDeg": 0, "inclinationDeg": 25, "heightM": 10, "terrainAltitudeM": 500, "beamSpreadDeg": 5})];
  project.observers = [Object.assign(P.createObserver(project.map.center, 0), {"center": {"lat": 46.520145163511394, "lng": 6.632354386982115}, "terrainAltitudeM": 500, "heightM": 4.304916404104228})];
  return project;
}
const panel = { normal: [0, 0, 1], corners: [[-2, -2, 0], [2, -2, 0], [2, 2, 0], [-2, 2, 0]] };
function box(west, south, east, north, bottom, top) {
  const v = [[west, south], [east, south], [east, north], [west, north]];
  const at = (i, z) => [...v[i % 4], z], tris = [];
  for (let i = 0; i < 4; i++) tris.push([at(i, bottom), at(i + 1, bottom), at(i + 1, top)], [at(i, bottom), at(i + 1, top), at(i, top)]);
  for (const z of [bottom, top]) tris.push([at(0, z), at(1, z), at(2, z)], [at(0, z), at(2, z), at(3, z)]);
  return { tris, low: [west, south, bottom], high: [east, north, top] };
}

test('façade : le champ devant compte, derrière non, et la marge de 5° reste comptée', () => {
  const eye = [0, 50, 5];                               // le champ est plein sud
  const parts = az => Facade.visibleParts(panel.corners, eye, az);
  assert.deepEqual(parts(180), [panel.corners]);
  assert.deepEqual(parts(0), []);
  assert.equal(parts(180 + 90 + 2).length > 0, true);   // dans la marge
  assert.deepEqual(parts(180 + 90 + 8), []);            // le champ ne couvre que ±2,3°
});

test('façade : les parties gardées correspondent au secteur visible, œil au-dessus du champ compris', () => {
  const corners = [[-20, -10, 0], [20, -10, 0], [20, 10, 0], [-20, 10, 0]];
  const inPoly = (p, poly) => {
    const sides = poly.map((a, i) => { const b = poly[(i + 1) % poly.length]; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); });
    return sides.every(v => v >= -1e-9) || sides.every(v => v <= 1e-9);
  };
  for (const eye of [[3, 2, 6], [25, 0, 6], [-20, 10, 3]]) for (let az = 0; az < 360; az += 23) {
    const parts = Facade.visibleParts(corners, eye, az);
    for (let x = -19.7; x < 20; x += 1.3) for (let y = -9.7; y < 10; y += 1.1) {
      const gap = Facade.difference(Math.atan2(x - eye[0], y - eye[1]) / D, az);
      if (Math.abs(gap - 95) < 0.01) continue;
      assert.equal(parts.some(poly => inPoly([x, y], poly)), gap < 95, [eye, az, x, y].join());
    }
  }
});

test('façade : un mur équivalent dans le masque donne les mêmes reflets', () => {
  // Contrôle indépendant : la limite de vue (95°) comme mur plein du côté caché.
  const eye = [30, 0, 30], sunAt = (az, el) => ({ vector: [Math.sin(az * D) * Math.cos(el * D), Math.cos(az * D) * Math.cos(el * D), Math.sin(el * D)], elevationDeg: el, radiusDeg: 0.266 });
  const wide = { normal: [0, 0, 1], corners: [[-20, -20, 0], [20, -20, 0], [20, 20, 0], [-20, 20, 0]] };
  const base = { panel: wide, target: eye, beamSpreadDeg: 5, observerId: 'o', doubleGlareDeg: 0, angularRadius: Math.PI };
  let hits = 0, hidden = 0;
  for (let az = 200; az <= 340; az += 4) for (let el = 20; el <= 80; el += 6) {
    const sun = sunAt(az, el), free = R.evaluatePair({ ...base }, sun).status;
    const parts = Facade.visibleParts(wide.corners, eye, 180);
    const seen = R.evaluatePair({ ...base, parts, facadeDeg: 180 }, sun).status;
    // Échantillonnage de la surface : un point visible dans le faisceau ?
    let expected = false;
    for (let x = -20; x <= 20; x += 0.5) for (let y = -20; y <= 20; y += 0.5) {
      if (Facade.difference(Math.atan2(x - eye[0], y - eye[1]) / D, 180) > 95) continue;
      const v = [eye[0] - x, eye[1] - y, eye[2]], n = Math.hypot(...v), r = R.reflect(sun.vector, wide.normal);
      if (Math.acos((v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) / n) <= (2.5 + 0.266) * D) expected = true;
    }
    if (expected) { assert.equal(seen, 'potential'); hits++; }
    if (seen === 'potential') assert.equal(free, 'potential');
    if (free === 'potential' && seen === 'clear') { assert.equal(expected, false); hidden++; }
  }
  assert.ok(hits > 5 && hidden > 5);
});

test('double éblouissement : la façade qui cache le Soleil garde le reflet compté', () => {
  const e = 5 * D, sun = { vector: [-Math.cos(e), 0, Math.sin(e)], elevationDeg: 5, radiusDeg: 0.26 }; // Soleil à 270°
  const target = [100, 0, 100 * Math.tan(e)];
  const evaluate = facadeDeg => R.evaluatePair({ panel, parts: [panel.corners], facadeDeg, target, beamSpreadDeg: 8 }, sun);
  assert.equal(evaluate(null).status, 'double');
  assert.equal(evaluate(270).status, 'double');
  assert.equal(evaluate(270 + 80).status, 'double');
  assert.equal(evaluate(0).status, 'indeterminate');        // Soleil dans le plan du mur
  const hidden = evaluate(10);
  assert.equal(hidden.status, 'potential');
  assert.match(hidden.message, /Soleil direct masqué/);
});

test('un point enfermé dans un bâtiment 3D n’est plus une preuve d’absence de reflet', () => {
  const e = 40 * D, sun = { vector: [-Math.cos(e), 0, Math.sin(e)], elevationDeg: 40, radiusDeg: 0.26 };
  const target = [100, 0, 100 * Math.tan(e)], z = target[2];
  const evaluate = (...groups) => R.evaluatePair({ panel, target, beamSpreadDeg: 8, observerId: 'o', doubleGlareDeg: 0,
    mask: { groups, host: [], complete: true, eyeCoverage: { o: true }, width: 4, length: 4, az: 0 } }, sun);
  const own = box(99.8, -5, 110, 5, z - 5, z + 5);
  const inside = evaluate(own);
  assert.equal(inside.status, 'indeterminate');
  assert.match(inside.message, /intérieur d’un bâtiment/);
  assert.equal(evaluate(box(100.2, -5, 110, 5, z - 5, z + 5)).status, 'potential'); // devant le mur
  assert.equal(evaluate(box(50, -40, 60, 40, 0, 100)).status, 'clear');              // autre bâtiment
  assert.equal(evaluate(own, box(50, -40, 60, 40, 0, 100)).status, 'clear');         // preuve d'un autre obstacle
  const open = box(99.8, -5, 110, 5, z - 5, z + 5); open.tris = open.tris.slice(0, 10);
  assert.equal(evaluate(open).status, 'clear');                                     // terrasse à ciel ouvert, vrai parapet
});

test('modèle : façade facultative, normalisée, validée et comprise dans la signature', () => {
  const project = load(), before = P.serialize(project);
  assert.equal('facadeAzimuthDeg' in P.validateProject(project).observers[0], false);
  const signature = R.signature(project);
  project.observers[0].facadeAzimuthDeg = 360;
  const saved = P.parse(P.serialize(project));
  assert.equal(saved.observers[0].facadeAzimuthDeg, 0);
  assert.notEqual(R.signature(saved), signature);
  for (const bad of ['180', NaN, 400]) {
    project.observers[0].facadeAzimuthDeg = bad;
    assert.throws(() => P.validateProject(project), /orientation de la façade/);
  }
  delete project.observers[0].facadeAzimuthDeg;
  assert.equal(P.serialize(project), before);
});

test('projet d’exemple : façade vers le champ, façade opposée, exports et diagramme', () => {
  const project = load(), field = project.fields[0], observer = project.observers[0];
  const status = () => R.calculate(project).rows.find(r => r.fieldId === field.id);
  assert.equal(status().status, 'potential');
  observer.facadeAzimuthDeg = 185;
  assert.equal(status().status, 'potential');
  observer.facadeAzimuthDeg = 5;
  assert.equal(status().status, 'clear');
  assert.match(status().message, /derrière la façade/);
  assert.equal(Directions.compute(project, field.id).observers[0].state, 'facade');
  const run = () => { let step; const it = A.run(project, 2026); while (!(step = it.next()).done); return step.value; };
  const result = run();
  assert.equal(result.observers[0].lowerBoundMinutes, 0);
  assert.equal(result.complete, true);
  const table = S.csv(S.summarize(project, result)).split('\r\n');
  assert.match(table[0], /"orientation_facade_deg"$/);
  assert.match(table[1], /;"5"$/);
  assert.match(A.csv(result, 'daily').split('\r\n')[1], /;"5"$/);
  delete observer.facadeAzimuthDeg;
  assert.doesNotMatch(S.csv(S.summarize(project, { ...result, names: undefined })), /orientation_facade/);
});

test('mur 3D le plus proche : orientation extérieure, point intérieur ramené devant, mur mitoyen écarté', () => {
  const item = (id, w, s, e, n) => {
    const { tris } = box(w, s, e, n, 0, 10), vertices = tris.flat(), faces = tris.map((_, i) => [3 * i, 3 * i + 1, 3 * i + 2]);
    return { id, unitsPerMeter: 1, object: { origin: [0, 0, 0], vertices, faces: { wall: faces.slice(0, 8), floor: faces.slice(8, 10), roof: faces.slice(10) },
      outlineXY: [[[[w, s], [e, s], [e, n], [w, n]]]], bbox: [w, s, e, n] } };
  };
  const house = item('a', 0, 0, 10, 10), next = item('b', 10, 0, 20, 10);
  for (const z of [5, null]) {
    const outside = Facade.nearestWall([house], [5, -1], z);
    assert.equal(outside.inside, false);
    assert.ok(Math.abs(outside.azimuthDeg - 180) < 1e-9 && Math.abs(outside.distanceM - 1) < 1e-9);
    const inside = Facade.nearestWall([house], [9, 5], z);
    assert.ok(inside.inside && Math.abs(inside.azimuthDeg - 90) < 1e-9);
    assert.ok(Math.abs(inside.placed[0] - 10.2) < 1e-9);
    // L'orientation déjà choisie départage les murs d'un point intérieur.
    assert.ok(Math.abs(Facade.nearestWall([house], [9, 5], z, 170).azimuthDeg - 180) < 1e-9);
    // Le mur est est mitoyen : il ne peut pas porter la fenêtre.
    assert.ok(Math.abs(Facade.nearestWall([house, next], [9, 4], z).azimuthDeg - 180) < 1e-9);
  }
  assert.equal(Facade.nearestWall([house], [5, -4], 5), null);  // trop loin
  // Dehors, seul compte le mur le plus proche, quelle que soit l'orientation saisie.
  assert.ok(Math.abs(Facade.nearestWall([house], [5, -1], 5, 0).azimuthDeg - 180) < 1e-9);
  assert.equal(Facade.nearestWall([house], [5, 5], 12), null);  // au-dessus du toit
});

test('mur 3D : une façade dégagée est préférée à un renfoncement voisin', () => {
  // Maison en L : l'aile est (x > 6) avance de 4 m vers le sud.
  const ring = [[0, 0], [6, 0], [6, -4], [10, -4], [10, 10], [0, 10]];
  const item = { id: 'l', unitsPerMeter: 1, object: { origin: [0, 0, 0], vertices: [], faces: {}, outlineXY: [[ring]], bbox: [0, -4, 10, 10] } };
  const wall = Facade.nearestWall([item], [7.5, -1.6], null, 180);
  assert.ok(Math.abs(wall.placed[1] + 4.2) < 1e-9);
  // À 20 cm du mur en retrait, l'intention est claire : le point y reste.
  const near = Facade.nearestWall([item], [4, 0.2], null, 180);
  assert.ok(Math.abs(near.placed[1] + 0.2) < 1e-9);
});

// Les tuiles de Sion ne sont pas livrées avec toutes les copies du dépôt.
const SION = path.join(__dirname, '../data/batiments/sion/2592500_1120000.json');
test('bâtiments réels de Sion : chaque point placé devant un mur en ressort et retrouve ce mur', { skip: !fs.existsSync(SION) }, () => {
  const tile = JSON.parse(fs.readFileSync(SION, 'utf8'));
  let checked = 0, found = 0;
  for (const object of tile.buildings) {
    if (object.outlineFrom !== 'floor' || !object.faces.wall?.length) continue;
    const item = { id: object.id, object, unitsPerMeter: tile.unitsPerMeter }, [w, s, e, n] = object.bbox;
    const floor = Math.min(...object.vertices.map(v => v[2])) / tile.unitsPerMeter + object.origin[2];
    const wall = Facade.nearestWall([item], [(w + e) / 2, (s + n) / 2], floor + 2.5);
    if (!wall?.inside) continue;
    checked++;
    const again = Facade.nearestWall([item], wall.placed, floor + 2.5);
    if (again && !again.inside && again.distanceM < 0.21 && Facade.difference(again.azimuthDeg, wall.azimuthDeg) < 1) found++;
  }
  assert.ok(checked > 20, 'points vérifiés : ' + checked);
  assert.equal(found, checked);
});
