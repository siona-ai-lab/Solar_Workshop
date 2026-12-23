/* Diagramme polaire des directions des reflets d'un champ, sans observateur.
 * Trace la direction du reflet central au fil de l'année, vue du centre du
 * champ (nord en haut, zénith au centre), comme le diagramme des directions de
 * Blendtool. Chaque observateur y est placé et classé avec le même test prudent
 * que la carte des zones : sans masques, sans durées, sans double éblouissement.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sun.js'), require('./reflection.js'), require('./zones.js'));
  else root.SolarDirections = factory(root.SolarSun, root.SolarReflection, root.SolarZones);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Sun, Reflection, Zones) {
  'use strict';
  const D = Math.PI / 180, DAY = 86400000;
  const TRACE_MS = 300000;   // 5 min : le reflet avance d'environ 1,25°
  const DAY_STEP = 3;        // une trajectoire tous les 3 jours forme la bande annuelle

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const reflect = (s, n) => { const k = 2 * dot(n, s); return [k * n[0] - s[0], k * n[1] - s[1], k * n[2] - s[2]]; };
  const angles = v => [((Math.atan2(v[0], v[1]) / D) % 360 + 360) % 360, Math.asin(Math.max(-1, Math.min(1, v[2]))) / D];

  // Une journée solaire, de minuit à minuit au méridien du champ.
  function trace(field, normal, year, month, day) {
    const start = Date.UTC(year, month, day) - field.center.lng * 240000;
    const segments = [];
    let current = null;
    for (let t = start; t <= start + DAY; t += TRACE_MS) {
      const sun = Sun.position(t, field.center);
      const lit = sun.elevationDeg > -sun.radiusDeg && dot(normal, sun.vector) > -Math.sin(sun.radiusDeg * D);
      if (!lit) { current = null; continue; }
      if (!current) segments.push(current = []);
      current.push(angles(reflect(sun.vector, normal)));
    }
    return segments;
  }

  function observerState(field, panel, observer, map, extent) {
    const base = { id: observer.id, name: observer.name };
    const pair = Reflection.preparePair(field, observer, panel);
    if (pair.status === 'incomplete') return { ...base, state: 'incomplete' };
    const target = Reflection.local(field.center, observer.center,
      (observer.terrainAltitudeM ?? 0) + (observer.heightM ?? 0) - field.terrainAltitudeM - field.heightM);
    const distance = Math.hypot(...target), unit = target.map(v => v / distance);
    const [az, el] = angles(unit);
    const placed = { ...base, azimuthDeg: az, elevationDeg: el, distanceM: distance };
    if (pair.status === 'unsupported') return { ...placed, state: 'far' };
    if (pair.behindFacade) return { ...placed, state: 'facade' };
    if (pair.status === 'clear') return { ...placed, state: 'behind' };
    if (pair.status) return { ...placed, state: 'possible' };
    if (distance <= extent) return { ...placed, state: 'possible' };
    // Même test que la carte des zones : un Soleil de l'année assez proche
    // de la direction qui renverrait le reflet vers l'observateur ?
    const limit = field.beamSpreadDeg / 2 + map.radiusDeg + Math.asin(extent / distance) / D + Zones.MARGIN_DEG;
    const possible = limit > Zones.MAX_SEARCH_DEG || Zones.reaches(map, reflect(unit, panel.normal), limit);
    return { ...placed, state: possible ? 'possible' : 'clear' };
  }

  function compute(project, fieldId) {
    const field = project.fields.find(f => f.id === fieldId);
    if (!field) return { error: 'missing' };
    let panel;
    try { panel = Reflection.surface(field); } catch { return { error: 'incomplete' }; }
    const year = project.simulation?.annualYear ?? new Date().getUTCFullYear();
    const map = Zones.sky(year, field.center);
    const extent = Math.max(...panel.corners.map(p => Math.hypot(...p)));
    const band = [];
    for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += DAY_STEP * DAY) {
      const date = new Date(t);
      band.push(...trace(field, panel.normal, year, date.getUTCMonth(), date.getUTCDate()));
    }
    const keys = [['winter', 11], ['equinox', 2], ['summer', 5]].map(([kind, month]) =>
      ({ kind, segments: trace(field, panel.normal, year, month, 21) }));
    const observers = (project.observers || []).map(o => observerState(field, panel, o, map, extent));
    const elevations = [...band.flat(), ...keys.flatMap(k => k.segments.flat())].map(p => p[1])
      .concat(observers.filter(o => o.state !== 'incomplete' && o.state !== 'far').map(o => o.elevationDeg));
    const lowest = Math.min(...elevations);
    const minElevationDeg = Math.max(-90, Math.min(-15, Math.floor(lowest / 15) * 15));
    return { fieldId, year, band, keys, observers, minElevationDeg,
      halfAngleDeg: field.beamSpreadDeg / 2 + map.radiusDeg, extentM: extent };
  }

  return Object.freeze({ compute });
});
