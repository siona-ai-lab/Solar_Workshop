/* Annual study presentation. Model ownership remains in app.js. */
(function () {
  'use strict';
  const translate = globalThis.SolarI18n?.t || ((key) => key);
  const setStatus = globalThis.SolarI18n?.status || ((element, format) => { element.textContent = format(); });
  window.SolarAnnualUI = class {
    constructor({ getProject, setYear, setDoubleGlare, validateInputs, getBuildings, getRelief }) {
      this.getRelief = getRelief;
      this.getBuildings = getBuildings; this.getProject = getProject; this.setYear = setYear; this.setDoubleGlare = setDoubleGlare; this.validateInputs = validateInputs;
      this.runner = SolarAnnualRunner(); this.result = null; this.summary = null; this.running = false;
      this.$ = (id) => document.getElementById(id);
      this.$('annual-form').addEventListener('submit', (event) => { event.preventDefault(); this.start(); });
      this.$('annual-year').addEventListener('input', () => {
        this.invalidate();
        if (this.$('annual-year').checkValidity()) this.setYear(this.$('annual-year').valueAsNumber);
      });
      this.$('annual-year').addEventListener('change', () => {
        if (this.$('annual-year').checkValidity()) this.setYear(this.$('annual-year').valueAsNumber);
      });
      // Same pattern as the year: keep the typed text until it is valid.
      this.$('double-glare-deg').addEventListener('input', () => {
        this.invalidate();
        if (this.$('double-glare-deg').checkValidity()) this.setDoubleGlare?.(this.$('double-glare-deg').valueAsNumber);
      });
      this.$('annual-cancel').addEventListener('click', () => {
        this.invalidate(); setStatus(this.$('annual-status'), () => translate('Calcul annulé. Aucun bilan partiel n’est présenté comme résultat annuel.'));
      });
      for (const kind of ['summary', 'daily', 'intervals']) this.$('annual-export-' + kind).addEventListener('click', () => this.download(kind));
      window.addEventListener('pagehide', () => {
        if (this.running) {
          this.invalidate();
          setStatus(this.$('annual-status'), () => translate('Calcul interrompu par la navigation. Relancez le calcul annuel.'));
        } else this.runner.cancel();
      });
      window.addEventListener('pageshow', () => this.sync(this.getProject(), true));
    }
    sync(project, preserveYear = false) {
      if (!preserveYear && document.activeElement !== this.$('annual-year')) this.$('annual-year').value = project.simulation.annualYear;
      if (!preserveYear && document.activeElement !== this.$('double-glare-deg')) this.$('double-glare-deg').value = project.simulation.doubleGlareDeg ?? 20;
      this.$('annual-start').disabled = this.running || !project.fields.length || !project.observers.length;
    }
    invalidate() {
      const had = this.running || this.result;
      this.runner.cancel(); this.running = false; this.result = null; this.summary = null;
      this.$('annual-results').hidden = true; this.$('annual-progress-wrap').hidden = true;
      this.$('annual-cancel').hidden = true; this.$('annual-panel').setAttribute('aria-busy', 'false');
      if (had) setStatus(this.$('annual-status'), () => translate('Les entrées ont changé. Relancez le calcul annuel.'));
      this.sync(this.getProject(), true);
    }
    start() {
      if (!this.validateInputs() || !this.$('annual-form').reportValidity()) return;
      const year = this.$('annual-year').valueAsNumber;
      if (!this.setYear(year)) return;
      this.invalidate();
      const project = SolarProject.cloneProject(this.getProject());
      if(project.simulation.relief) project.reliefData=this.getRelief?.();
      if(project.simulation.buildings) project.buildingData=this.getBuildings?.();
      const expected = SolarAnnual.signature(project, year);
      this.running = true; this.sync(project);
      this.$('annual-cancel').hidden = false; this.$('annual-progress-wrap').hidden = false;
      this.$('annual-progress').value = 0; this.$('annual-progress-text').textContent = '0 %';
      this.$('annual-panel').setAttribute('aria-busy', 'true');
      setStatus(this.$('annual-status'), () => translate('Calcul de ') + year + translate(' en cours. Vous pouvez continuer à consulter la carte ou annuler.'));
      this.runner.start(project, year, {
        progress: (fraction) => {
          this.$('annual-progress').value = fraction;
          this.$('annual-progress-text').textContent = Math.min(99, Math.floor(fraction * 100)) + ' %';
        },
        error: (error) => { this.invalidate(); setStatus(this.$('annual-status'), () => translate('Calcul annuel impossible : ') + translate(error.message)); },
        result: (result) => {
          if (expected !== SolarAnnual.signature(this.getProject(), this.getProject().simulation.annualYear) || result.signature !== expected) { this.invalidate(); return; }
          this.running = false; this.result = result; this.sync(this.getProject());
          this.$('annual-cancel').hidden = true; this.$('annual-progress').value = 1;
          this.$('annual-progress-text').textContent = '100 %'; this.$('annual-panel').setAttribute('aria-busy', 'false');
          this.render();
        }
      });
    }
    num(value, digits = 2) {
      return Number.isFinite(value) ? new Intl.NumberFormat('en-CH', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value) : '—';
    }
    cell(value, options = {}) {
      const td = document.createElement('td'); td.textContent = value;
      if (options.attention) td.classList.add('decision-attention');
      if (options.title) td.title = options.title;
      return td;
    }
    riskCell(row) {
      const td = document.createElement('td');
      const badge = document.createElement('span'); badge.className = 'decision-risk decision-risk-' + row.risk.level;
      const icon = document.createElement('span'); icon.className = 'decision-symbol'; icon.setAttribute('aria-hidden', 'true');
      icon.textContent = {critical: '↑↑', moderate: '↑', low: '—', indeterminate: '?'}[row.risk.level];
      const label = document.createElement('span'); label.textContent = row.risk.label;
      badge.append(icon, label); td.append(badge);
      td.title = row.risk.reasons.join(' ');
      // « À compléter » already says that data is missing. A certain « Critique »
      // with missing data points to the details listed under the table.
      if (row.uncertaintyIncluded || (row.partial && row.risk.level !== 'indeterminate')) {
        const note = document.createElement('small'); note.className = 'decision-partial';
        note.textContent = translate(row.uncertaintyIncluded ? 'Incertitudes comprises*' : 'Données à vérifier'); td.append(note);
      }
      return td;
    }
    render() {
      const r = this.result;
      this.summary = SolarAssessment.summarize(this.getProject(), r);
      this.$('annual-results').hidden = false;
      this.$('annual-progress-wrap').hidden = true;
      const partial = this.summary.rows.filter((row) => row.partial).length;
      const uncertain = this.summary.rows.filter((row) => row.uncertaintyIncluded).length;
      setStatus(this.$('annual-status'), () => translate('Résultats ') + r.year + ' · ' + translate('Points d’observation : ') + r.observers.length +
        (uncertain ? ' · ' + translate('dont avec incertitudes : ') + uncertain : '') + '.');
      this.$('annual-partial-note').hidden = uncertain === 0;
      const angle = this.summary.doubleGlareDeg, note = this.$('annual-angle-note');
      setStatus(note, () => translate('Angle de double éblouissement : ') + angle + translate(angle === 20 ? '° (repère Swissolar).'
        : angle === 0 ? '°, aucun reflet n’est exclu.' : '°, plus prudent que le repère Swissolar de 20° : moins de temps est exclu.'));
      note.classList.toggle('decision-incomplete-note', angle !== 20);
      this.$('annual-summary-rows').replaceChildren(...this.summary.rows.map((row) => {
        const tr = document.createElement('tr'), g = row.geometry, t = row.timing;
        const name = document.createElement('th'); name.scope = 'row'; name.textContent = row.name;
        if (Number.isFinite(row.facadeAzimuthDeg)) {
          const facade = document.createElement('small'); facade.className = 'observer-facade-note';
          facade.textContent = translate('Façade ') + this.num(row.facadeAzimuthDeg, 0) + '°'; name.append(facade);
        }
        const count = (index) => {
          const range = t.countRanges[index];
          if (!t.bounded || !range) return '—';
          return range.min === range.max ? String(range.min) : range.min + '–' + range.max;
        };
        const rangeHelp = translate('Fourchette du nombre de jours dans cette classe, calculée avant arrondi. ');
        tr.append(name,
          this.cell(this.num(g.surfaceM2), {attention:g.attention.surfaceM2, title:translate('Somme des surfaces inclinées de tous les champs. Repère : moins de 10 m².')}),
          this.cell(this.num(g.distanceM), {attention:g.attention.distanceM, title:translate('Distance 3D minimale aux centres des champs. Repère : plus de 100 m.')}),
          this.cell(this.num(g.ratio, 4), {attention:g.attention.ratio, title:translate('Le plus grand rapport diagonale inclinée / distance, calculé champ par champ. Repère Blendtool : moins de 1/8.')}),
          this.cell(this.num(g.angleDeg), {attention:g.attention.angleDeg, title:translate('Le plus grand angle 2 × atan(diagonale / (2 × distance)), calculé champ par champ. Repère : moins de 6.5°.')}),
          this.cell(count(0), {title: rangeHelp + translate('Durée strictement positive et inférieure à 30 minutes.')}),
          this.cell(count(1), {attention: t.bounded && t.countRanges[1].max > 60, title: rangeHelp + translate('30 et 60 minutes incluses.')}),
          this.cell(count(2), {attention: t.bounded && t.countRanges[2].max > 20, title: rangeHelp + translate('Durée supérieure à 60 minutes.')}),
          this.cell(this.num(t.hours), {attention: t.hours > 60, title: translate('Durée annuelle détectée, fusionnée entre les champs. Repère de 60 heures maximum.')}),
          this.cell(this.num(t.unknownHours), {attention: t.unknownHours > 0, title: translate('Heures indéterminées hors reflets détectés.')}),
          this.cell(this.num(t.upperHours), {title: translate('Somme des heures détectées et indéterminées.'),
            attention: t.upperHours > 60}),
          this.cell(this.num(t.doubleHours), {title: translate('Reflets vus à moins de l’angle de double éblouissement du Soleil (20° selon Swissolar). L’observateur est déjà ébloui par le Soleil lui-même : ce temps est affiché pour information et ne compte pas dans l’indicateur. Avec les masques, il n’est exclu que si l’on prouve que l’observateur voit le Soleil. Si le Soleil est caché, le reflet compte ; sinon, il reste indéterminé.')}),
          this.riskCell(row));
        return tr;
      }));
      this.$('annual-diagnostics').replaceChildren(...this.summary.rows.filter((row) => row.partial).map((row) => {
        const li = document.createElement('li');
        const notes = [];
        if (!row.geometry.complete) notes.push(translate('Certaines données géométriques sont indisponibles (—).'));
        if (!row.timing.valid) notes.push(translate('Durées indisponibles.'));
        else if (!row.timing.complete) notes.push(this.num(row.timing.unknownHours) + translate(' h restent indéterminées, hors reflets détectés.'));
        notes.push(...row.risk.reasons);
        notes.push(...row.issues);
        li.textContent = row.name + translate(' : ') + notes.join(' ');
        const unresolved = this.result.observers.find(o => o.observerId === row.observerId)?.unknown || [];
        const examples = [];
        const seen = new Set();
        for (const pair of this.result.pairs) {
          if (pair.observerId !== row.observerId || pair.issue) continue;
          const name = this.getProject().fields.find(f => f.id === pair.fieldId)?.name || pair.fieldId;
          let cursor = 0;
          for (const span of pair.diagnostics || []) {
            while (cursor < unresolved.length && unresolved[cursor].endMs <= span.startMs) cursor++;
            const overlap = unresolved[cursor];
            if (!overlap || overlap.startMs >= span.endMs || !span.reason) continue;
            const key = pair.fieldId + '|' + span.reason;
            if (seen.has(key)) continue;
            seen.add(key);
            examples.push({ name, reason: span.reason, start: Math.max(span.startMs, overlap.startMs),
              end: Math.min(span.endMs, overlap.endMs) });
          }
        }
        if (examples.length) {
          const list = document.createElement('ul');
          for (const { name, reason, start, end } of examples.slice(0, 6)) {
            const detail = document.createElement('li');
            detail.textContent = name + ' · ' + translate(reason) + ' · ' + SolarAnnual.localTime(start) + ' → ' + SolarAnnual.localTime(end);
            list.append(detail);
          }
          li.append(list);
        }
        return li;
      }));
      this.$('annual-diagnostics-details').hidden = partial === 0;
    }
    download(kind) {
      if (!this.result || this.result.signature !== SolarAnnual.signature(this.getProject(), this.getProject().simulation.annualYear)) { this.invalidate(); return; }
      const url = URL.createObjectURL(new Blob([kind === 'summary' ? SolarAssessment.csv(this.summary) : SolarAnnual.csv(this.result, kind)], {type:'text/csv;charset=utf-8'}));
      const link = document.createElement('a'); link.href = url; link.download = (globalThis.SolarI18n?.language === 'en' ? 'siona-reflections-' : 'siona-reflexions-') + this.result.year + '-' + kind + '.csv';
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  };
})();
