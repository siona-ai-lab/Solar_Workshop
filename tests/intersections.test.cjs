const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const G = require('../js/geometry.js');
const P = require('../js/project.js');

function field(x = 0, y = 0, angle = 0, width = 20, length = 30) {
  return { ...P.createField(G.offset({ lat: 0, lng: 0 }, x, y)), azimuthDeg: angle, widthM: width, lengthM: length };
}
function project(fields) { return { ...P.createProject(), fields }; }

test('intersections partielles, identiques, contenues et croisées détectées', () => {
  for (const pair of [
    [field(), field(19.99)],
    [field(), field()],
    [field(), field(0, 0, 33, 2, 3)],
    [field(0, 0, 0, 2, 100), field(0, 0, 90, 2, 100)]
  ]) {
    assert.equal(G.overlaps(...pair), true);
    assert.equal(G.overlaps(...pair.slice().reverse()), true);
  }
});

test('contact de bord et de coin autorisé, intrusion de 1 mm refusée', () => {
  const a = field();
  assert.equal(G.overlaps(a, field(20)), false);
  assert.equal(G.overlaps(a, field(20, 30)), false);
  assert.equal(G.overlaps(a, field(20.001)), false);
  assert.equal(G.overlaps(a, field(19.999)), true);
});

test('rectangles tournés disjoints acceptés malgré enveloppes englobantes communes', () => {
  const a = field(0, 0, 45, 2, 100);
  const b = field(5, -5, 45, 2, 100);
  const rings = [a, b].map(f => G.corners(f).map(p => G.localOffset(a.center, p)));
  for (const axis of ['eastM', 'northM']) {
    const ranges = rings.map(r => [Math.min(...r.map(p => p[axis])), Math.max(...r.map(p => p[axis]))]);
    assert.ok(Math.min(ranges[0][1], ranges[1][1]) > Math.max(ranges[0][0], ranges[1][0]));
  }
  assert.equal(G.overlaps(a, b), false);
  assert.doesNotThrow(() => P.validateProject(project([a, b])));
});

test('contrôle symétrique à diverses latitudes et autour de l’antiméridien', () => {
  for (const lat of [-79, 0, 46.5, 79]) {
    for (const lng of [6.6, 179.9999]) {
      const a = { ...field(), center: { lat, lng }, azimuthDeg: 38 };
      const b = { ...field(), center: G.offset(a.center, 1, 2), azimuthDeg: 129 };
      assert.equal(G.overlaps(a, b), true);
      assert.equal(G.overlaps(b, a), true);
      b.center = G.offset(a.center, 80, 80);
      assert.equal(G.overlaps(a, b), false);
    }
  }
});

test('modèle, import et export refusent les intersections sans modifier leurs entrées', () => {
  const a = field(), b = field(2);
  a.name = 'Toiture A'; b.name = 'Toiture B';
  const input = project([a, b]);
  const original = JSON.stringify(input);
  for (const action of [() => P.validateProject(input), () => P.parse(original), () => P.serialize(input)]) {
    assert.throws(action, /Intersection interdite.*Toiture A.*Toiture B/);
    assert.equal(JSON.stringify(input), original);
  }
});

test('déplacement, coordonnées, agrandissement et rotation invalides rejetés par le modèle', () => {
  const a = field(0, 0, 0, 4, 50), b = field(15, 0, 0, 4, 50);
  const original = project([a, b]);
  const serialized = P.serialize(original);
  for (const patch of [{ center: a.center }, { widthM: 40 }, { azimuthDeg: 90 }]) {
    const candidate = P.parse(serialized);
    Object.assign(candidate.fields[1], patch);
    assert.throws(() => P.validateProject(candidate), /Intersection interdite/);
    assert.equal(P.serialize(original), serialized);
  }
});

test('duplications successives de champs longs et tournés trouvent des places libres', () => {
  const a = field(0, 0, 70, 4, 140);
  const fields = [a];
  for (let i = 1; i <= 8; i++) fields.push(P.duplicateField(a, i, fields));
  assert.equal(new Set(fields.map(f => f.id)).size, 9);
  assert.doesNotThrow(() => P.validateProject(project(fields)));
  assert.equal(G.findOverlap(a, [a]), null);
});

// Exercise the actual map interaction methods without a browser or tile service.
// Leaflet's rendering shell is stubbed; collision and resize logic are not.
const context = { window: {}, SolarGeometry: G, Math };
vm.runInNewContext(fs.readFileSync(require.resolve('../js/map-editor.js'), 'utf8'), context);
const Editor = context.window.SolarMapEditor;
function editorFor(fields) {
  const editor = Object.create(Editor.prototype);
  editor.fields = new Map(fields.map(f => [f.id, f]));
  editor.polygons = new Map();
  editor.events = [];
  editor.emit = (...args) => editor.events.push(args);
  editor.updateHandles = (f) => { editor.lastHandles = f; };
  editor.map = { distance: (a, b) => { const d = G.localOffset(a, b); return Math.hypot(d.eastM, d.northM); } };
  return editor;
}

test('les poignées refusent une collision et conservent la dernière géométrie valide', () => {
  const a = field(), b = field(60);
  const editor = editorFor([a, b]);
  let point = G.offset(a.center, 10, 0);
  const handle = { kind: 'move', marker: { getLatLng: () => point } };
  editor.dragContext = { field: a, handle, patch: null };
  editor.dragHandle(handle);
  const lastValid = editor.fields.get(a.id);
  const lastPatch = editor.dragContext.patch;
  point = b.center;
  editor.dragHandle(handle);
  assert.equal(editor.fields.get(a.id), lastValid);
  assert.equal(editor.lastHandles, lastValid);
  assert.equal(editor.dragContext.patch, lastPatch);
  assert.match(editor.events.at(-1)[1], /Intersection interdite/);
});

test('poignées de rotation et redimensionnement bloquées avant chevauchement', () => {
  for (const kind of ['rotate', 'resize']) {
    const a = field(0, 0, 0, 4, 50), b = field(15, 0, 0, 4, 50);
    const editor = editorFor([a, b]);
    const point = kind === 'rotate' ? G.offset(a.center, 40, 0) : G.offset(a.center, 30, 25);
    const handle = { kind, signs: [1, 1], marker: { getLatLng: () => point } };
    editor.dragContext = { field: a, handle, patch: null };
    editor.dragHandle(handle);
    assert.equal(editor.fields.get(a.id), a);
    assert.equal(editor.dragContext.patch, null);
    assert.match(editor.events.at(-1)[1], /Intersection interdite/);
  }
});

test('dessin intersectant refusé avant création, deuxième coin encore ajustable', () => {
  const a = field();
  const editor = editorFor([a]);
  editor.drawing = true;
  editor.firstCorner = G.offset(a.center, -8, -8);
  editor.updateDraft = () => {};
  editor.cancelDraw = () => { editor.drawing = false; };
  editor.handleMapClick({ latlng: G.offset(a.center, 8, 8) });
  assert.equal(editor.drawing, true);
  assert.equal(editor.events.some(([name]) => name === 'onCreate'), false);
  assert.match(editor.events.at(-1)[1], /Intersection interdite/);
});
