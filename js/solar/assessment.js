/* Decision summary. Derived from annual intervals; does not alter the physics.
 * References, multi-field conventions and boundary choices: docs/06-tableau-decision.md.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./reflection.js'));
  else root.SolarAssessment = factory(root.SolarReflection);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Reflection) {
  'use strict';
  const translate = globalThis.SolarI18n?.t || ((key) => key);
  const VERSION = 'decision-1.5';
  const REFERENCES = Object.freeze({ surfaceM2: 10, distanceM: 100, ratio: 1 / 8, angleDeg: 6.5,
    annualLowHours: 20, annualMaxHours: 60, mediumMaxDays: 60, longMaxDays: 20, maxDailyMinutes: 120 });
  const finite = (n) => typeof n === 'number' && Number.isFinite(n);
  const nonnegative = (n) => finite(n) && n >= 0;
  const location = (p) => p && finite(p.lat) && finite(p.lng);
  function geometry(fields, observer) {
    const perField = fields.map((field) => {
      let surfaceM2 = null, diagonalM = null, distanceM = null, ratio = null, angleDeg = null;
      if (field.geometryConfirmed && finite(field.inclinationDeg) && field.inclinationDeg >= 0 && field.inclinationDeg <= 85 &&
          finite(field.widthM) && field.widthM > 0 && finite(field.lengthM) && field.lengthM > 0) {
        const slopeLengthM = field.lengthM / Math.cos(field.inclinationDeg * Math.PI / 180);
        surfaceM2 = field.widthM * slopeLengthM;
        diagonalM = Math.hypot(field.widthM, slopeLengthM);
      }
      if (location(field.center) && location(observer.center) &&
          [field.terrainAltitudeM, field.heightM, observer.terrainAltitudeM, observer.heightM].every(finite)) {
        distanceM = Math.hypot(...Reflection.local(field.center, observer.center,
          observer.terrainAltitudeM + observer.heightM - field.terrainAltitudeM - field.heightM));
      }
      if (diagonalM !== null && distanceM !== null && distanceM > 1e-6) {
        ratio = diagonalM / distanceM;
        angleDeg = 2 * Math.atan(ratio / 2) * 180 / Math.PI;
      }
      return { fieldId: field.id, surfaceM2, diagonalM, distanceM, ratio, angleDeg };
    });
    // Do not silently aggregate just the known fields: extrema would look definitive.
    const combine = (key, fn) => perField.length && perField.every((p) => finite(p[key])) ? fn(perField.map((p) => p[key])) : null;
    const surfaceM2 = combine('surfaceM2', (values) => values.reduce((a, b) => a + b, 0));
    const distanceM = combine('distanceM', (values) => Math.min(...values));
    const ratio = combine('ratio', (values) => Math.max(...values));
    const angleDeg = combine('angleDeg', (values) => Math.max(...values));
    return { surfaceM2, distanceM, ratio, angleDeg, perField,
      complete: [surfaceM2, distanceM, ratio, angleDeg].every(finite),
      attention: { surfaceM2: finite(surfaceM2) && surfaceM2 >= REFERENCES.surfaceM2,
        distanceM: finite(distanceM) && distanceM <= REFERENCES.distanceM,
        ratio: finite(ratio) && ratio >= REFERENCES.ratio,
        angleDeg: finite(angleDeg) && angleDeg >= REFERENCES.angleDeg } };
  }
  function timing(observerResult, pairsEvaluated = true) {
    const o = observerResult;
    const valid = o && Array.isArray(o.days) && o.days.length > 0 && nonnegative(o.lowerBoundMinutes) && nonnegative(o.unknownMinutes) &&
      o.days.every((d) => nonnegative(d.potentialMinutes) && nonnegative(d.unknownMinutes));
    if (!valid) return { valid: false, complete: false, hours: null, unknownHours: null, upperHours: null,
      counts: [null, null, null], countRanges: [null, null, null], maxDailyMinutes: null, upperDailyMinutes: null, doubleHours: null };
    const counts = [0, 0, 0];
    const countRanges = Array.from({ length: 3 }, () => ({ min: 0, max: 0 }));
    let maxDailyMinutes = 0, upperDailyMinutes = 0, dailyUnknown = 0, dailyDetected = 0;
    for (const d of o.days) {
      const lower = d.potentialMinutes;
      const upper = lower + d.unknownMinutes;
      if (lower > 0 && lower < 30) counts[0]++;
      else if (lower >= 30 && lower <= 60) counts[1]++;
      else if (lower > 60) counts[2]++;
      if (lower > 0 && upper < 30) countRanges[0].min++;
      if (upper > 0 && lower < 30) countRanges[0].max++;
      if (lower >= 30 && upper <= 60) countRanges[1].min++;
      if (upper >= 30 && lower <= 60) countRanges[1].max++;
      if (lower > 60) countRanges[2].min++;
      if (upper > 60) countRanges[2].max++;
      maxDailyMinutes = Math.max(maxDailyMinutes, lower);
      upperDailyMinutes = Math.max(upperDailyMinutes, upper);
      dailyUnknown += d.unknownMinutes;
      dailyDetected += lower;
    }
    // Daily values and the yearly union may differ by a floating-point roundoff.
    const bounded = pairsEvaluated && Math.abs(dailyDetected - o.lowerBoundMinutes) < 1e-6 &&
      Math.abs(dailyUnknown - o.unknownMinutes) < 1e-6 && (o.complete === true || o.unknownMinutes > 0);
    const complete = o.complete === true && o.unknownMinutes === 0 && dailyUnknown === 0;
    return { valid: true, complete, bounded, counts, countRanges, guaranteedMediumDays: countRanges[1].min,
      hours: o.lowerBoundMinutes / 60, unknownHours: o.unknownMinutes / 60,
      upperHours: bounded ? (o.lowerBoundMinutes + o.unknownMinutes) / 60 : null,
      maxDailyMinutes, upperDailyMinutes: bounded ? upperDailyMinutes : null,
      // Shown for transparency only: double glare never enters the risk indicator.
      doubleHours: nonnegative(o.doubleMinutes) ? o.doubleMinutes / 60 : null };
  }
  function risk(time, geometryComplete = true) {
    if (!time.valid) return { level: 'indeterminate', label: translate('À compléter'), reasons: [translate('Durées annuelles indisponibles.')] };
    const reasons = [];
    if (time.hours > REFERENCES.annualMaxHours) reasons.push(translate('Plus de 60 heures de réflexion détectées sur l’année.'));
    if (time.counts[2] > REFERENCES.longMaxDays) reasons.push(translate('Plus de 20 jours avec plus de 60 minutes détectées.'));
    if (time.maxDailyMinutes > REFERENCES.maxDailyMinutes) reasons.push(translate('Plus de 120 minutes détectées en une journée (repère Swissolar).'));
    if (time.guaranteedMediumDays > REFERENCES.mediumMaxDays) reasons.push(translate('Plus de 60 jours établis dans la classe 30–60 minutes.'));
    if (reasons.length) return { level: 'critical', label: translate('Critique'), reasons };
    if (!geometryComplete || !time.bounded) return { level: 'indeterminate', label: translate('À compléter'), reasons: [
      translate(geometryComplete ? 'La borne prudente ne peut pas être établie.' : 'Des données géométriques restent indisponibles.')
    ] };
    if (time.upperHours > REFERENCES.annualMaxHours) reasons.push(translate('Le scénario prudent peut dépasser 60 heures sur l’année.'));
    if (time.countRanges[2].max > REFERENCES.longMaxDays) reasons.push(translate('Plus de 20 jours pourraient dépasser 60 minutes.'));
    if (time.upperDailyMinutes > REFERENCES.maxDailyMinutes) reasons.push(translate('Une journée pourrait dépasser 120 minutes.'));
    // This bin is not monotone. Some days can enter it with only part of their unknown time.
    if (time.countRanges[1].max > REFERENCES.mediumMaxDays) reasons.push(translate('Plus de 60 jours pourraient appartenir à la classe 30–60 minutes.'));
    if (reasons.length) return { level: 'critical', label: translate('Critique'), reasons };
    if (time.hours < REFERENCES.annualLowHours && time.upperHours >= REFERENCES.annualLowHours) {
      return { level: 'moderate', label: translate('Peu critique'),
        reasons: [translate('L’incertitude peut faire atteindre le repère de 20 heures annuelles.')] };
    }
    if (time.hours >= REFERENCES.annualLowHours) return { level: 'moderate', label: translate('Peu critique'),
      reasons: [translate('Entre 20 et 60 heures par an, sans dépassement des autres repères temporels.')] };
    return { level: 'low', label: translate('Non critique'), reasons: [translate(time.complete
      ? 'Moins de 20 heures par an, sans dépassement des autres repères temporels.'
      : 'Les repères du classement non critique sont respectés même dans le scénario prudent.')] };
  }
  function summarize(project, result) {
    return { version: VERSION, year: result.year, engine: result.version, doubleGlareDeg: result.doubleGlareDeg ?? 20, buildingMask:result.buildingMask,reliefMask:result.reliefMask,reliefRangeKm:result.reliefRangeKm,
      rows: project.observers.map((observer) => {
        const shape = geometry(project.fields, observer);
        const pairs = result.pairs.filter((p) => p.observerId === observer.id);
        // A skipped pair is marked unknown for the whole year by the annual engine.
        const skipped = pairs.some(p => p.issue && p.unknown.some(span =>
          span.startMs === result.startMs && span.endMs === result.endMs));
        const time = timing(result.observers.find((o) => o.observerId === observer.id), !skipped);
        return { observerId: observer.id, name: observer.name, facadeAzimuthDeg: observer.facadeAzimuthDeg ?? null, geometry: shape, timing: time,
          risk: risk(time, shape.complete), partial: !time.complete || !shape.complete,
          // Every open hour is bounded, so the indicator already covers the worst case.
          uncertaintyIncluded: !time.complete && time.bounded === true && shape.complete,
          issues: pairs.filter((p) => p.issue)
            .map((p) => (project.fields.find((f) => f.id === p.fieldId)?.name || p.fieldId) + translate(' : ') + translate(p.issue)) };
      }) };
  }
  function csv(summary) {
    const cell = (value) => {
      let text = String(value ?? '');
      if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const numeric = (n, digits) => finite(n) ? n.toFixed(digits) : '';
    const rows = [['annee', 'observateur_id', 'observateur', 'surface_totale_m2', 'distance_min_m', 'rapport_max', 'angle_max_deg',
      'jours_detectes_moins_30_min', 'jours_detectes_30_a_60_min_inclus', 'jours_detectes_plus_60_min', 'duree_detectee_h',
      'indicateur', 'bilan_partiel', 'duree_indeterminee_h', 'motifs', 'moteur', 'synthese', 'duree_max_prudente_h', 'jour_max_prudent_min',
      'jours_moins_30_min_min', 'jours_moins_30_min_max', 'jours_30_a_60_min_min', 'jours_30_a_60_min_max',
      'jours_plus_60_min_min', 'jours_plus_60_min_max', 'double_eblouissement_exclu_h', 'angle_double_eblouissement_deg']];
    for (const row of summary.rows) rows.push([summary.year, row.observerId, row.name,
      numeric(row.geometry.surfaceM2, 2), numeric(row.geometry.distanceM, 2), numeric(row.geometry.ratio, 4), numeric(row.geometry.angleDeg, 2),
      ...row.timing.counts, numeric(row.timing.hours, 6), row.risk.label, row.partial, numeric(row.timing.unknownHours, 6),
      [...row.risk.reasons, ...row.issues].join(' '), summary.engine, summary.version, numeric(row.timing.upperHours, 6), numeric(row.timing.upperDailyMinutes, 4),
      ...row.timing.countRanges.flatMap(range => row.timing.bounded && range ? [range.min, range.max] : ['', '']),
      numeric(row.timing.doubleHours, 6), summary.doubleGlareDeg]);
    if (summary.rows.some((row) => finite(row.facadeAzimuthDeg))) {
      rows.forEach((row, i) => row.push(i ? summary.rows[i - 1].facadeAzimuthDeg ?? '' : 'orientation_facade_deg'));
    }
    if(summary.buildingMask) rows.forEach((row,i)=>row.push(i ? true : 'masque_batiments_3d'));
    if(summary.reliefMask) rows.forEach((row,i)=>row.push(...(i ? [summary.reliefMask,summary.reliefRangeKm] : ['edition_relief','horizon_relief_km'])));
    rows[0] = rows[0].map((header) => translate(header));
    return '\uFEFF' + rows.map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';
  }
  return Object.freeze({ VERSION, REFERENCES, geometry, timing, risk, summarize, csv });
});
