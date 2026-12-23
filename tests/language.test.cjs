const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function workshop(search) {
  const selector = new EventTarget();
  const location = new URL('https://example.test/atelier-solaire/' + search);
  const document = { documentElement: {}, querySelectorAll: () => [], getElementById: () => selector };
  const app = vm.createContext({ document, location, URL, Event, TextEncoder, window: new EventTarget(),
    history: { replaceState(_state, _title, url) { location.href = url.href; } } });
  for (const file of ['english', 'i18n', 'geometry', 'project', 'solar/facade', 'solar/sun', 'solar/reflection', 'solar/annual', 'solar/assessment']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', file + '.js'), 'utf8'), app);
  }
  return { app, change(language) { selector.value = language; selector.dispatchEvent(new Event('change')); } };
}

test('le changement de langue met à jour le lien et le statut sans traduire le nom inséré', () => {
  const { app, change } = workshop('?lang=en&mode=demo#map');
  const key = 'Intersection interdite avec « {} ». Choisissez un autre coin ou annulez le dessin.';
  const status = {};
  app.SolarI18n.status(status, () => app.SolarI18n.t(key, 'Champ $&'));
  assert.match(status.textContent, /^Overlap with “Champ \$&”/);
  assert.equal(app.document.documentElement.lang, 'en');
  change('fr');
  assert.match(status.textContent, /^Intersection interdite avec « Champ \$& »/);
  assert.equal(app.location.searchParams.get('lang'), 'fr');
  assert.equal(app.location.searchParams.get('mode'), 'demo');
  assert.equal(app.location.hash, '#map');
});

test('le même résultat annuel fournit des CSV bilingues sans changer les données ni les noms du projet', () => {
  const { app, change } = workshop('');
  const { SolarProject: model, SolarAnnual: annual, SolarAssessment: assessment } = app;
  const project = model.createProject();
  const field = model.createField(project.map.center, 0);
  field.name = 'Observation';
  project.fields = [field];
  project.observers = [model.createObserver(project.map.center)];
  project.observers[0].name = 'Champ';
  const snapshot = model.serialize(project);
  const { done, value: result } = annual.run(project, 2024).next(); // Incomplete geometry covers the entire year.
  assert.equal(done, true);
  const frenchDaily = annual.csv(result, 'daily').split('\r\n');
  assert.match(assessment.csv(assessment.summarize(project, result)), /À compléter/);
  change('en');
  const englishDaily = annual.csv(result, 'daily').split('\r\n');
  assert.match(englishDaily[0], /"swiss_date"/);
  assert.deepEqual(englishDaily.slice(1), frenchDaily.slice(1));
  assert.match(annual.csv(result, 'intervals'), /Tilt, centre height, ground elevation and beam spread are required/);
  const summary = assessment.csv(assessment.summarize(project, result));
  assert.match(summary, /"Champ"/);
  assert.match(summary, /"Incomplete"/);
  assert.match(summary, /Observation: Tilt/);
  assert.equal(model.serialize(project), snapshot);
  assert.equal(model.createProject().name, 'My solar project');
  change('fr');
  assert.match(annual.csv(result, 'intervals'), /Inclinaison, hauteur au centre, altitude et élargissement requis/);
});
