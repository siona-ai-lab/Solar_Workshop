/* Annual study presentation. Model ownership remains in app.js. */
(function () {
  'use strict';
  const translate = globalThis.SolarI18n?.t || ((key) => key);
  const setStatus = globalThis.SolarI18n?.status || ((element, format) => { element.textContent = format(); });
  window.SolarAnnualUI = class {
    constructor({ getProject, setYear, validateInputs, getBuildings, getRelief }) {
      this.getRelief = getRelief;
      this.getBuildings = getBuildings; this.getProject = getProject; this.setYear = setYear; this.validateInputs = validateInputs;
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
      if (row.partial) {
        const note = document.createElement('small'); note.className = 'decision-partial'; note.textContent = translate('Bilan partiel*'); td.append(note);
      }
      return td;
    }
    render() {
      const r = this.result;
      this.summary = SolarAssessment.summarize(this.getProject(), r);
      this.$('annual-results').hidden = false;
      this.$('annual-progress-wrap').hidden = true;
      const partial = this.summary.rows.filter((row) => row.partial).length;
      setStatus(this.$('annual-status'), () => translate('Résultats ') + r.year + ' · ' + translate('Points d’observation : ') + r.observers.length +
        (partial ? ' · ' + translate('Bilans partiels : ') + partial : '') + '.');
      this.$('annual-partial-note').hidden = partial === 0;
      this.$('annual-summary-rows').replaceChildren(...this.summary.rows.map((row) => {
        const tr = document.createElement('tr'), g = row.geometry, t = row.timing;
        const name = document.createElement('th'); name.scope = 'row'; name.textContent = row.name;
        const incompleteTime = !t.complete;
        const observed = translate('Comptage des durées détectées avant arrondi.') + (incompleteTime ? translate(' Bilan partiel : des jours peuvent changer de classe après résolution des périodes indéterminées.') : '');
        const count = (n) => n === null ? '—' : String(n) + (incompleteTime ? '*' : '');
        tr.append(name,
          this.cell(this.num(g.surfaceM2), {attention:g.attention.surfaceM2, title:translate('Somme des surfaces inclinées de tous les champs. Repère : moins de 10 m².')}),
          this.cell(this.num(g.distanceM), {attention:g.attention.distanceM, title:translate('Distance 3D minimale aux centres des champs. Repère : plus de 100 m.')}),
          this.cell(this.num(g.ratio, 4), {attention:g.attention.ratio, title:translate('Maximum des rapports diagonale inclinée / distance, calculés champ par champ. Repère Blendtool : moins de 1/8.')}),
          this.cell(this.num(g.angleDeg), {attention:g.attention.angleDeg, title:translate('Maximum des angles 2 × atan(diagonale / (2 × distance)), calculés champ par champ. Repère : moins de 6.5°.')}),
          this.cell(count(t.counts[0]), {title:observed + translate(' Durée strictement positive et inférieure à 30 minutes.')}),
          this.cell(count(t.counts[1]), {attention:t.counts[1] !== null && t.counts[1] > 60, title:observed + translate(' 30 et 60 minutes incluses ; repère de 60 jours maximum.')}),
          this.cell(count(t.counts[2]), {attention:t.counts[2] !== null && t.counts[2] > 20, title:observed + translate(' Durée supérieure à 60 minutes ; repère de 20 jours maximum. Plus de 120 minutes un jour est aussi critique.')}),
          this.cell(t.hours === null ? '—' : this.num(t.hours) + (incompleteTime ? '*' : ''), {attention:t.hours !== null && t.hours > 60, title:translate('Durée annuelle détectée, fusionnée entre les champs. Repère de 60 heures maximum.')}),
          this.riskCell(row));
        return tr;
      }));
      this.$('annual-diagnostics').replaceChildren(...this.summary.rows.filter((row) => row.partial).map((row) => {
        const li = document.createElement('li');
        const notes = [];
        if (!row.geometry.complete) notes.push(translate('Certaines données géométriques sont indisponibles (—).'));
        if (!row.timing.valid) notes.push(translate('Durées indisponibles.'));
        else if (!row.timing.complete) notes.push(this.num(row.timing.unknownHours) + translate(' h restent indéterminées, hors reflets détectés.'));
        notes.push(...row.issues);
        li.textContent = row.name + translate(' : ') + notes.join(' '); return li;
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
