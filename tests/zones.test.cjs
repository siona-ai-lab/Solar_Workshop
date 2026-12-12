const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/project');
const G = require('../js/geometry');
const R = require('../js/solar/reflection');
const S = require('../js/solar/sun');
const Z = require('../js/solar/zones');
function project(...fields) {
  const p = P.createProject(); p.simulation.annualYear = 2026;
  fields.forEach((values, i) => p.fields.push({ ...P.createField({ lat:46.5, lng:7.4 + i * 0.004 }, i), heightM:6, terrainAltitudeM:500, ...values }));
  return p;
}
const cellAt = (z, i) => ({ x: z.west + (i % z.nx + 0.5) * z.cellM, y: z.north - (Math.floor(i / z.nx) + 0.5) * z.cellM });
const neighbours = (z, i) => [1, -1, z.nx, -z.nx].map(d => i + d);

test('zones : une case verte en bordure ne reçoit aucun reflet dans le calcul exact', () => {
  const p = project({ inclinationDeg:30, azimuthDeg:180 }), field = p.fields[0], panel = R.surface(field);
  const z = Z.compute(p, { heightM:1.5 });
  const frontier = [];
  z.cells.forEach((state, i) => { if (state === Z.CLEAR && neighbours(z, i).some(j => z.cells[j] === Z.POSSIBLE)) frontier.push(i); });
  assert.ok(frontier.length > 100);
  for (const i of [frontier[0], frontier[Math.floor(frontier.length / 2)], frontier.at(-1)]) {
    const { x, y } = cellAt(z, i);
    const pair = R.preparePair(field, { id:'o', center:G.offset(z.origin, x, y), terrainAltitudeM:500, heightM:1.5 }, panel);
    for (let t = Date.UTC(2026, 0, 1) + 30000; t < Date.UTC(2027, 0, 1); t += 120000) {
      assert.ok(!['potential', 'double'].includes(R.evaluatePair(pair, S.position(t, field.center), true).status), `case ${x}, ${y}`);
    }
  }
});

test('zones : cumul de plusieurs champs, face arrière verte, champ incomplet ignoré', () => {
  const south = { inclinationDeg:30, azimuthDeg:180 }, east = { inclinationDeg:30, azimuthDeg:90 };
  const a = Z.compute(project(south, east)), b = Z.compute(project(south)), c = Z.compute(project(south, { inclinationDeg:null }));
  // An orange cell well inside a single field's zone stays orange once a second field is added.
  let checked = 0;
  b.cells.forEach((state, i) => {
    const around = [-b.nx - 1, -b.nx, -b.nx + 1, -1, 1, b.nx - 1, b.nx, b.nx + 1].map(d => b.cells[i + d]);
    if (state !== Z.POSSIBLE || around.some(v => v !== Z.POSSIBLE)) return;
    const { x, y } = cellAt(b, i);
    if (Math.hypot(x, y) > 1950) return; // a cell centre can fall just beyond the 2 km limit
    // Positions are relative to each grid's own origin (the centroid of its fields).
    const shift = R.local(a.origin, b.origin, 0);
    const col = Math.floor((x + shift[0] - a.west) / a.cellM), row = Math.floor((a.north - y - shift[1]) / a.cellM);
    assert.equal(a.cells[row * a.nx + col], Z.POSSIBLE);
    checked++;
  });
  assert.ok(checked > 100);
  assert.ok(a.cells.filter(s => s === Z.POSSIBLE).length > b.cells.filter(s => s === Z.POSSIBLE).length);
  assert.equal(c.skipped.length, 1);
  assert.deepEqual(Array.from(c.cells), Array.from(b.cells));
  // Due north of a south-facing roof, behind the reflecting face: green.
  const north = b.cells[Math.floor(b.ny * 0.1) * b.nx + Math.floor(b.nx / 2)];
  assert.equal(north, Z.CLEAR);
});

const T = require('../js/terrain');
// Year scan with the exact engine: does any reflection reach this observer?
function reaches(field, observer) {
  const panel = R.surface(field), pair = R.preparePair(field, { id:'o', ...observer }, panel);
  for (let t = Date.UTC(2026, 0, 1) + 30000; t < Date.UTC(2027, 0, 1); t += 120000) {
    if (['potential', 'double'].includes(R.evaluatePair(pair, S.position(t, field.center), true).status)) return true;
  }
  return false;
}
const cellOf = (z, x, y) => z.cells[Math.floor((z.north - y) / z.cellM) * z.nx + Math.floor((x - z.west) / z.cellM)];

test('zones : toute la case compte, pas seulement son centre (cas relevé par Astra)', () => {
  // Roof 20 × 10 m, 30° south, 8 m high. Eyes 4.5 m, 8 m south of the centre:
  // the cell centre lies behind the roof plane, the observer in front of it.
  const p = project({ widthM:20, lengthM:10, inclinationDeg:30, azimuthDeg:180, heightM:8, terrainAltitudeM:495 });
  const field = p.fields[0], z = Z.compute(p, { heightM:4.5 });
  const [x, y] = R.local(z.origin, G.offset(field.center, 5, -8), 0);
  assert.ok(reaches(field, { center:G.offset(field.center, 5, -8), terrainAltitudeM:495, heightM:4.5 }));
  assert.equal(cellOf(z, x, y), Z.POSSIBLE);
});

test('zones : des points pris au hasard dans les cases vertes proches ne reçoivent aucun reflet', () => {
  const p = project({ inclinationDeg:30, azimuthDeg:180 }), field = p.fields[0];
  const z = Z.compute(p, { heightM:1.5 });
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const green = [];
  z.cells.forEach((state, i) => {
    const { x, y } = cellAt(z, i);
    if (state === Z.CLEAR && Math.hypot(x, y) < 80 && neighbours(z, i).some(j => z.cells[j] === Z.POSSIBLE)) green.push(i);
  });
  assert.ok(green.length >= 6);
  for (let k = 0; k < 6; k++) {
    const i = green[Math.floor(random() * green.length)], { x, y } = cellAt(z, i);
    const px = x + (random() - 0.5) * z.cellM, py = y + (random() - 0.5) * z.cellM;
    assert.ok(!reaches(field, { center:G.offset(z.origin, px, py), terrainAltitudeM:500, heightM:1.5 }), `point ${px}, ${py}`);
  }
});

test('zones : avec le relief, la case suit le terrain réel (pente de 5 %)', () => {
  const p = project({ inclinationDeg:30, azimuthDeg:180 }), field = p.fields[0];
  p.simulation.relief = true;
  const centre = T.lv95(field.center);
  // Ground rising southwards, 500 m at the field, in quarter metres like the tiles.
  const ground = (e, n) => Math.round((500 + 0.05 * (centre.northing - n)) * 4) / 4;
  const near = {};
  for (let e = Math.floor((centre.easting - 2100) / 1000); e <= Math.floor((centre.easting + 2100) / 1000); e++) {
    for (let n = Math.floor((centre.northing - 2100) / 1000); n <= Math.floor((centre.northing + 2100) / 1000); n++) {
      const values = new Int16Array(500 * 500);
      for (let i = 0; i < values.length; i++) values[i] = ground(e * 1000 + 2 * (i % 500) + 1, n * 1000 + 2 * Math.floor(i / 500) + 1) * 4;
      near[e + '_' + n] = { step:2, size:500, values, paired:false };
    }
  }
  const relief = { fields:{ [field.id]:true }, near, far:{} };
  const flat = Z.compute(p, { heightM:1.5 }), sloped = Z.compute(p, { heightM:1.5, relief });
  assert.equal(flat.relief, false); assert.equal(sloped.relief, true); assert.equal(sloped.flatCells, 0);
  assert.notDeepEqual(Array.from(sloped.cells), Array.from(flat.cells));
  let seed = 11; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const green = [];
  sloped.cells.forEach((state, i) => {
    const { x, y } = cellAt(sloped, i);
    if (state === Z.CLEAR && Math.hypot(x, y) < 300 && neighbours(sloped, i).some(j => sloped.cells[j] === Z.POSSIBLE)) green.push(i);
  });
  assert.ok(green.length >= 4);
  for (let k = 0; k < 4; k++) {
    const i = green[Math.floor(random() * green.length)], { x, y } = cellAt(sloped, i);
    const center = G.offset(sloped.origin, x + (random() - 0.5) * sloped.cellM, y + (random() - 0.5) * sloped.cellM);
    const q = T.lv95(center), cellE = Math.floor(q.easting / 2) * 2 + 1, cellN = Math.floor(q.northing / 2) * 2 + 1;
    assert.ok(!reaches(field, { center, terrainAltitudeM:ground(cellE, cellN), heightM:1.5 }), `case ${x}, ${y}`);
  }
});
