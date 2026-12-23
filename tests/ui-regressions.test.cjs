const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const P = require('../js/project');
const G = require('../js/geometry');
const T = require('../js/terrain');
const source = file => fs.readFileSync(path.join(__dirname, '../js', file), 'utf8');

// Small DOM adapter: exercise the actual app event handlers and terrain callback.
class Element {
  constructor() {
    this.value = ''; this.hidden = false; this.handlers = {}; this.style = {};
    this.children = []; this.dataset = {}; this.validationMessage = ''; this.attributes = {};
    this.classList = { add() {}, remove() {}, toggle() {} };
  }
  addEventListener(type, fn) { (this.handlers[type] ??= []).push(fn); }
  emit(type, target = this) { for (const fn of this.handlers[type] || []) fn({ target, type }); }
  setAttribute(key, value) { this.attributes[key] = value; }
  setCustomValidity(value) { this.validationMessage = value; }
  checkValidity() { return !this.validationMessage; }
  reportValidity() { return this.checkValidity(); }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  focus() {}
  scrollIntoView() {}
  get valueAsNumber() { return Number(this.value); }
}
function dom() {
  const elements = new Map();
  const el = id => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
  return { el, document: { getElementById: el, querySelectorAll: () => [], querySelector: () => null,
    createElement: () => new Element(), createElementNS: () => new Element(),
    createDocumentFragment: () => new Element(), createTextNode: t => t, addEventListener() {}, activeElement: null } };
}
function app() {
  const p = P.createProject(), origin = { lat: 46.5, lng: 7 };
  p.fields = [P.createField(origin, 0), P.createField(G.offset(origin, 100, 0), 1)];
  p.fields.forEach(f => Object.assign(f, { inclinationDeg: 30, heightM: 5, terrainAltitudeM: 500 }));
  p.observers = [P.createObserver(G.offset(origin, 0, 50), 0)];
  const d = dom(); let controller;
  const editor = new Proxy({ reflectionLayer: { clearLayers() {} }, map: { invalidateSize() {}, setView() {} },
    getView: () => p.map }, { get: (o, k) => k in o ? o[k] : () => {} });
  const sandbox = { Intl, TextEncoder, Date, document: d.document,
    localStorage: { getItem: () => JSON.stringify(p), setItem() {} },
    setTimeout: () => 1, clearTimeout() {}, ResizeObserver: class { observe() {} },
    SolarProject: P, SolarGeometry: G, SolarSun: require('../js/solar/sun'), SolarReflection: require('../js/solar/reflection'), SolarFacade: require('../js/solar/facade'),
    SolarTerrain: { ...T, createService: () => () => {}, createController: config => {
      controller = config; return { sync() {}, pause() {}, resume() {}, cancelAll() {}, status() {}, resumeAll() {} };
    } }, SolarAnnualUI: class { sync() {} invalidate() {} }, SolarMapEditor: function() { return editor; }, addEventListener() {} };
  sandbox.window = sandbox;
  sandbox.L={layerGroup:()=>({addTo(){return this},clearLayers(){}})};
  vm.runInNewContext(source('building-ui.js'),sandbox);
  vm.runInNewContext(source('relief-ui.js'),sandbox);
  vm.runInNewContext(source('app.js'), sandbox);
  return { ...d, controller, p };
}
test('une altitude reçue conserve la saisie refusée, sa validité et son message', () => {
  const h = app(), input = h.el('field-width');
  input.name = 'widthM'; input.value = '200'; h.document.activeElement = input;
  h.el('field-form').emit('input', input);
  const message = input.validationMessage;
  assert.match(message, /Intersection/);
  const o = h.p.observers[0];
  h.controller.apply('observer', o.id, o.center, { heightM: 500, retrievedAt: new Date().toISOString() });
  assert.equal(input.value, '200');
  assert.equal(h.controller.getProject().fields[0].widthM, 20);
  assert.equal(input.validationMessage, message);
  assert.equal(h.el('field-error').hidden, false);
  input.value = '25'; h.el('field-form').emit('input', input);
  assert.equal(input.checkValidity(), true);
  assert.equal(h.controller.getProject().fields[0].widthM, 25);
  assert.equal(h.el('field-error').hidden, true);
});
test('une altitude reçue conserve aussi une erreur du formulaire observateur', () => {
  const h = app(), input = h.el('observer-name');
  input.name = 'name'; input.value = ' '; h.document.activeElement = input;
  h.el('observer-form').emit('input', input);
  const o = h.p.observers[0];
  h.controller.apply('observer', o.id, o.center, { heightM: 500, retrievedAt: new Date().toISOString() });
  assert.equal(input.checkValidity(), false);
  assert.equal(h.el('observer-error').hidden, false);
  assert.equal(input.value, ' ');
});
test('navigation : calcul arrêté, interface relançable et résultat terminé conservé', () => {
  const d = dom(), hooks = {}; let cancelled = 0;
  const p = P.createProject(); p.fields = [{}]; p.observers = [{}];
  const sandbox = { document: d.document, SolarAnnualRunner: () => ({ cancel() { cancelled++; } }),
    window: { addEventListener(type, fn) { hooks[type] = fn; } } };
  vm.runInNewContext(source('annual-ui.js'), sandbox);
  const ui = new sandbox.window.SolarAnnualUI({ getProject: () => p });
  ui.running = true; ui.sync(p);
  hooks.pagehide({ persisted: true }); hooks.pageshow({ persisted: true });
  assert.equal(cancelled, 1);
  assert.equal(ui.running, false);
  assert.equal(d.el('annual-start').disabled, false);
  assert.equal(d.el('annual-progress-wrap').hidden, true);
  assert.equal(d.el('annual-panel').attributes['aria-busy'], 'false');
  assert.match(d.el('annual-status').textContent, /interrompu/);
  const result = {}; ui.result = result;
  hooks.pagehide({ persisted: true }); hooks.pageshow({ persisted: true });
  assert.equal(ui.result, result);
});
