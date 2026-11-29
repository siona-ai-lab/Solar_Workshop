const test = require('node:test');
const assert = require('node:assert/strict');
const Terrain = require('../js/terrain.js');
const Model = require('../js/project.js');
const Reflection = require('../js/solar/reflection.js');
const Annual = require('../js/solar/annual.js');
const position = { lat: 46.5197, lng: 6.6323 };
const layer = 'ch.swisstopo.swissboundaries3d-land-flaeche.fill';
const country = { results: [{ layerBodId: layer, featureId: 'CH' }] };
const date = '2026-10-27T12:00:00.000Z';
const response = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
const flush = () => new Promise(setImmediate);
function clock() {
  let time = Date.parse(date), seq = 0; const tasks = new Map();
  return { now: () => time,
    setTimeout(fn, ms) { const id = ++seq; tasks.set(id, { fn, at: time + ms }); return id; },
    clearTimeout(id) { tasks.delete(id); },
    advance(ms) { time += ms; for (const [id, task] of tasks) if (task.at <= time) { tasks.delete(id); task.fn(); } },
    count: () => tasks.size };
}
function harness(count = 1) {
  let project = Model.createProject();
  project.fields = Array.from({ length: count }, (_, i) => Model.createField({ lat: position.lat, lng: position.lng + i * .001 }, i));
  project.observers = [Model.createObserver(position)];
  const requests = [], applied = [], timer = clock();
  let controller;
  const lookup = (p, options) => new Promise((resolve, reject) => requests.push({ p, options, resolve, reject }));
  controller = Terrain.createController({ lookup, getProject: () => project, ...timer,
    apply(kind, id, p, result) {
      const target = project[kind === 'field' ? 'fields' : 'observers'].find(o => o.id === id);
      assert.ok(Terrain.samePosition(p, target.center));
      assert.equal(target.terrainAltitudeM, null);
      target.terrainAltitudeM = result.heightM;
      target.terrainAltitudeInfo = { source: 'swisstopo', center: { ...p }, retrievedAt: result.retrievedAt };
      applied.push({ kind, id, ...result }); controller.sync(); return true;
    } });
  return { controller, timer, requests, applied, get project() { return project; },
    replace(p) { controller.cancelAll(); project = p; controller.sync(); },
    edit(fn) { const next = Model.cloneProject(project); fn(next); Terrain.prepareChange(project, next); project = Model.validateProject(next); controller.sync(); } };
}
const result = (heightM = 555.5) => ({ heightM, retrievedAt: date });

test('projection : exemple numérique indépendant publié par swisstopo (2016, p. 3)', () => {
  const projected = Terrain.lv95({ lat: 46 + 2/60 + 38.87/3600, lng: 8 + 43/60 + 49.79/3600 });
  assert.ok(Math.abs(projected.easting - 2699999.76) < .01);
  assert.ok(Math.abs(projected.northing - 1099999.97) < .01);
  for (const p of [null, {}, { lat: NaN, lng: 7 }, { lat: 46, lng: '7' }]) assert.throws(() => Terrain.lv95(p), /Coordonnées/);
});

test('hauteur : zéro réel accepté, contenu vide ou ambigu jamais transformé en zéro', () => {
  for (const value of ['0', 0, '-25.3', '555.5', 480]) assert.equal(Terrain.parseHeight({ height: value }), Number(value));
  for (const value of [null, undefined, '', ' ', false, [], {}, '555 m', 'NaN', '1e3', Infinity, -501, 9001]) {
    assert.throws(() => Terrain.parseHeight({ height: value }));
  }
  assert.throws(() => Terrain.parseHeight(null));
  assert.throws(() => Terrain.parseHeight({ height: 500, error: { code: 500 } }));
});

test('service : couverture suisse, coordonnées MN95 explicites et altitude indépendante de la hauteur des panneaux', async () => {
  const calls = [], timer = clock();
  const lookup = Terrain.createService({ ...timer, fetch: async (url, options) => {
    calls.push({ url: new URL(url), options }); return response(calls.length === 1 ? country : { height: '555.5' });
  } });
  assert.deepEqual(await lookup(position), result());
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.searchParams.get('layers'), 'all:' + layer);
  assert.equal(calls[0].url.searchParams.get('tolerance'), '0');
  assert.equal(calls[1].url.pathname, '/rest/services/height');
  assert.equal(calls[1].url.searchParams.get('sr'), '2056');
  const p = Terrain.lv95(position);
  assert.equal(Number(calls[1].url.searchParams.get('easting')), p.easting);
  assert.equal(Number(calls[1].url.searchParams.get('northing')), p.northing);
  assert.equal(calls[1].options.credentials, 'omit');
  assert.equal(timer.count(), 0);
});

test('service : cache des réussites par position pendant 24 h, sans mélange de points proches', async () => {
  const timer = clock(); let calls = 0;
  const lookup = Terrain.createService({ ...timer, fetch: async url => { calls++; return response(url.includes('/height?') ? { height: 500 + calls } : country); } });
  const first = await lookup(position); first.heightM = 99;
  assert.equal((await lookup({ ...position })).heightM, 502); assert.equal(calls, 2);
  await lookup({ ...position, lat: position.lat + 1e-7 }); assert.equal(calls, 4);
  timer.advance(86400000); await lookup(position); assert.equal(calls, 6);
});

test('couverture : un point étranger n’est pas enregistré comme altitude LN02 suisse', async () => {
  let calls = 0;
  const lookup = Terrain.createService({ fetch: async () => { calls++; return response({ results: [] }); } });
  await assert.rejects(lookup({ lat: 46, lng: 6 }), error => error.code === 'outside');
  assert.equal(calls, 1);
  await assert.rejects(lookup({ lat: 0, lng: 0 }), error => error.code === 'outside');
  assert.equal(calls, 1);
});

test('service : schéma ou HTTP invalide reste une erreur, sans cache ni fausse absence de couverture', async () => {
  for (const data of [{}, { results: {} }, { results: [null] }, { results: [], error: { code: 500 } },
    { results: [{ layerBodId: layer, featureId: '' }] }, { results: [{ layerBodId: 'other', featureId: 'CH' }] }]) {
    const lookup = Terrain.createService({ fetch: async () => response(data) });
    await assert.rejects(lookup(position), /couverture géographique invalide/);
  }
  let attempts = 0;
  const lookup = Terrain.createService({ fetch: async () => { attempts++; return response({}, 503); } });
  await assert.rejects(lookup(position), /503/); await assert.rejects(lookup(position), /503/);
  assert.equal(attempts, 2);
  const invalidHeight = Terrain.createService({ fetch: async url => response(url.includes('/height?') ? {} : country) });
  await assert.rejects(invalidHeight(position), /altimétrique invalide/);
  const offline = Terrain.createService({ fetch: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(offline(position), /Vérifiez votre connexion/);
  const invalidJSON = Terrain.createService({ fetch: async () => ({ ok: true, json: async () => { throw new SyntaxError('Unexpected token'); } }) });
  await assert.rejects(invalidJSON(position), /Altitude indisponible/);
});

test('service : délai maximal et annulation explicite libèrent les ressources', async () => {
  const timer = clock();
  const lookup = Terrain.createService({ ...timer, fetch: async (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Annulé', 'AbortError')), { once: true });
  }) });
  const timed = lookup(position); const checked = assert.rejects(timed, /ne répond pas/);
  timer.advance(12000); await checked; assert.equal(timer.count(), 0);
  const controller = new AbortController();
  const pending = lookup(position, { signal: controller.signal });
  const canceled = assert.rejects(pending, error => error.name === 'AbortError'); controller.abort(); await canceled;
  assert.equal(timer.count(), 0);
  await assert.rejects(lookup(position, { signal: controller.signal }), error => error.name === 'AbortError');
});

test('provenance : anciens projets, altitude automatique et saisie vide survivent à l’export/import', () => {
  const p = Model.createProject(); p.fields = [Model.createField(position)]; p.observers = [Model.createObserver(position)];
  p.fields[0].terrainAltitudeM = 400; delete p.fields[0].terrainAltitudeInfo;
  const old = Model.parse(Model.serialize(p));
  assert.equal(old.fields[0].terrainAltitudeM, 400); assert.equal(old.fields[0].terrainAltitudeInfo, null);
  old.fields[0].terrainAltitudeInfo = { source: 'swisstopo', center: { ...position }, retrievedAt: date };
  old.observers[0].terrainAltitudeInfo = { source: 'manual' };
  assert.deepEqual(Model.parse(Model.serialize(old)), old);
  const invalid = structuredClone(old); invalid.fields[0].terrainAltitudeInfo.center.lat += .001;
  assert.throws(() => Model.validateProject(invalid), /autre position/);
  invalid.fields[0].terrainAltitudeInfo.center.lat = position.lat; invalid.fields[0].terrainAltitudeM = null;
  assert.throws(() => Model.validateProject(invalid), /doit avoir une valeur/);
  for (const info of [{ source: 'unknown' }, { source: 'swisstopo', center: position, retrievedAt: 'not-a-date' }]) {
    const draft = structuredClone(old); draft.fields[0].terrainAltitudeInfo = info;
    assert.throws(() => Model.validateProject(draft));
  }
});

test('déplacement et duplication : retirer uniquement l’altitude du terrain liée à l’ancienne position', () => {
  const p = Model.createProject(), f = Model.createField(position), o = Model.createObserver(position);
  f.terrainAltitudeM = 400; f.heightM = 10; o.terrainAltitudeM = 401; o.heightM = 2;
  f.terrainAltitudeInfo = { source: 'swisstopo', center: { ...position }, retrievedAt: date };
  p.fields = [f]; p.observers = [o];
  const draft = Model.cloneProject(p); draft.fields[0].center.lng += .001; draft.observers[0].center.lat += .001;
  Terrain.prepareChange(p, draft);
  assert.equal(draft.fields[0].terrainAltitudeM, null); assert.equal(draft.fields[0].terrainAltitudeInfo, null);
  assert.equal(draft.observers[0].terrainAltitudeM, null); assert.equal(draft.fields[0].heightM, 10); assert.equal(draft.observers[0].heightM, 2);
  assert.equal(p.fields[0].terrainAltitudeM, 400);
  const copy = Model.duplicateField(f, 1); assert.equal(copy.terrainAltitudeM, null); assert.equal(copy.terrainAltitudeInfo, null); assert.equal(copy.heightM, 10);
  const rotation = Model.cloneProject(p); rotation.fields[0].azimuthDeg += 20;
  Terrain.prepareChange(p, rotation); assert.equal(rotation.fields[0].terrainAltitudeM, 400);
  const before = Reflection.signature(p), annual = Annual.signature(p, 2026);
  p.fields[0].terrainAltitudeM += 1;
  assert.notEqual(Reflection.signature(p), before); assert.notEqual(Annual.signature(p, 2026), annual);
});

test('contrôleur : recherches distinctes pour le champ et l’observateur après temporisation', async () => {
  const h = harness(); h.controller.sync(); h.timer.advance(349); await flush(); assert.equal(h.requests.length, 0);
  h.timer.advance(1); await flush(); assert.equal(h.requests.length, 2);
  h.requests[0].resolve(result(440)); h.requests[1].resolve(result(441)); await flush();
  assert.equal(h.project.fields[0].terrainAltitudeM, 440); assert.equal(h.project.observers[0].terrainAltitudeM, 441);
  assert.equal(h.controller.status('field', h.project.fields[0].id), null); assert.equal(h.applied.length, 2);
});

test('déplacements rapides : réponses tardives ignorées même si le serveur ignore AbortSignal', async () => {
  const h = harness(), id = h.project.fields[0].id;
  h.controller.sync(); h.timer.advance(350); await flush(); const old = h.requests[0];
  h.edit(p => { p.fields[0].center.lat += .001; }); h.timer.advance(100);
  h.edit(p => { p.fields[0].center.lat += .001; }); h.timer.advance(350); await flush();
  assert.equal(old.options.signal.aborted, true); assert.equal(h.requests.length, 3);
  old.resolve(result(999)); await flush(); assert.equal(h.project.fields[0].terrainAltitudeM, null);
  h.requests[2].resolve(result(450)); await flush(); assert.equal(h.project.fields[0].terrainAltitudeM, 450);
  assert.equal(h.applied.filter(a => a.id === id).length, 1); h.controller.cancelAll();
});

test('saisie manuelle : interrompre une recherche, préserver même zéro et une altitude volontairement vide', async () => {
  const h = harness(), id = h.project.fields[0].id;
  h.controller.sync(); h.timer.advance(350); await flush(); const pending = h.requests[0];
  h.controller.pause('field', id);
  h.edit(p => { p.fields[0].terrainAltitudeM = 0; p.fields[0].terrainAltitudeInfo = { source: 'manual' }; });
  pending.resolve(result(999)); await flush(); assert.equal(h.project.fields[0].terrainAltitudeM, 0);
  h.edit(p => { p.fields[0].terrainAltitudeM = null; });
  h.timer.advance(1000); await flush(); assert.equal(h.requests.length, 2);
  assert.equal(h.project.fields[0].terrainAltitudeM, null); h.controller.cancelAll();
});

test('suppression et remplacement du projet : une ancienne réponse ne peut atteindre un objet réutilisant le même ID', async () => {
  const h = harness(); h.controller.sync(); h.timer.advance(350); await flush();
  const oldField = h.requests[0], oldObserver = h.requests[1], observerId = h.project.observers[0].id;
  h.edit(p => { p.fields = []; }); oldField.resolve(result(999)); await flush(); assert.equal(h.applied.length, 0);
  const replacement = Model.cloneProject(h.project); assert.equal(replacement.observers[0].id, observerId);
  h.replace(replacement); oldObserver.resolve(result(999)); await flush(); assert.equal(h.applied.length, 0);
  h.timer.advance(350); await flush(); h.requests.at(-1).resolve(result(470)); await flush();
  assert.equal(h.project.observers[0].terrainAltitudeM, 470);
});

test('poignées : suspendre les recherches durant un glissement, y compris annulé, puis reprendre', async () => {
  const h = harness(); h.controller.sync(); h.timer.advance(350); await flush();
  h.controller.suspend(); h.requests.forEach(r => r.resolve(result(999))); await flush();
  assert.equal(h.applied.length, 0); h.controller.sync(); h.timer.advance(500); await flush(); assert.equal(h.requests.length, 2);
  h.controller.resumeAll(); h.timer.advance(350); await flush(); assert.equal(h.requests.length, 4);
  h.requests[2].resolve(result(480)); h.requests[3].resolve(result(481)); await flush(); assert.equal(h.applied.length, 2);
});

test('erreur : pas de boucle de requêtes ; le bouton de reprise relance explicitement', async () => {
  const h = harness(), id = h.project.fields[0].id;
  h.controller.sync(); h.timer.advance(350); await flush(); h.requests[0].reject(new Error('Réseau indisponible')); await flush();
  assert.equal(h.controller.status('field', id).state, 'error'); assert.equal(h.project.fields[0].terrainAltitudeM, null);
  h.controller.sync(); h.timer.advance(1000); await flush(); assert.equal(h.requests.length, 2);
  h.controller.retry('field', id); h.timer.advance(350); await flush(); assert.equal(h.requests.length, 3);
  h.requests[2].resolve(result(490)); await flush(); assert.equal(h.project.fields[0].terrainAltitudeM, 490); h.controller.cancelAll();
});

test('réouverture : les altitudes existantes et les choix manuels ne sont pas écrasés', async () => {
  const h = harness(); h.project.fields[0].terrainAltitudeM = 501;
  h.project.observers[0].terrainAltitudeInfo = { source: 'manual' };
  h.controller.sync(); h.timer.advance(1000); await flush(); assert.equal(h.requests.length, 0);
  h.edit(p => { p.fields[0].center.lng += .001; }); h.timer.advance(350); await flush(); assert.equal(h.requests.length, 1);
  h.requests[0].resolve(result(502)); await flush(); assert.equal(h.project.fields[0].terrainAltitudeM, 502);
});

test('nombre de recherches simultanées borné lors de l’ouverture d’un grand projet', async () => {
  const h = harness(10); h.controller.sync(); h.timer.advance(350); await flush(); assert.equal(h.requests.length, 3);
  h.requests[0].resolve(result()); await flush(); assert.equal(h.requests.length, 4);
  h.requests[1].resolve(result()); h.requests[2].resolve(result()); await flush(); assert.equal(h.requests.length, 6);
  h.controller.cancelAll(); h.requests.slice(3).forEach(r => r.resolve(result())); await flush();
  assert.equal(h.requests.length, 6); assert.equal(h.applied.length, 3);
});
