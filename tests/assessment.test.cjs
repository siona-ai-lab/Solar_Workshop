const test = require('node:test');
const assert = require('node:assert/strict');
const Assessment = require('../js/solar/assessment');
const Annual = require('../js/solar/annual');

const near = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
const field = (overrides = {}) => ({
  id: 'f', name: 'Champ', center: { lat: 46.2, lng: 7.3 }, geometryConfirmed: true,
  widthM: 3, lengthM: 2, inclinationDeg: 60, azimuthDeg: 180,
  terrainAltitudeM: 400, heightM: 2, beamSpreadDeg: 0, ...overrides
});
const observer = (overrides = {}) => ({
  id: 'o', name: 'Observateur', center: { lat: 46.2, lng: 7.3 },
  terrainAltitudeM: 490, heightM: 12, ...overrides
});
const repeat = (count, minutes) => Array(count).fill(minutes);
function annualObserver(minutes, unknown = [], overrides = {}) {
  const days = minutes.map((potentialMinutes, i) => ({
    date: `jour-${i}`, potentialMinutes, unknownMinutes: unknown[i] ?? 0
  }));
  const unknownMinutes = days.reduce((sum, d) => sum + d.unknownMinutes, 0);
  return {
    observerId: 'o', days,
    lowerBoundMinutes: minutes.reduce((sum, n) => sum + n, 0), unknownMinutes,
    complete: unknownMinutes === 0, ...overrides
  };
}
const timed = (...args) => Assessment.timing(annualObserver(...args));
function parseCSV(text) {
  const rows = [], matches = text.slice(1).matchAll(/"((?:[^"]|"")*)"(;|\r\n|$)/g);
  let row = [];
  for (const match of matches) {
    row.push(match[1].replace(/""/g, '"'));
    if (match[2] !== ';') { rows.push(row); row = []; }
  }
  return rows;
}

test('géométrie : aire et diagonale réelles d’un rectangle incliné, distance verticale 3D', () => {
  const fields = [field()], point = observer();
  const before = structuredClone({ fields, point });
  const shape = Assessment.geometry(fields, point);
  // Projection 3 × 2 m, inclinaison 60° : rectangle réel 3 × 4, diagonale 5 m.
  near(shape.surfaceM2, 12);
  near(shape.perField[0].diagonalM, 5);
  // Altitudes des centres : 402 et 502 m. La distance horizontale seule serait nulle.
  near(shape.distanceM, 100);
  near(shape.ratio, 0.05);
  near(shape.angleDeg, 2 * Math.atan(0.025) * 180 / Math.PI);
  assert.equal(shape.complete, true);
  assert.deepEqual({ fields, point }, before);
});

test('distance 3D : déplacement horizontal et différence d’altitude sont combinés', () => {
  const longitudeRad = 0.001 * Math.PI / 180;
  const radius = 6378137, height = 30;
  const shape = Assessment.geometry([
    field({ center: { lat: 0, lng: 0 }, terrainAltitudeM: 400, heightM: 0 })
  ], observer({ center: { lat: 0, lng: 0.001 }, terrainAltitudeM: 420, heightM: 10 }));
  // Corde à l’équateur entre deux rayons de longueurs R et R + 30 m.
  const expected = Math.hypot((radius + height) * Math.sin(longitudeRad),
    (radius + height) * Math.cos(longitudeRad) - radius);
  near(shape.distanceM, expected);
  assert.ok(shape.distanceM > 111 && shape.distanceM < 116);
});

test('multi-champs : somme des surfaces, distance minimale et rapport maximal de champs distincts', () => {
  const fields = [
    field({ id: 'proche', widthM: 0.3, lengthM: 0.4, inclinationDeg: 0, heightM: 92 }),
    field({ id: 'grand', widthM: 30, lengthM: 40, inclinationDeg: 0, heightM: 2 })
  ];
  const shape = Assessment.geometry(fields, observer());
  near(shape.surfaceM2, 1200.12);
  near(shape.perField[0].distanceM, 10);
  near(shape.perField[1].distanceM, 100);
  near(shape.distanceM, 10);
  near(shape.ratio, 0.5);
  near(shape.angleDeg, 2 * Math.atan(0.25) * 180 / Math.PI);
  assert.notEqual(shape.ratio, shape.perField[1].diagonalM / shape.distanceM);
});

test('attention géométrique : seuil du rapport 1/8, distinct du repère angulaire de 6.5°', () => {
  const point = observer({ terrainAltitudeM: 430 });
  const exact = Assessment.geometry([field()], point);
  near(exact.distanceM, 40);
  near(exact.ratio, 1 / 8);
  assert.equal(Assessment.REFERENCES.ratio, 1 / 8);
  assert.deepEqual(exact.attention, { surfaceM2: true, distanceM: true, ratio: true, angleDeg: true });
  const below = Assessment.geometry([field()], observer({ terrainAltitudeM: 430.01 }));
  assert.equal(below.attention.ratio, false);
  assert.equal(below.attention.angleDeg, true);
});

test('géométrie incomplète : aucun total ou extremum définitif sur les seuls champs connus', () => {
  const unconfirmed = Assessment.geometry([field(), field({ id: 'non-confirme', geometryConfirmed: false })], observer());
  assert.equal(unconfirmed.surfaceM2, null);
  assert.equal(unconfirmed.ratio, null);
  assert.equal(unconfirmed.angleDeg, null);
  assert.equal(unconfirmed.complete, false);
  assert.equal(unconfirmed.attention.surfaceM2, false);
  const missingHeight = Assessment.geometry([field(), field({ id: 'sans-hauteur', heightM: null })], observer());
  near(missingHeight.surfaceM2, 24);
  assert.equal(missingHeight.distanceM, null);
  assert.equal(missingHeight.ratio, null);
  assert.equal(missingHeight.complete, false);
  for (const invalid of [null, NaN, Infinity, '12']) {
    const shape = Assessment.geometry([field()], observer({ heightM: invalid }));
    assert.equal(shape.distanceM, null);
    assert.equal(shape.complete, false);
  }
  assert.equal(Assessment.geometry([], observer()).surfaceM2, null);
  assert.equal(Assessment.geometry([], observer()).complete, false);
});

test('observateur au centre : distance connue nulle mais rapport et angle indisponibles', () => {
  const shape = Assessment.geometry([field()], observer({ terrainAltitudeM: 400, heightM: 2 }));
  assert.equal(shape.distanceM, 0);
  assert.equal(shape.ratio, null);
  assert.equal(shape.angleDeg, null);
  assert.equal(shape.complete, false);
  assert.equal(Assessment.risk(timed([0]), shape.complete).level, 'indeterminate');
});

test('classes journalières : zéro exclu, 30 et 60 inclus, comparaison avant arrondi', () => {
  const input = annualObserver([0, 29.999, 30, 59.999, 60, 60.001, 120, 120.001]);
  input.dailyBins = [999, 999, 999, 999]; // Anciennes classes du moteur : pas le contrat de ce tableau.
  const before = structuredClone(input), time = Assessment.timing(input);
  assert.deepEqual(time.counts, [1, 3, 3]);
  assert.equal(time.guaranteedMediumDays, 3);
  assert.equal(time.maxDailyMinutes, 120.001);
  near(time.hours, input.lowerBoundMinutes / 60);
  assert.equal(time.complete, true);
  assert.deepEqual(input, before);
});

test('durées absentes ou invalides : aucune absence d’éblouissement inventée', () => {
  const invalid = [undefined, {}, annualObserver([]), annualObserver([0], [], { lowerBoundMinutes: null }),
    annualObserver([0], [], { unknownMinutes: -1 }), annualObserver([-1]), annualObserver([NaN]),
    annualObserver([0], [Infinity]), annualObserver([0], ['0'])];
  for (const input of invalid) {
    const time = Assessment.timing(input);
    assert.equal(time.valid, false);
    assert.equal(time.hours, null);
    assert.deepEqual(time.counts, [null, null, null]);
    assert.equal(Assessment.risk(time).level, 'indeterminate');
  }
});

test('risque annuel : limites inclusives 20 et 60 heures et dépassement strict', () => {
  assert.equal(Assessment.risk(timed([0])).level, 'low');
  assert.equal(Assessment.risk(timed([...repeat(19, 60), 59.999])).level, 'low');
  assert.equal(Assessment.risk(timed(repeat(20, 60))).level, 'moderate');
  const sixtyHours = [...repeat(20, 120), ...repeat(20, 60)];
  assert.equal(Assessment.risk(timed(sixtyHours)).level, 'moderate');
  const over = Assessment.risk(timed([...sixtyHours, 0.001]));
  assert.equal(over.level, 'critical');
  assert.ok(over.reasons.some(reason => reason.includes('60 heures')));
});

test('quotas : 60 jours moyens et 20 longs acceptés ; journée de 120 min acceptée', () => {
  assert.equal(Assessment.risk(timed(repeat(60, 30))).level, 'moderate');
  assert.equal(Assessment.risk(timed(repeat(61, 30))).level, 'critical');
  assert.equal(Assessment.risk(timed(repeat(20, 61))).level, 'moderate');
  assert.equal(Assessment.risk(timed(repeat(21, 61))).level, 'critical');
  assert.equal(Assessment.risk(timed([120])).level, 'low');
  const over = Assessment.risk(timed([120.001]));
  assert.equal(over.level, 'critical');
  assert.ok(over.reasons.some(reason => reason.includes('120 minutes') && reason.includes('Swissolar')));
});

test('bilan partiel : stabilité du classement et repère annuel de 20 heures', () => {
  for (const time of [timed([0], [1]), timed([10], [1])]) {
    assert.equal(time.complete, false);
    assert.equal(Assessment.risk(time).level, 'low');
  }
  assert.equal(Assessment.risk(timed(repeat(20, 60), [1])).level, 'moderate');
  assert.equal(Assessment.risk(timed([...repeat(19, 60), 59], [1])).level, 'moderate');
  // Seules les périodes indéterminées font franchir le seuil annuel.
  assert.equal(Assessment.risk(timed(repeat(54, 0), repeat(54, 24))).level, 'moderate');
  for (const time of [timed([0], [], { complete: false }), timed([0], [1], { unknownMinutes: 0, complete: true })]) {
    assert.equal(time.complete, false);
    assert.equal(Assessment.risk(time).level, 'indeterminate');
  }
  assert.equal(Assessment.risk(timed([0]), false).level, 'indeterminate');
});

test('scénario prudent : fourchettes distinctes et dépassements quotidiens possibles', () => {
  const time = timed([0, 10, 30, 61], [30, 20, 31, 0]);
  assert.deepEqual(time.countRanges, [{min:0,max:2}, {min:0,max:3}, {min:1,max:2}]);
  assert.equal(time.upperDailyMinutes, 61);
  near(time.upperHours, 182 / 60);
  const longDays = Assessment.risk(timed(repeat(21, 60), repeat(21, 1)));
  assert.equal(longDays.level, 'critical');
  assert.ok(longDays.reasons.some(reason => reason.includes('20 jours')));
  assert.equal(Assessment.risk(timed([120], [0.001])).level, 'critical');
  const annualMax = Assessment.risk(timed([...repeat(20,120), ...repeat(20,60)], [0.001]));
  assert.equal(annualMax.level, 'critical');
  assert.ok(annualMax.reasons.some(reason => reason.includes('60 heures')));
});

test('classe 30–60 non monotone : des jours détectés peuvent quitter la classe avec les inconnus', () => {
  const partial = timed(repeat(61, 30), repeat(61, 31));
  assert.equal(partial.counts[1], 61);
  assert.equal(partial.guaranteedMediumDays, 0);
  assert.equal(Assessment.risk(partial).level, 'critical');
  assert.ok(Assessment.risk(partial).reasons.some(reason => reason.includes('classe 30–60')));
  // Une résolution admissible quitte la classe centrale sans franchir les autres quotas.
  const resolved = timed([...repeat(50, 30), ...repeat(11, 61)]);
  assert.equal(resolved.counts[1], 50);
  assert.equal(Assessment.risk(resolved).level, 'moderate');
  const guaranteed = timed(repeat(61, 30), repeat(61, 30));
  assert.equal(guaranteed.guaranteedMediumDays, 61);
  assert.equal(Assessment.risk(guaranteed).level, 'critical');
});

test('bilan partiel : les dépassements déjà certains restent critiques', () => {
  const cases = [
    timed([...repeat(20, 120), ...repeat(20, 60), 0.001], [1]),
    timed(repeat(21, 61), [1]),
    timed([120.001], [1]),
    timed(repeat(61, 30), repeat(61, 30))
  ];
  for (const time of cases) {
    assert.equal(time.complete, false);
    assert.equal(Assessment.risk(time).level, 'critical');
    assert.equal(Assessment.risk(time, false).level, 'critical');
  }
});

test('synthèse : union réelle du moteur, correspondance par ID et périodes inconnues préservées', () => {
  const minute = 60000, span = (start, end) => ({ startMs: start * minute, endMs: end * minute });
  const pairs = [
    { fieldId: 'f1', observerId: 'o', potential: [span(0, 40)], unknown: [] },
    { fieldId: 'f2', observerId: 'o', potential: [span(20, 60)], unknown: [span(45, 90)], issue: 'Horizon inconnu' }
  ];
  const days = [{ date: '2026-01-01', startMs: 0, endMs: 1440 * minute }];
  const computed = Annual.aggregate('o', pairs, days);
  const project = { fields: [field({ id: 'f1', name: 'Est' }), field({ id: 'f2', name: 'Ouest' })],
    observers: [observer(), observer({ id: 'o2', name: 'Deuxième' }), observer({ id: 'absent' })] };
  const result = { version: Annual.VERSION, year: 2026, pairs,
    observers: [annualObserver([0], [], { observerId: 'o2' }), computed] };
  const before = structuredClone({ project, result });
  const summary = Assessment.summarize(project, result), first = summary.rows[0];
  assert.equal(first.timing.hours, 1); // 40 + 40 avec recouvrement = 60, et non 80 minutes.
  assert.deepEqual(first.timing.counts, [0, 1, 0]);
  assert.equal(first.timing.unknownHours, 0.5); // Inconnu couvert par une réflexion certaine soustrait.
  assert.equal(first.partial, true);
  assert.equal(first.uncertaintyIncluded, true);
  assert.equal(first.timing.upperHours, 1.5);
  assert.equal(first.risk.level, 'low');
  assert.deepEqual(first.issues, ['Ouest : Horizon inconnu']);
  assert.equal(summary.rows[1].timing.hours, 0);
  assert.equal(summary.rows[1].risk.level, 'low');
  assert.equal(summary.rows[2].timing.hours, null);
  assert.equal(summary.rows[2].risk.level, 'indeterminate');
  // Ni un bilan complet ni « À compléter » ne portent la mention « Incertitudes comprises ».
  assert.deepEqual(summary.rows.slice(1).map(r => r.uncertaintyIncluded), [false, false]);
  assert.deepEqual({ project, result }, before);
});

test('un couple hors domaine sur toute la période ne fournit pas de maximum prudent', () => {
  const project = { fields: [field()], observers: [observer()] };
  const pair = { fieldId: 'f', observerId: 'o', issue: 'Hors domaine', potential: [],
    unknown: [{ startMs: 0, endMs: 86400000 }] };
  const result = { startMs: 0, endMs: 86400000, pairs: [pair], observers: [annualObserver([0], [1440])] };
  const [row] = Assessment.summarize(project, result).rows;
  assert.equal(row.risk.level, 'indeterminate');
  assert.equal(row.timing.upperHours, null);
  assert.equal(row.partial, true);
  assert.equal(row.uncertaintyIncluded, false);
});

test('CSV : colonnes décisionnelles, nombres, inconnus, échappement et formules neutralisées', () => {
  const project = { fields: [field()], observers: [
    observer({ name: '=FORMULE;"essai"\nseconde ligne' }), observer({ id: 'absent', name: '+AUTRE' })
  ] };
  const result = { version: Annual.VERSION, year: 2026, pairs: [], observers: [annualObserver([30], [15])] };
  const summary = Assessment.summarize(project, result), csv = Assessment.csv(summary);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.endsWith('\r\n'));
  const [headers, row, absent] = parseCSV(csv);
  assert.deepEqual(headers, ['annee', 'observateur_id', 'observateur', 'surface_totale_m2', 'distance_min_m',
    'rapport_max', 'angle_max_deg', 'jours_detectes_moins_30_min', 'jours_detectes_30_a_60_min_inclus',
    'jours_detectes_plus_60_min', 'duree_detectee_h', 'indicateur', 'bilan_partiel', 'duree_indeterminee_h',
    'motifs', 'moteur', 'synthese', 'duree_max_prudente_h', 'jour_max_prudent_min',
    'jours_moins_30_min_min', 'jours_moins_30_min_max', 'jours_30_a_60_min_min', 'jours_30_a_60_min_max',
    'jours_plus_60_min_min', 'jours_plus_60_min_max', 'double_eblouissement_exclu_h', 'angle_double_eblouissement_deg']);
  assert.equal(row.length, headers.length);
  assert.equal(absent.length, headers.length);
  const record = Object.fromEntries(headers.map((header, i) => [header, row[i]]));
  assert.equal(record.observateur, "'=FORMULE;\"essai\"\nseconde ligne");
  assert.equal(record.surface_totale_m2, '12.00');
  assert.equal(record.distance_min_m, '100.00');
  assert.equal(record.rapport_max, '0.0500');
  assert.equal(record.duree_detectee_h, '0.500000');
  assert.equal(record.double_eblouissement_exclu_h, ''); // older result without the field stays empty
  assert.equal(record.angle_double_eblouissement_deg, '20'); // older result: Swissolar default
  assert.equal(record.duree_indeterminee_h, '0.250000');
  assert.equal(record.jours_detectes_30_a_60_min_inclus, '1');
  assert.equal(record.indicateur, 'Non critique');
  assert.equal(record.duree_max_prudente_h, '0.750000');
  assert.equal(record.jour_max_prudent_min, '45.0000');
  assert.equal(record.bilan_partiel, 'true');
  assert.equal(record.moteur, Annual.VERSION);
  assert.equal(record.synthese, Assessment.VERSION);
  assert.equal(absent[2], "'+AUTRE");
  for (const column of ['jours_detectes_moins_30_min', 'jours_detectes_30_a_60_min_inclus',
    'jours_detectes_plus_60_min', 'duree_detectee_h', 'duree_indeterminee_h']) {
    assert.equal(absent[headers.indexOf(column)], '');
  }
});

test('double éblouissement : affiché à part, sans effet sur l’indicateur de risque', () => {
  const base = annualObserver(Array(365).fill(5));
  const withDouble = { ...base, doubleMinutes: 90 * 60 };
  const a = Assessment.timing(base), b = Assessment.timing(withDouble);
  assert.equal(a.doubleHours, null);
  assert.equal(b.doubleHours, 90);
  assert.equal(b.hours, a.hours);
  assert.deepEqual(Assessment.risk(b), Assessment.risk(a));
  assert.equal(Assessment.risk(b).level, 'moderate'); // 30.4 h of simple glare; the 90 h of double glare do not count
});

test('le tableau reprend l’angle de double éblouissement du calcul', () => {
  const S = require('../js/solar/assessment');
  const summary = { version:S.VERSION, year:2026, engine:'annual-1.6', doubleGlareDeg:17, rows:[] };
  const header = S.csv(summary).replace(/^﻿/, '').split('\r\n')[0];
  assert.match(header, /"angle_double_eblouissement_deg"/);
  assert.equal(S.summarize({ observers:[], fields:[] }, { year:2026, version:'annual-1.6', pairs:[], observers:[], doubleGlareDeg:17 }).doubleGlareDeg, 17);
});
