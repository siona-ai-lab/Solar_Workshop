const test = require('node:test');
const assert = require('node:assert/strict');
const Geometry = require('../js/geometry.js');
const Project = require('../js/project.js');

function near(actual, expected, tolerance = 0.00001) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} devrait valoir ${expected} ± ${tolerance}`);
}

function populated() {
  const project = Project.createProject();
  project.fields.push(Project.createField(project.map.center));
  return project;
}

test('rectangles conservent dimensions et perpendicularité dans le plan local après rotation', () => {
  for (const lat of [0, 46.5197, 79.8, -79.8]) {
    for (const azimuthDeg of [0, 37, 90, 180, 315]) {
      const field = { center: { lat, lng: 6.6323 }, widthM: 800, lengthM: 1200, azimuthDeg };
      const points = Geometry.corners(field).map(p => Geometry.localOffset(field.center, p));
      const width = { x: points[1].eastM - points[0].eastM, y: points[1].northM - points[0].northM };
      const length = { x: points[2].eastM - points[1].eastM, y: points[2].northM - points[1].northM };
      near(Math.hypot(width.x, width.y), 800);
      near(Math.hypot(length.x, length.y), 1200);
      near((width.x * length.x + width.y * length.y) / (800 * 1200), 0, 1e-10);
      near(Geometry.area(field), 960000);
    }
  }
});

test('azimut de longueur depuis le nord et largeur perpendiculaire', () => {
  const center = { lat: 46.5, lng: 6.6 };
  near(Geometry.bearing(center, Geometry.offset(center, 0, 50)), 0);
  near(Geometry.bearing(center, Geometry.offset(center, 50, 0)), 90);
  near(Geometry.bearing(center, Geometry.offset(center, 0, -50)), 180);
  near(Geometry.bearing(center, Geometry.offset(center, -50, 0)), 270);
  const corner = Geometry.localOffset(center, Geometry.corners({ center, widthM: 20, lengthM: 30, azimuthDeg: 90 })[2]);
  near(corner.eastM, 15);
  near(corner.northM, -10);
  near(Geometry.normalizeAngle(-90), 270);
  near(Geometry.normalizeAngle(720), 0);
});

test('diagonale indépendante du sens du dessin, y compris à proximité de l’antiméridien', () => {
  for (const center of [{ lat: 46.5, lng: 6.6 }, { lat: 0, lng: 179.99999 }]) {
    const a = Geometry.offset(center, -20, -35);
    const b = Geometry.offset(center, 20, 35);
    const forward = Geometry.fromDiagonal(a, b);
    assert.deepEqual(forward, Geometry.fromDiagonal(b, a));
    near(forward.widthM, 40);
    near(forward.lengthM, 70);
    near(forward.center.lat, center.lat, 1e-9);
    near(forward.center.lng, center.lng, 1e-9);
    assert.equal(forward.azimuthDeg, 0);
  }
});

test('déplacements directs et inverses restent métriques de part et d’autre de l’antiméridien', () => {
  const center = { lat: 47, lng: 179.999 };
  const target = Geometry.offset(center, 300, -125);
  assert.ok(target.lng < 0);
  const result = Geometry.localOffset(center, target);
  near(result.eastM, 300);
  near(result.northM, -125);
});

test('duplication indépendante avec nouvelle identité et décalage géographique', () => {
  const field = Project.createField({ lat: 46.5, lng: 6.6 });
  field.inclinationDeg = 25;
  field.notes = 'Toiture ouest';
  const copy = Project.duplicateField(field, 1);
  assert.notEqual(copy.id, field.id);
  assert.equal(copy.name, `${field.name} (copie)`);
  assert.equal(copy.inclinationDeg, 25);
  assert.notEqual(copy.color, field.color);
  near(Geometry.localOffset(field.center, copy.center).eastM, Math.hypot(field.widthM, field.lengthM) + 5);
  copy.center.lat = 1;
  copy.notes = 'Copie';
  assert.equal(field.center.lat, 46.5);
  assert.equal(field.notes, 'Toiture ouest');
});

test('enregistrement et rechargement préservent champs tournés, paramètres et absence de données', () => {
  const project = populated();
  const field = project.fields[0];
  field.azimuthDeg = 237.45;
  field.widthM = 23.75;
  field.lengthM = 41.5;
  field.heightM = 0;
  field.terrainAltitudeM = 620.4;
  project.fields.push(Project.duplicateField(field, 1));
  assert.deepEqual(Project.parse(Project.serialize(project)), project);
  assert.equal(Project.parse(Project.serialize(project)).fields[0].inclinationDeg, null);
  assert.equal(Project.parse(Project.serialize(project)).fields[0].heightM, 0);
  const clone = Project.cloneProject(project);
  clone.fields[0].center.lat += 1;
  assert.notEqual(clone.fields[0].center.lat, project.fields[0].center.lat);
});

test('valeurs inconnues conservées et données géométriques manquantes rejetées', () => {
  const project = populated();
  delete project.fields[0].inclinationDeg;
  assert.equal(Project.validateProject(project).fields[0].inclinationDeg, null);
  for (const property of ['widthM', 'lengthM', 'azimuthDeg']) {
    for (const invalid of [null, undefined, '', '20', NaN, Infinity]) {
      const input = populated();
      input.fields[0][property] = invalid;
      assert.throws(() => Project.validateProject(input), /nombre fini/);
    }
  }
  for (const invalid of ['', '0', false, NaN, Infinity, -1, 91]) {
    const input = populated();
    input.fields[0].inclinationDeg = invalid;
    assert.throws(() => Project.validateProject(input));
  }
});

test('imports invalides, formats étrangers, versions inconnues et identités en doublon refusés', () => {
  assert.throws(() => Project.parse('{'), /JSON valide/);
  assert.throws(() => Project.parse('null'), /objet/);
  assert.throws(() => Project.parse('{}'), /Format/);
  const project = populated();
  project.version = 99;
  assert.throws(() => Project.validateProject(project), /Version/);
  project.version = 1;
  project.fields.push({ ...project.fields[0] });
  assert.throws(() => Project.validateProject(project), /même identifiant/);
});

test('limites du projet contrôlées et propriétés étrangères écartées', () => {
  const input = populated();
  input.untrusted = { raw: 'extra' };
  input.fields[0].extraneous = 4;
  input.fields[0].center.extra = true;
  const clean = Project.validateProject(input);
  assert.equal(Object.hasOwn(clean, 'untrusted'), false);
  assert.equal(Object.hasOwn(clean.fields[0], 'extraneous'), false);
  assert.equal(Object.hasOwn(clean.fields[0].center, 'extra'), false);
  assert.equal(input.fields[0].extraneous, 4);
  input.fields[0].widthM = 2000.1;
  assert.throws(() => Project.validateProject(input), /largeur/);
  input.fields[0].widthM = 20;
  input.fields[0].center.lat = 80.1;
  assert.throws(() => Project.validateProject(input), /latitude/);
  const tooMany = Project.createProject();
  tooMany.fields = Array.from({ length: 201 }, (_, i) => Project.createField(tooMany.map.center, i));
  assert.throws(() => Project.validateProject(tooMany), /maximum 200/);
});

test('dates incohérentes, palette invalide et fond de carte inconnu sont refusés', () => {
  const input = populated();
  input.createdAt = '2026-02-30T10:00:00.000Z';
  assert.throws(() => Project.validateProject(input), /date.*invalide/);
  input.createdAt = '2026-01-01T10:00:00.000Z';
  input.fields[0].color = 'red';
  assert.throws(() => Project.validateProject(input), /couleur/);
  input.fields[0].color = '#087f8c';
  input.map.basemap = 'unknown';
  assert.throws(() => Project.validateProject(input), /fond de carte/);
});

test('projet Unicode de 200 champs exportable et réimportable avec un budget commun en octets UTF-8', () => {
  const input = Project.createProject();
  input.fields = Array.from({ length: Project.LIMITS.maxFields }, (_, index) => ({
    ...Project.createField(Geometry.offset(input.map.center, (index % 20) * 100, Math.floor(index / 20) * 100), index),
    notes: '屋'.repeat(Project.LIMITS.maxNotesLength)
  }));
  const text = Project.serialize(input);
  const bytes = new TextEncoder().encode(text).byteLength;
  assert.equal(Project.LIMITS.maxFileBytes, 5_000_000);
  assert.ok(bytes > 2_000_000);
  assert.ok(bytes < Project.LIMITS.maxFileBytes);
  assert.deepEqual(Project.parse(text), input);
});

test('import trop volumineux rejeté en octets, même si le nombre de caractères est inférieur à la limite', () => {
  const text = JSON.stringify({ ...Project.createProject(), ignored: '屋'.repeat(1_666_667) });
  assert.ok(text.length < Project.LIMITS.maxFileBytes);
  assert.ok(new TextEncoder().encode(text).byteLength > Project.LIMITS.maxFileBytes);
  assert.throws(() => Project.parse(text), /taille maximale de 5 Mo/);
});

test('export trop volumineux rejeté par le même budget après échappement JSON', () => {
  const input = Project.createProject();
  input.name = '\u0000'.repeat(Project.LIMITS.maxProjectNameLength);
  input.fields = Array.from({ length: Project.LIMITS.maxFields }, (_, index) => ({
    ...Project.createField(Geometry.offset(input.map.center, (index % 20) * 100, Math.floor(index / 20) * 100), index),
    id: 'x'.repeat(96) + String(index).padStart(4, '0'),
    name: '\u0000'.repeat(Project.LIMITS.maxFieldNameLength),
    notes: '\u0000'.repeat(Project.LIMITS.maxNotesLength)
  }));
  const validated = Project.validateProject(input);
  assert.ok(new TextEncoder().encode(JSON.stringify(validated, null, 2)).byteLength > Project.LIMITS.maxFileBytes);
  assert.throws(() => Project.serialize(input), /taille maximale de 5 Mo/);
});

test('les mesures sont conservées en JSON et facultatives dans les projets existants', () => {
  const project = Project.createProject();
  delete project.measurements;
  assert.deepEqual(Project.validateProject(project).measurements, []);
  const start = project.map.center;
  project.measurements = [[start, Geometry.offset(start, 42, 0)]];
  assert.deepEqual(Project.parse(Project.serialize(project)).measurements, project.measurements);
  project.measurements = [[start]];
  assert.throws(() => Project.validateProject(project), /deux points/);
});
