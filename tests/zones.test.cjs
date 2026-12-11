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
