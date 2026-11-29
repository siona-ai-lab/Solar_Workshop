/* Public swisstopo terrain heights. No optical calculations or Leaflet dependency.
 * Projection formulas and service contract: docs/07-altitudes-terrain.md. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolarTerrain = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const API = 'https://api3.geo.admin.ch/rest/services/';
  const COUNTRY_LAYER = 'ch.swisstopo.swissboundaries3d-land-flaeche.fill';
  const samePosition = (a, b) => Boolean(a && b && a.lat === b.lat && a.lng === b.lng);
  const items = (project, kind) => kind === 'field' ? project.fields : project.observers;
  function lv95(position) {
    if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lng)) throw new Error('Coordonnées invalides.');
    // Swisstopo's approximate WGS84 -> LV95 polynomials (metre-level, not surveying).
    const p = (position.lat * 3600 - 169028.66) / 10000;
    const l = (position.lng * 3600 - 26782.5) / 10000;
    return {
      easting: 2600072.37 + 211455.93*l - 10938.51*l*p - 0.36*l*p*p - 44.54*l*l*l,
      northing: 1200147.07 + 308807.95*p + 3745.25*l*l + 76.63*p*p - 194.56*l*l*p + 119.79*p*p*p
    };
  }
  function outside() {
    const error = new Error('Altitude automatique disponible sur le territoire suisse. Saisissez une altitude LN02 vérifiée.');
    error.code = 'outside'; return error;
  }
  function parseHeight(data) {
    const raw = data && !data.error && data.height;
    if (!(typeof raw === 'number' || typeof raw === 'string' && /^-?\d+(?:\.\d+)?$/.test(raw))) throw new Error('Réponse altimétrique invalide.');
    const heightM = Number(raw);
    if (!Number.isFinite(heightM) || heightM < -500 || heightM > 9000) throw new Error('Altitude reçue hors limites.');
    return heightM;
  }
  function createService({ fetch: request = globalThis.fetch, timeoutMs = 12000, now = () => Date.now(),
    setTimeout: later = globalThis.setTimeout, clearTimeout: clear = globalThis.clearTimeout } = {}) {
    const cache = new Map();
    return async function lookup(position, { signal } = {}) {
      if (signal?.aborted) throw new DOMException('Requête annulée.', 'AbortError');
      const point = lv95(position), key = JSON.stringify(position);
      // Fast rejection only. The authoritative country check below handles the border.
      if (position.lat < 45.7 || position.lat > 47.9 || position.lng < 5.8 || position.lng > 10.7) throw outside();
      const saved = cache.get(key);
      if (saved && now() - saved.stamp < 86400000) return { ...saved.result };
      const controller = new AbortController();
      let timedOut = false;
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      const timer = later(() => { timedOut = true; controller.abort(); }, timeoutMs);
      async function json(url) {
        if (controller.signal.aborted) throw new DOMException('Requête annulée.', 'AbortError');
        const response = await request(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!response.ok) {
          const error = new Error('Service swisstopo indisponible (HTTP ' + response.status + ').');
          error.httpStatus = response.status;
          throw error;
        }
        return response.json();
      }
      try {
        // The height service also serves foreign models whose height datum can differ.
        // Do not silently label those heights LN02.
        const e = point.easting, n = point.northing;
        const countryParams = new URLSearchParams({ geometry: e + ',' + n, geometryType: 'esriGeometryPoint', sr: '2056',
          layers: 'all:' + COUNTRY_LAYER, tolerance: '0', mapExtent: [e-10,n-10,e+10,n+10].join(','),
          imageDisplay: '100,100,96', returnGeometry: 'false' });
        const country = await json(API + 'api/MapServer/identify?' + countryParams);
        if (!country || country.error || !Array.isArray(country.results)) throw new Error('Réponse de couverture géographique invalide.');
        if (!country.results.every((r) => r && r.layerBodId === COUNTRY_LAYER && typeof r.featureId === 'string' && r.featureId.trim())) throw new Error('Réponse de couverture géographique invalide.');
        if (!country.results.some((r) => r.featureId === 'CH')) throw outside();
        const params = new URLSearchParams({ easting: String(e), northing: String(n), sr: '2056' });
        const heightM = parseHeight(await json(API + 'height?' + params));
        if (controller.signal.aborted) throw new DOMException('Requête annulée.', 'AbortError');
        const result = { heightM, retrievedAt: new Date(now()).toISOString() };
        if (cache.size >= 600) cache.delete(cache.keys().next().value);
        cache.set(key, { stamp: now(), result });
        return { ...result };
      } catch (error) {
        if (timedOut) throw new Error('Le service swisstopo ne répond pas. Réessayez ou saisissez l’altitude.');
        if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('Altitude indisponible. Vérifiez votre connexion ou saisissez une altitude.');
        throw error;
      } finally {
        clear(timer); signal?.removeEventListener('abort', abort);
      }
    };
  }
  // Used before model validation so a moved point never retains its previous height.
  function prepareChange(previous, draft) {
    for (const kind of ['field', 'observer']) for (const item of items(draft, kind)) {
      const before = items(previous, kind).find((o) => o.id === item.id);
      if (before && !samePosition(before.center, item.center)) {
        item.terrainAltitudeM = null; item.terrainAltitudeInfo = null;
      }
    }
  }
  function createController({ lookup, getProject, apply, onState = () => {}, delayMs = 350, maxConcurrent = 3,
    setTimeout: later = globalThis.setTimeout, clearTimeout: clear = globalThis.clearTimeout }) {
    const jobs = new Map(); let active = 0, suspended = false;
    const id = (kind, objectId) => kind + ':' + objectId;
    const key = (project, object) => JSON.stringify([project.id, object.id, object.center.lat, object.center.lng]);
    const find = (kind, objectId) => items(getProject(), kind).find((o) => o.id === objectId);
    function cancel(job) { clear(job.timer); job.controller?.abort(); jobs.delete(job.id); }
    function current(job) {
      const object = find(job.kind, job.objectId);
      return jobs.get(job.id) === job && object && key(getProject(), object) === job.key &&
        object.terrainAltitudeM === null && !object.terrainAltitudeInfo;
    }
    function pump() {
      if (suspended) return;
      for (const job of jobs.values()) {
        if (active >= maxConcurrent) break;
        if (job.state !== 'queued' || !job.ready || !current(job)) continue;
        job.state = 'loading'; job.controller = new AbortController(); active++; onState();
        Promise.resolve().then(() => lookup(job.position, { signal: job.controller.signal })).then((result) => {
          if (!current(job)) return;
          if (!apply(job.kind, job.objectId, job.position, result)) throw new Error('Altitude non appliquée. Réessayez.');
          if (jobs.get(job.id) === job) jobs.delete(job.id);
        }).catch((error) => {
          if (!current(job)) return;
          job.state = error.code === 'outside' ? 'outside' : 'error'; job.message = error.message; job.httpStatus = error.httpStatus;
        }).finally(() => { active--; onState(); pump(); });
      }
    }
    function sync() {
      const project = getProject(), wanted = new Set();
      for (const kind of ['field', 'observer']) for (const object of items(project, kind)) {
        const identity = id(kind, object.id); wanted.add(identity);
        let job = jobs.get(identity);
        const needs = object.terrainAltitudeM === null && !object.terrainAltitudeInfo;
        if (job && (job.key !== key(project, object) || !needs)) { cancel(job); job = null; }
        if (!needs || job || suspended) continue;
        job = { id: identity, kind, objectId: object.id, key: key(project, object), position: { ...object.center }, state: 'queued', ready: false };
        jobs.set(identity, job);
        job.timer = later(() => { job.ready = true; pump(); }, delayMs);
      }
      for (const job of jobs.values()) if (!wanted.has(job.id)) cancel(job);
      onState();
    }
    function pause(kind, objectId) {
      const identity = id(kind, objectId), old = jobs.get(identity), object = find(kind, objectId);
      if (old) cancel(old);
      if (object) jobs.set(identity, { id: identity, kind, objectId, key: key(getProject(), object), state: 'paused' });
      onState();
    }
    function resume(kind, objectId) {
      const job = jobs.get(id(kind, objectId));
      if (job?.state === 'paused') cancel(job);
      sync();
    }
    function cancelAll() { for (const job of jobs.values()) cancel(job); onState(); }
    return Object.freeze({ sync, pause, resume, cancelAll,
      suspend() { suspended = true; cancelAll(); },
      resumeAll() { suspended = false; sync(); },
      retry(kind, objectId) { const job = jobs.get(id(kind, objectId)); if (job) cancel(job); sync(); },
      status(kind, objectId) { const job = jobs.get(id(kind, objectId)); return job ? { state: job.state, message: job.message || '', httpStatus: job.httpStatus } : null; }
    });
  }
  return Object.freeze({ lv95, samePosition, parseHeight, createService, prepareChange, createController });
});
