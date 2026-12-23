/* Annual temporal integration. Pure JS; runs identically in a worker or Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sun.js'), require('./reflection.js'));
  else root.SolarAnnual = factory(root.SolarSun, root.SolarReflection);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Sun, Reflection) {
  'use strict';
  const translate = globalThis.SolarI18n?.t || ((key) => key);
  const VERSION = 'annual-1.12';
  const STEP_MS = 60000, TOLERANCE_MS = 1000;
  const state = (value) => ['potential', 'double', 'clear'].includes(value.status) ? value.status : 'unknown';
  const sample = value => state(value) === 'unknown' ? 'unknown:' + (value.message || '') : value.status;
  const sampleState = value => value.startsWith('unknown:') ? 'unknown' : value;
  function signature(project, year) {
    const geometry = JSON.parse(Reflection.signature(project));
    delete geometry.instant;
    return JSON.stringify({ version: VERSION, year, stepMs: STEP_MS, toleranceMs: TOLERANCE_MS, geometry });
  }
  function calendar(year) {
    if (!Number.isInteger(year) || year < 1902 || year > 2099) throw new Error(translate('Année annuelle admise : 1902–2099.'));
    const days = [];
    for (let date = Date.UTC(year, 0, 1); date <= Date.UTC(year + 1, 0, 1); date += 86400000) {
      const key = new Date(date).toISOString().slice(0, 10);
      const instant = Sun.resolveZurich(key + 'T00:00')[0];
      if (!instant) throw new Error(translate('Minuit suisse introuvable pour ') + key);
      days.push({ date: key, startMs: Date.parse(instant) });
    }
    return days.slice(0, -1).map((day, i) => ({ ...day, endMs: days[i + 1].startMs }));
  }
  function append(intervals, startMs, endMs) {
    if (endMs <= startMs) return;
    const last = intervals.at(-1);
    if (last && startMs <= last.endMs) last.endMs = Math.max(last.endMs, endMs);
    else intervals.push({ startMs, endMs });
  }
  function union(intervals) {
    const result = [];
    for (const span of intervals.slice().sort((a, b) => a.startMs - b.startMs)) append(result, span.startMs, span.endMs);
    return result;
  }
  function subtract(intervals, covered) {
    const result = []; let j = 0;
    for (const span of intervals) {
      let cursor = span.startMs;
      while (j < covered.length && covered[j].endMs <= cursor) j++;
      for (let k = j; k < covered.length && covered[k].startMs < span.endMs; k++) {
        append(result, cursor, Math.min(span.endMs, covered[k].startMs));
        cursor = Math.max(cursor, covered[k].endMs);
        if (cursor >= span.endMs) break;
      }
      append(result, cursor, span.endMs);
    }
    return result;
  }
  const duration = (spans) => spans.reduce((sum, s) => sum + s.endMs - s.startMs, 0) / 60000;
  // Resolve observed changes only. Equal adjacent samples can hide a short event:
  // the one-minute sampling limitation is part of the output contract.
  function bridge(evaluate, a, sa, b, sb, emit, tolerance = TOLERANCE_MS, category = value => value) {
    if (sa === sb) { emit(sa, a, b); return; }
    const mid = (a + b) / 2;
    if (b - a <= tolerance || category(sa) === category(sb)) { emit(sa, a, mid); emit(sb, mid, b); return; }
    const sm = evaluate(mid);
    bridge(evaluate, a, sa, mid, sm, emit, tolerance, category);
    bridge(evaluate, mid, sm, b, sb, emit, tolerance, category);
  }
  function daily(spans, days) {
    const result = new Float64Array(days.length); let j = 0;
    for (let i = 0; i < days.length; i++) {
      while (j < spans.length && spans[j].endMs <= days[i].startMs) j++;
      for (let k = j; k < spans.length && spans[k].startMs < days[i].endMs; k++) {
        result[i] += Math.max(0, Math.min(spans[k].endMs, days[i].endMs) - Math.max(spans[k].startMs, days[i].startMs)) / 60000;
      }
    }
    return result;
  }
  function aggregate(observerId, pairs, days) {
    const potential = union(pairs.flatMap((p) => p.potential));
    // A confirmed potential reflection takes precedence over another field's uncertainty.
    const unknown = subtract(union(pairs.flatMap((p) => p.unknown)), potential);
    // Double glare is excluded from the evaluation. Report only the time when
    // no other field already reflects outside the double-glare angle around the Sun.
    const double = subtract(union(pairs.flatMap((p) => p.double || [])), potential);
    const hitDaily = daily(potential, days), unknownDaily = daily(unknown, days), doubleDaily = daily(double, days);
    const rows = days.map((day, i) => ({ date: day.date, potentialMinutes: hitDaily[i], unknownMinutes: unknownDaily[i], doubleMinutes: doubleDaily[i] }));
    const lowerBoundMinutes = duration(potential), unknownMinutes = duration(unknown), doubleMinutes = duration(double);
    return { observerId, potential, unknown, double, days: rows,
      complete: pairs.length > 0 && unknownMinutes === 0,
      lowerBoundMinutes, unknownMinutes, doubleMinutes,
      maxDailyMinutes: Math.max(...hitDaily), daysWithPotential: rows.filter((d) => d.potentialMinutes > 0).length,
      // Bins are descriptive DAILY TOTALS, not a Swissolar compliance conclusion.
      dailyBins: [
        rows.filter((d) => d.potentialMinutes > 0 && d.potentialMinutes < 30).length,
        rows.filter((d) => d.potentialMinutes >= 30 && d.potentialMinutes < 60).length,
        rows.filter((d) => d.potentialMinutes >= 60 && d.potentialMinutes < 120).length,
        rows.filter((d) => d.potentialMinutes >= 120).length
      ] };
  }
  function record(pair, value, startMs, endMs) {
    const status = sampleState(value);
    if (status === 'clear' || endMs <= startMs) return 0;
    const spans = pair[status];
    const count = spans.length + pair.diagnostics.length;
    if (status === 'unknown') {
      const reason = value.slice('unknown:'.length);
      const last = pair.diagnostics.at(-1);
      if (last?.reason === reason && last.endMs === startMs) last.endMs = endMs;
      else pair.diagnostics.push({ startMs, endMs, reason });
    }
    append(spans, startMs, endMs);
    return spans.length + pair.diagnostics.length - count;
  }
  function* run(project, year = project.simulation.annualYear) {
    if (!project.fields.length || !project.observers.length) throw new Error(translate('Ajoutez au moins un champ et un observateur.'));
    const days = calendar(year), startMs = days[0].startMs, endMs = days.at(-1).endMs;
    const pairs = [], groups = [];
    for (const field of project.fields) {
      let panel, error;
      try { panel = Reflection.surface(field); } catch (e) { error = e.message; }
      const mask=panel && Reflection.buildings(field,project);
      const relief = panel && Reflection.relief(field, project, panel);
      const group = { field, pairs: [] };
      for (const observer of project.observers) {
        const prepared = error ? { status: 'incomplete', message: error } : {...Reflection.preparePair(field, observer, panel),mask,relief,doubleGlareDeg:Reflection.doubleGlareDeg(project)};
        const item = { fieldId: field.id, observerId: observer.id, prepared, potential: [], double: [], unknown: [], diagnostics: [], previous: null, issue: prepared.status && prepared.status !== 'clear' ? prepared.message : null };
        pairs.push(item);
        if (prepared.status) {
          if (state(prepared) === 'unknown') {
            append(item.unknown, startMs, endMs);
            item.diagnostics.push({ startMs, endMs, reason: item.issue || '' });
          }
        } else group.pairs.push(item);
      }
      if (group.pairs.length) groups.push(group);
    }
    let samples = 0, refinements = 0, segments = pairs.reduce((sum, p) => sum + p.unknown.length + p.diagnostics.length, 0);
    // Every midpoint represents a UTC minute. Swiss DST days remain 23/25 real hours.
    if (groups.length) for (let time = startMs + STEP_MS / 2; time < endMs; time += STEP_MS) {
      for (const group of groups) {
        const sun = Sun.position(time, group.field.center);
        for (const item of group.pairs) {
          const current = sample(Reflection.evaluatePair(item.prepared, sun, true));
          const emit = (value, a, b) => { segments += record(item, value, a, b); };
          if (!item.previous) emit(current, startMs, time);
          else bridge((t) => {
            refinements++;
            return sample(Reflection.evaluatePair(item.prepared, Sun.position(t, group.field.center), true));
          }, item.previous.time, item.previous.status, time, current, emit, TOLERANCE_MS, sampleState);
          item.previous = { time, status: current };
        }
      }
      if (segments > 500000) throw new Error(translate('Trop de périodes à garder en mémoire. Réduisez le nombre de champs ou d’observateurs. Aucun bilan, même partiel, n’a été produit.'));
      samples++;
      yield { progress: (time - startMs) / (endMs - startMs), samples };
    }
    for (const item of pairs) if (item.previous) {
      record(item, item.previous.status, item.previous.time, endMs);
    }
    const outputPairs = pairs.map(({ prepared, previous, ...rest }) => rest);
    const observers = project.observers.map((o) => aggregate(o.id, outputPairs.filter((p) => p.observerId === o.id), days));
    return { version: VERSION, signature: signature(project, year), year, timezone: 'Europe/Zurich', stepMs: STEP_MS,
      doubleGlareDeg: Reflection.doubleGlareDeg(project),
      ...(project.simulation.buildings ? {buildingMask:true} : {}),
      ...(project.simulation.relief ? {reliefMask:project.reliefData?.edition || 'indisponible', reliefRangeKm:100} : {}),
      boundaryToleranceMs: TOLERANCE_MS, startMs, endMs, samples, refinements,
      complete: observers.every((o) => o.complete), pairs: outputPairs, observers,
      names: { fields: project.fields.map(({id, name}) => ({id, name})), observers: project.observers.map(({id, name, facadeAzimuthDeg}) => ({id, name, ...(Number.isFinite(facadeAzimuthDeg) ? {facadeAzimuthDeg} : {})})) } };
  }
  function csvCell(value) {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }
  function localTime(ms) {
    const local = Sun.zurichInput(ms);
    const offset = (Date.parse(local + 'Z') - Math.floor(ms / 1000) * 1000) / 3600000;
    return local + (offset >= 0 ? '+' : '-') + String(Math.abs(offset)).padStart(2, '0') + ':00';
  }
  function csv(result, kind) {
    const names = new Map(result.names.observers.map((o) => [o.id, o.name]));
    const fields = new Map(result.names.fields.map((f) => [f.id, f.name]));
    const meta = [result.version, result.year, result.stepMs / 1000];
    let rows;
    if (kind === 'daily') {
      rows = [['moteur', 'annee', 'pas_secondes', 'observateur_id', 'observateur', 'date_suisse', 'reflexion_potentielle_min', 'indetermine_hors_reflets_min', 'bilan_complet', 'duree_max_prudente_min', 'double_eblouissement_exclu_min']];
      for (const o of result.observers) for (const day of o.days) rows.push([...meta, o.observerId, names.get(o.observerId), day.date, day.potentialMinutes.toFixed(4), day.unknownMinutes.toFixed(4), day.unknownMinutes === 0, (day.potentialMinutes + day.unknownMinutes).toFixed(4), day.doubleMinutes.toFixed(4)]);
    } else if (kind === 'summary') {
      rows = [['moteur', 'annee', 'pas_secondes', 'observateur_id', 'observateur', 'reflexion_potentielle_h', 'indetermine_hors_reflets_h', 'maximum_quotidien_min', 'jours_avec_reflets', 'bilan_complet', 'double_eblouissement_exclu_h']];
      for (const o of result.observers) rows.push([...meta, o.observerId, names.get(o.observerId), (o.lowerBoundMinutes / 60).toFixed(6), (o.unknownMinutes / 60).toFixed(6), o.maxDailyMinutes.toFixed(4), o.daysWithPotential, o.complete, (o.doubleMinutes / 60).toFixed(6)]);
    } else if (kind === 'intervals') {
      rows = [['moteur', 'annee', 'pas_secondes', 'portee', 'champ_id', 'champ', 'observateur_id', 'observateur', 'etat', 'debut_utc', 'fin_utc_exclue', 'debut_suisse', 'fin_suisse_exclue', 'duree_min', 'motif']];
      for (const item of [...result.observers, ...result.pairs]) {
        for (const status of ['potential', 'double', 'unknown']) {
          const spans = status === 'unknown' && item.diagnostics?.length ? item.diagnostics : item[status] || [];
          for (const span of spans) rows.push([...meta, item.fieldId ? translate('champ') : 'union',
            item.fieldId || '', fields.get(item.fieldId) || '', item.observerId, names.get(item.observerId),
            status, new Date(span.startMs).toISOString(), new Date(span.endMs).toISOString(),
            localTime(span.startMs), localTime(span.endMs), ((span.endMs - span.startMs) / 60000).toFixed(4),
            translate(span.reason || (status === 'unknown' ? item.issue || '' : ''))]);
        }
      }
    } else throw new Error(translate('Export inconnu.'));
    rows.forEach((row,i)=>row.push(i ? result.doubleGlareDeg ?? 20 : 'angle_double_eblouissement_deg'));
    const facades = new Map(result.names.observers.filter((o) => Number.isFinite(o.facadeAzimuthDeg)).map((o) => [o.id, o.facadeAzimuthDeg]));
    const observerColumn = rows[0].indexOf('observateur_id');
    if (facades.size) rows.forEach((row, i) => row.push(i ? facades.get(row[observerColumn]) ?? '' : 'orientation_facade_deg'));
    if(result.buildingMask) rows.forEach((row,i)=>row.push(i ? true : 'masque_batiments_3d'));
    if(result.reliefMask) rows.forEach((row,i)=>row.push(...(i ? [result.reliefMask,result.reliefRangeKm] : ['edition_relief','horizon_relief_km'])));
    rows[0] = rows[0].map((header) => translate(header));
    return '\uFEFF' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
  }
  return Object.freeze({ VERSION, STEP_MS, TOLERANCE_MS, signature, calendar, union, subtract, duration, bridge, daily, aggregate, run, csv, localTime });
});
