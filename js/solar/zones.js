/* Zones de reflets possibles sur la carte, sans observateur.
 * Repérage prudent comme le diagramme des directions de Blendtool, mais pour
 * tous les champs à la fois : une case est orange si au moins un champ peut y
 * renvoyer le Soleil pendant l'année, verte sinon. Ni durées, ni masques, ni
 * double éblouissement : ces points restent au calcul par observateur.
 * Toute la case est testée, pas son centre : elle n'est verte que si aucun
 * point de la case, à toute altitude possible du sol, ne peut être atteint.
 * Sans relief, le sol est plat à l'altitude du terrain de chaque champ.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sun.js'), require('./reflection.js'), require('./relief.js'));
  else root.SolarZones = factory(root.SolarSun, root.SolarReflection, root.SolarRelief);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Sun, Reflection, Relief) {
  'use strict';
  const D = Math.PI / 180;
  const RANGE_M = 2000;          // même domaine que le moteur
  const MAX_CELLS = 400;          // cases par côté au plus
  const SAMPLE_MS = 120000;       // le Soleil parcourt au plus 0,5° en 2 min
  const BIN = 0.5, EL_MIN = -1, AZ_BINS = 720, EL_BINS = 184;
  // Demi-pas d'échantillonnage (0,25°) + demi-diagonale d'une case du ciel (0,36°).
  const MARGIN_DEG = 0.65;
  // Au-delà, l'observateur est presque contre le champ : orange par prudence.
  const MAX_SEARCH_DEG = 25;
  const OUTSIDE = 0, CLEAR = 1, POSSIBLE = 2;
  const EARTH_RADIUS = 6371000;

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const direction = (az, el) => [Math.cos(el) * Math.sin(az), Math.cos(el) * Math.cos(az), Math.sin(el)];
  let centres;
  function binCentres() {
    if (centres) return centres;
    centres = new Float64Array(AZ_BINS * EL_BINS * 3);
    for (let j = 0; j < EL_BINS; j++) for (let i = 0; i < AZ_BINS; i++) {
      const v = direction((i + 0.5) * BIN * D, (EL_MIN + (j + 0.5) * BIN) * D);
      centres.set(v, (j * AZ_BINS + i) * 3);
    }
    return centres;
  }

  // Toutes les directions du Soleil visibles dans l'année, en cases de 0,5°.
  // Sur 2 km, la direction du Soleil varie de moins de 0,02° : un seul ciel
  // calculé au centre du projet sert à tous les champs.
  function sky(year, location) {
    const bitmap = new Uint8Array(AZ_BINS * EL_BINS);
    let radius = 0;
    const start = Date.UTC(year, 0, 1), end = Date.UTC(year + 1, 0, 1);
    for (let t = start + SAMPLE_MS / 2; t < end; t += SAMPLE_MS) {
      const sun = Sun.position(t, location);
      if (sun.elevationDeg <= -sun.radiusDeg) continue;
      radius = Math.max(radius, sun.radiusDeg);
      const i = Math.floor(((sun.azimuthDeg % 360) + 360) % 360 / BIN) % AZ_BINS;
      const j = Math.min(EL_BINS - 1, Math.max(0, Math.floor((sun.elevationDeg - EL_MIN) / BIN)));
      bitmap[j * AZ_BINS + i] = 1;
    }
    return { bitmap, radiusDeg: radius };
  }

  // Un Soleil dans la case du ciel à moins de limitDeg de la direction voulue ?
  function reaches(map, wanted, limitDeg) {
    const el = Math.asin(Math.max(-1, Math.min(1, wanted[2]))) / D;
    if (el + limitDeg < EL_MIN) return false;
    const az = ((Math.atan2(wanted[0], wanted[1]) / D) % 360 + 360) % 360;
    const j0 = Math.max(0, Math.floor((el - limitDeg - EL_MIN) / BIN));
    const j1 = Math.min(EL_BINS - 1, Math.floor((el + limitDeg - EL_MIN) / BIN));
    const cosine = Math.cos(limitDeg * D), c = binCentres();
    for (let j = j0; j <= j1; j++) {
      const rowEl = Math.abs(EL_MIN + (j + 0.5) * BIN) + BIN;
      const half = rowEl >= 89 ? 180 : Math.min(180, limitDeg / Math.cos(rowEl * D) + BIN);
      const span = Math.ceil(half / BIN), centre = Math.floor(az / BIN);
      for (let k = -span; k <= span; k++) {
        const i = ((centre + k) % AZ_BINS + AZ_BINS) % AZ_BINS, index = j * AZ_BINS + i;
        if (!map.bitmap[index]) continue;
        const o = index * 3;
        if (c[o] * wanted[0] + c[o + 1] * wanted[1] + c[o + 2] * wanted[2] >= cosine) return true;
      }
    }
    return false;
  }

  function compute(project, options = {}) {
    const heightM = options.heightM ?? 1.5;
    const year = project.simulation?.annualYear ?? new Date().getUTCFullYear();
    const reliefData = project.simulation?.relief ? options.relief : null;
    const fields = [], skipped = [];
    for (const field of project.fields) {
      try {
        const panel = Reflection.surface(field);
        const terrain = reliefData && Relief ? Relief.prepare(field, reliefData, panel) : null;
        fields.push({ field, panel, terrain, base: field.terrainAltitudeM + field.heightM,
          extent: Math.max(...panel.corners.map(p => Math.hypot(...p))) });
      } catch { skipped.push(field.id); }
    }
    if (!fields.length) return { skipped, nx: 0, ny: 0, cells: new Uint8Array(0) };
    const lat = fields.reduce((s, f) => s + f.field.center.lat, 0) / fields.length;
    const lng = fields.reduce((s, f) => s + f.field.center.lng, 0) / fields.length;
    const origin = { lat, lng };
    for (const f of fields) f.offset = Reflection.local(origin, f.field.center, 0);
    const xs = fields.map(f => f.offset[0]), ys = fields.map(f => f.offset[1]);
    const west = Math.min(...xs) - RANGE_M, east = Math.max(...xs) + RANGE_M;
    const south = Math.min(...ys) - RANGE_M, north = Math.max(...ys) + RANGE_M;
    const cellM = Math.max(10, (east - west) / MAX_CELLS, (north - south) / MAX_CELLS);
    const nx = Math.ceil((east - west) / cellM), ny = Math.ceil((north - south) / cellM);
    const map = sky(year, origin);
    const cells = new Uint8Array(nx * ny), half = cellM / 2;
    let flatCells = 0;
    for (let row = 0; row < ny; row++) {
      const y = north - (row + 0.5) * cellM;
      for (let col = 0; col < nx; col++) {
        const x = west + (col + 0.5) * cellM;
        let state = OUTSIDE, flat = false;
        for (const f of fields) {
          const dx = x - f.offset[0], dy = y - f.offset[1], horizontal = Math.hypot(dx, dy);
          if (horizontal > RANGE_M) continue;
          state = Math.max(state, CLEAR);
          // Altitude des yeux par rapport au centre du champ, sur toute la case.
          const ground = f.terrain && Relief.groundRange(f.terrain, dx - half, dy - half, dx + half, dy + half);
          if (f.terrain && !ground) flat = true;
          const [low, high] = ground || [f.field.terrainAltitudeM, f.field.terrainAltitudeM];
          const drop = (horizontal + half * Math.SQRT2) ** 2 / (2 * EARTH_RADIUS);
          const zLow = low + heightM - f.base - drop, zHigh = high + heightM - f.base;
          const c = [dx, dy, (zLow + zHigh) / 2], halfZ = (zHigh - zLow) / 2;
          const n = f.panel.normal;
          // Derrière la face seulement si toute la boîte de la case l'est.
          if (dot(c, n) + half * (Math.abs(n[0]) + Math.abs(n[1])) + halfZ * Math.abs(n[2]) <= 0) continue;
          // Tout point de la case est à moins de r du centre de la boîte : les
          // directions vues du champ restent à moins de asin((étendue + r) / d).
          const r = Math.hypot(half, half, halfZ), distance = Math.hypot(...c);
          if (distance <= f.extent + r) { state = POSSIBLE; break; }
          const unit = c.map(v => v / distance);
          // Direction du Soleil qui enverrait le reflet vers la case.
          const k = 2 * dot(n, unit), wanted = [k * n[0] - unit[0], k * n[1] - unit[1], k * n[2] - unit[2]];
          const limit = f.field.beamSpreadDeg / 2 + map.radiusDeg + Math.asin((f.extent + r) / distance) / D + MARGIN_DEG;
          if (limit > MAX_SEARCH_DEG || reaches(map, wanted, limit)) { state = POSSIBLE; break; }
        }
        if (flat && state !== OUTSIDE) flatCells++;
        cells[row * nx + col] = state;
      }
    }
    return { origin, west, south, north, cellM, nx, ny, cells, heightM, year, skipped, relief: !!reliefData, flatCells };
  }

  return Object.freeze({ OUTSIDE, CLEAR, POSSIBLE, MARGIN_DEG, MAX_SEARCH_DEG, compute, sky, reaches });
});
