(function () {
  'use strict';
  const translate = globalThis.SolarI18n?.t || ((key) => key);
  const $ = (id) => document.getElementById(id);
  const setStatus = globalThis.SolarI18n?.status || ((element, format) => { element.textContent = format(); });
  const Model = window.SolarProject;
  const Geometry = window.SolarGeometry;
  const STORAGE_KEY = 'siona.solar.project.v2';
  const Sun = window.SolarSun;
  const Reflection = window.SolarReflection;
  const Facade = window.SolarFacade;
  const number = (value, digits = 1) => new Intl.NumberFormat('en-CH', { maximumFractionDigits: digits }).format(value);
  const undoStack = [];
  const redoStack = [];
  let project = Model.createProject();
  let selectedId = null;
  let selectedObserverId = null;
  let lastResult = null;
  let annualUI = null;
  let terrain = null;
  let saveTimer;
  let toastTimer;
  let loading = true;
  let storageBlocked = false;
  let startupMessage = '';
  let searchController;
  let searchSequence = 0;
  let editGroup = null;
  let lastChangeError = '';
  let savedOriginal = null;

  try {
    const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('siona.solar.project.v1');
    if (saved) {
      savedOriginal = saved;
      project = Model.parse(saved);
      selectedId = project.fields[0]?.id || null;
      selectedObserverId = project.observers[0]?.id || null;
      startupMessage = translate('Votre dernier projet a été restauré.');
      if (JSON.parse(saved).version === 1) startupMessage += translate(' Ce projet vient d’une ancienne version : confirmez les conventions 3D de chaque champ. L’ancienne sauvegarde (v1) est gardée.');
    }
  } catch (error) {
    storageBlocked = true;
    startupMessage = translate('Sauvegarde non chargée : ') + translate(error.message) + (savedOriginal
      ? translate(' L’original est conservé ; utilisez « Récupérer la sauvegarde » pour le télécharger.')
      : translate(' Le stockage est inaccessible. Exportez vos modifications en fichier JSON.'));
  }

  function notify(message, type = 'info') {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    $('toast').className = 'toast ' + type;
    $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, type === 'error' || type === 'warning' ? 9000 : 4500);
  }

  function save() {
    clearTimeout(saveTimer);
    if (loading) return;
    if (storageBlocked) {
      setStatus($('save-status'), () => translate('Sauvegarde indisponible · exportez le projet'));
      $('save-status').classList.add('error');
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, Model.serialize(project));
      setStatus($('save-status'), () => translate('✓ Sauvegardé dans ce navigateur'));
      $('save-status').classList.remove('error');
    } catch (error) {
      setStatus($('save-status'), () => translate('Sauvegarde indisponible · exportez le projet'));
      $('save-status').classList.add('error');
      notify(translate('La sauvegarde automatique a échoué. Exportez le projet pour conserver vos modifications.'), 'error');
    }
  }

  function scheduleSave() {
    if (loading) return;
    setStatus($('save-status'), () => storageBlocked ? translate('Sauvegarde indisponible · exportez le projet') : translate('Enregistrement…'));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 250);
  }

  const editor = new SolarMapEditor('map', {
    onMeasureMode: (active) => {
      $('measure-distance').setAttribute('aria-pressed', String(active));
      if (!active) setStatus($('map-status'), () => translate('Cliquez sur une mesure pour la sélectionner.'));
    },
    onMeasure: (points) => change((next) => next.measurements.push(points), undefined, null, false),
    onCreate: (geometry) => addField(geometry),
    onCreateObserver: (position) => addObserver(position),
    onSelectObserver: (id) => { selectedObserverId = id; render(); },
    onChangeObserver: (id, patch) => change((next) => Object.assign(next.observers.find((o) => o.id === id), patch)),
    onPreviewChange: () => { invalidateResults(); terrain?.suspend(); },
    onPreviewEnd: () => terrain?.resumeAll(),
    onObserverMode: (active) => {
      $('place-observer').setAttribute('aria-pressed', String(active));
      setStatus($('place-observer'), () => active ? translate('Annuler le placement') : translate('＋ Placer un observateur'));
      if (!active) setStatus($('map-status'), () => translate('Observateurs : déplacez les marqueurs ou saisissez leurs coordonnées.'));
    },
    onSelect: (id) => select(id),
    onChange: (id, patch) => change((next) => Object.assign(next.fields.find((f) => f.id === id), patch)),
    onViewChange: (view) => {
      if (loading) return;
      project.map = view;
      updateBasemaps();
      scheduleSave();
    },
    onStatus: (message, type, format = () => message) => {
      setStatus($('map-status'), format);
      if (type === 'warning' || type === 'error') notify(message, type);
    },
    onModeChange: (drawing) => {
      $('draw-instruction').hidden = !drawing;
      $('draw-field').setAttribute('aria-pressed', String(drawing));
      setStatus($('draw-field'), () => drawing ? translate('Dessin en cours…') : translate('＋ Dessiner un champ'));
      if (!drawing) setStatus($('map-status'), () => translate('Déplacer : centre · Redimensionner : angles · Orienter : poignée ronde'));
    }
  });

  // Relief data arrive after the last render: refresh the zone map too.
  const reliefUI = SolarReliefUI(change, () => { invalidateResults(); zonesUI?.sync(project); });
  const buildingUI=SolarBuildingUI(editor,change,()=>{invalidateResults();renderFacade();});
  const zonesUI = globalThis.SolarZonesUI?.(editor, () => reliefUI.data());
  const directionsUI = globalThis.SolarDirectionsUI?.();

  function snapshot() { return { project: Model.cloneProject(project), selectedId, selectedObserverId }; }
  function selectedField() { return project.fields.find((field) => field.id === selectedId); }

  function change(mutator, nextSelection, group = null, affectsCalculation = true) {
    lastChangeError = '';
    const before = snapshot();
    const draft = Model.cloneProject(project);
    try {
      mutator(draft);
      SolarTerrain.prepareChange(project, draft);
      const validated = Model.validateProject(draft);
      if (JSON.stringify(validated) === JSON.stringify(project)) return true;
      project = Model.touch(validated);
      if (affectsCalculation) invalidateResults();
      if (!group || editGroup !== group) undoStack.push(before);
      editGroup = group;
      if (undoStack.length > 80) undoStack.shift();
      redoStack.length = 0;
      if (nextSelection !== undefined) selectedId = nextSelection;
      if (!selectedField()) selectedId = project.fields.at(-1)?.id || null;
      render(Boolean(group));
      scheduleSave();
      return true;
    } catch (error) {
      lastChangeError = translate(error.message);
      notify(translate(error.message), 'error');
      editor.render(project.fields, selectedId);
      editor.renderObservers(project.observers, selectedObserverId);
      return false;
    }
  }

  function select(id) {
    if (!project.fields.some((field) => field.id === id)) return;
    selectedId = id;
    render();
  }

  function addField(geometry) {
    if (project.fields.length >= Model.LIMITS.maxFields) { notify(translate('La limite de 200 champs est atteinte.'), 'warning'); return; }
    let field;
    try { field = Object.assign(Model.createField(geometry.center, project.fields.length), geometry); }
    catch (error) { notify(translate(error.message), 'error'); return; }
    const names = new Set(project.fields.map((item) => item.name));
    let index = project.fields.length + 1;
    while (names.has(translate('Champ solaire ') + index)) index++;
    field.name = translate('Champ solaire ') + index;
    const added = change((next) => next.fields.push(field), field.id);
    if (added) notify(field.name + translate(' ajouté. Ajustez ses propriétés ou ses poignées.'));
    return added;
  }

  function updateBasemaps() {
    document.querySelectorAll('[data-basemap]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.basemap === project.map.basemap)));
  }

  function renderList() {
    $('field-count').textContent = project.fields.length;
    $('list-count').textContent = project.fields.length;
    const area = project.fields.reduce((sum, field) => sum + Geometry.area(field), 0);
    $('total-area').replaceChildren(document.createTextNode(number(area, 0) + ' '));
    const unit = document.createElement('small');
    unit.textContent = 'm²';
    $('total-area').append(unit);
    $('empty-list').hidden = project.fields.length > 0;
    const fragment = document.createDocumentFragment();
    project.fields.forEach((field, index) => {
      const button = document.createElement('button');
      button.className = 'field-item';
      button.type = 'button';
      button.setAttribute('aria-pressed', String(field.id === selectedId));
      button.setAttribute('aria-label', translate('Sélectionner ') + field.name);
      const swatch = document.createElement('span');
      swatch.className = 'color-swatch';
      swatch.style.backgroundColor = field.color;
      const copy = document.createElement('span');
      copy.className = 'field-item-copy';
      const title = document.createElement('strong');
      title.textContent = field.name;
      const subtitle = document.createElement('small');
      subtitle.textContent = number(field.widthM) + ' × ' + number(field.lengthM) + ' m · ' + number(field.azimuthDeg) + '°';
      copy.append(title, subtitle);
      const badge = document.createElement('span');
      badge.className = 'field-index';
      badge.textContent = String(index + 1).padStart(2, '0');
      button.append(swatch, copy, badge);
      button.addEventListener('click', () => {
        select(field.id);
        // List buttons are rebuilt; retain keyboard focus on the replacement.
        $('field-list').children[index]?.focus({ preventScroll: true });
      });
      fragment.append(button);
    });
    $('field-list').replaceChildren(fragment);
  }

  const controls = {
    name: 'field-name', color: 'field-color', widthM: 'field-width', lengthM: 'field-length',
    azimuthDeg: 'field-azimuth', inclinationDeg: 'field-inclination', heightM: 'field-height',
    terrainAltitudeM: 'field-altitude', beamSpreadDeg: 'field-beam', geometryConfirmed: 'field-confirmed', lat: 'field-lat', lng: 'field-lng', notes: 'field-notes'
  };
  // The model is the single source of validation limits for UI and imported files.
  $('project-name').maxLength = Model.LIMITS.maxProjectNameLength;
  $('field-inclination').max = Model.LIMITS.maxInclinationDeg;
  $('field-height').max = Model.LIMITS.maxHeightM;
  $('field-notes').maxLength = Model.LIMITS.maxNotesLength;

  function render(preserveInput = false) {
    const field = selectedField();
    if (!preserveInput || document.activeElement !== $('project-name')) $('project-name').value = project.name;
    $('undo').disabled = undoStack.length === 0;
    $('redo').disabled = redoStack.length === 0;
    $('fit-fields').disabled = project.fields.length === 0 && project.observers.length === 0;
    $('draw-field').disabled = project.fields.length >= Model.LIMITS.maxFields;
    $('add-center').disabled = project.fields.length >= Model.LIMITS.maxFields;
    $('empty-inspector').hidden = Boolean(field);
    $('field-form').hidden = !field;
    if (!preserveInput || !Object.values(controls).some((id) => document.activeElement === $(id) && !$(id).checkValidity())) $('field-error').hidden = true;
    $('selected-indicator').style.backgroundColor = field?.color || '';
    renderList();
    if (field) {
      for (const [key, id] of Object.entries(controls)) {
        const value = key === 'lat' || key === 'lng' ? field.center[key] : field[key];
        if (key === 'geometryConfirmed') { $(id).checked = value; continue; }
        if (!preserveInput || document.activeElement !== $(id)) {
          $(id).value = value === null ? '' : typeof value === 'number' ? String(Number(value.toFixed(key === 'lat' || key === 'lng' ? 7 : 3))) : value;
          $(id).setCustomValidity('');
        }
      }
      $('field-area').textContent = number(Geometry.area(field)) + ' m²';
      $('duplicate-field').disabled = project.fields.length >= Model.LIMITS.maxFields;
    }
    updateBasemaps();
    editor.renderMeasurements(project.measurements);
    editor.render(project.fields, selectedId);
    renderObservers(preserveInput);
    renderSurface(field);
    renderSimulation();
    annualUI?.sync(project);
    zonesUI?.sync(project);
    directionsUI?.sync(project, selectedId);
    renderResults();
    terrain?.sync();
    buildingUI.sync(project,selectedId);
    renderFacade();
    reliefUI.sync(project);
  }

  $('field-form').addEventListener('submit', (event) => event.preventDefault());
  function applyFieldInput(event) {
    const input = event.target;
    invalidateResults();
    const key = input.name;
    if (!Object.hasOwn(controls, key) || !selectedField()) return;
    if (['terrainAltitudeM', 'lat', 'lng'].includes(key)) terrain?.pause('field', selectedId);
    input.setCustomValidity('');
    if (key === 'name' && !input.value.trim()) input.setCustomValidity(translate('Le nom ne peut pas être vide.'));
    if (!input.checkValidity() || ((key === 'name') && !input.value.trim())) {
      $('field-error').textContent = translate('Cette valeur n’a pas été enregistrée. ') + (input.validationMessage || translate('Le nom ne peut pas être vide.'));
      $('field-error').hidden = false;
      if (event.type === 'change') input.reportValidity();
      return;
    }
    const isText = ['name', 'color', 'notes'].includes(key);
    const optional = ['inclinationDeg', 'heightM', 'terrainAltitudeM'].includes(key);
    const value = key === 'geometryConfirmed' ? input.checked : isText ? input.value : optional && input.value === '' ? null : input.valueAsNumber;
    $('field-error').hidden = true;
    const result = change((next) => {
      const field = next.fields.find((item) => item.id === selectedId);
      if (key === 'lat' || key === 'lng') field.center[key] = value;
      else {
        field[key] = value;
        if (key === 'terrainAltitudeM') field.terrainAltitudeInfo = { source: 'manual' };
      }
    }, undefined, selectedId + ':' + input.id);
    if (!result) {
      input.setCustomValidity(lastChangeError);
      $('field-error').textContent = translate('Cette valeur n’a pas été enregistrée. ') + lastChangeError;
      $('field-error').hidden = false;
    }
    if (result && ['lat', 'lng'].includes(key)) terrain?.resume('field', selectedId);
  }
  $('field-form').addEventListener('input', applyFieldInput);
  $('field-form').addEventListener('change', applyFieldInput);
  $('field-form').addEventListener('focusout', () => { editGroup = null; });

  function applyProjectName(event) {
    if (!event.target.value.trim()) {
      if (event.type === 'change') { event.target.value = project.name; notify(translate('Le nom du projet ne peut pas être vide.'), 'warning'); }
      return;
    }
    change((next) => { next.name = event.target.value; }, undefined, 'project-name');
  }
  $('project-name').addEventListener('input', applyProjectName);
  $('project-name').addEventListener('change', applyProjectName);
  $('project-name').addEventListener('focusout', () => { editGroup = null; });
  $('measure-distance').addEventListener('click', () => {
    if (editor.measuring) editor.cancelDraw();
    else editor.startMeasurement();
    $('map').focus({ preventScroll: true });
  });
  $('draw-field').addEventListener('click', () => {
    if (editor.drawing) editor.cancelDraw();
    else { editor.startDraw(); $('map').scrollIntoView({ block: 'nearest' }); }
  });
  $('cancel-draw').addEventListener('click', () => editor.cancelDraw());
  $('add-center').addEventListener('click', () => {
    editor.cancelDraw();
    if (addField({ center: editor.getView().center }) && selectedField()) editor.focusField(selectedField());
  });
  $('duplicate-field').addEventListener('click', () => {
    const field = selectedField();
    if (!field) return;
    let duplicate;
    try { duplicate = Model.duplicateField(field, project.fields.length, project.fields); }
    catch (error) { notify(translate(error.message), 'error'); return; }
    if (change((next) => next.fields.push(duplicate), duplicate.id)) {
      editor.focusField(duplicate);
      notify(translate('Champ dupliqué dans un emplacement libre à l’est.'));
    }
  });
  $('delete-field').addEventListener('click', () => {
    const field = selectedField();
    if (!field) return;
    editor.cancelDraw();
    if (change((next) => { next.fields = next.fields.filter((item) => item.id !== field.id); })) {
      notify(field.name + translate(' supprimé. Vous pouvez annuler cette action.'));
      (selectedField() ? $('field-name') : $('draw-field')).focus({ preventScroll: true });
    }
  });
  $('focus-field').addEventListener('click', () => { if (selectedField()) editor.focusField(selectedField()); });
  $('fit-fields').addEventListener('click', () => editor.fitAll(project.fields, project.observers));
  function rotate(delta) {
    if (selectedField()) change((next) => {
      const field = next.fields.find((item) => item.id === selectedId);
      field.azimuthDeg = Geometry.normalizeAngle(field.azimuthDeg + delta);
    });
  }
  $('rotate-minus').addEventListener('click', () => rotate(-5));
  $('rotate-plus').addEventListener('click', () => rotate(5));
  document.querySelectorAll('[data-basemap]').forEach((button) => button.addEventListener('click', () => {
    editor.setBasemap(button.dataset.basemap);
    setStatus($('map-status'), () => button.dataset.basemap === 'blank' ? translate('Sans fond · dessin et édition disponibles hors ligne') : translate('Fond swisstopo · connexion Internet requise'));
  }));

  function travel(from, to) {
    if (!from.length) return;
    editor.cancelDraw();
    editGroup = null;
    to.push(snapshot());
    const entry = from.pop();
    terrain?.cancelAll();
    project = entry.project;
    selectedId = entry.selectedId;
    selectedObserverId = entry.selectedObserverId;
    invalidateResults();
    editor.setView(project.map);
    render();
    scheduleSave();
    notify(from === undoStack ? translate('Modification annulée.') : translate('Modification rétablie.'));
    terrain?.resumeAll();
  }
  $('undo').addEventListener('click', () => travel(undoStack, redoStack));
  $('redo').addEventListener('click', () => travel(redoStack, undoStack));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      editor.cancelDraw();
      $('search-results').hidden = true;
    }
    if (event.target.closest('input, textarea, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
    if (event.target === $('map') && ['Delete', 'Backspace'].includes(event.key) && editor.selectedMeasurement !== null) {
      event.preventDefault();
      const index = editor.selectedMeasurement;
      editor.selectMeasurement(null);
      change((next) => next.measurements.splice(index, 1), undefined, null, false);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) travel(redoStack, undoStack); else travel(undoStack, redoStack);
    }
  });

  function confirmReplacement(title, description) {
    return new Promise((resolve) => {
      const dialog = $('confirm-dialog');
      $('confirm-title').textContent = title;
      $('confirm-description').textContent = description;
      $('confirm-accept').onclick = () => dialog.close('yes');
      $('confirm-cancel').onclick = () => dialog.close('no');
      dialog.returnValue = '';
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true });
      dialog.showModal();
    });
  }

  function replaceProject(next) {
    editor.cancelDraw();
    terrain?.cancelAll();
    editGroup = null;
    undoStack.push(snapshot());
    if (undoStack.length > 80) undoStack.shift();
    redoStack.length = 0;
    project = next;
    selectedObserverId = next.observers[0]?.id || null;
    invalidateResults();
    selectedId = next.fields[0]?.id || null;
    editor.setView(project.map);
    render();
    scheduleSave();
    terrain?.resumeAll();
  }

  $('new-project').addEventListener('click', async () => {
    if ((project.fields.length || project.observers.length || project.measurements.length || storageBlocked) && !await confirmReplacement(translate('Créer un nouveau projet ?'), translate('Le projet affiché sera remplacé. Exportez-le d’abord si vous voulez le garder dans un fichier. Vous pourrez revenir au projet précédent avec Annuler pendant cette session.'))) return;
    storageBlocked = false;
    replaceProject(Model.createProject());
    notify(translate('Nouveau projet créé.'));
  });
  $('export-project').addEventListener('click', () => {
    if (!$('field-form').hidden && !$('field-form').reportValidity()) return;
    if (!$('observer-form').hidden && !$('observer-form').reportValidity()) return;
    try {
      const payload = Model.serialize(project);
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const slug = project.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'projet-solaire';
      link.download = slug + '.siona-solar.json';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      notify(translate('Export du projet préparé. Conservez le fichier JSON pour le rouvrir.'));
    } catch (error) { notify(translate(error.message), 'error'); }
  });
  $('import-project').addEventListener('click', () => $('import-file').click());
  $('recover-project').hidden = !storageBlocked || !savedOriginal;
  $('recover-project').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([savedOriginal], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sauvegarde-originale.siona-solar.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
  $('import-file').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > Model.LIMITS.maxFileBytes) throw new Error(translate('Le fichier dépasse la taille maximale de 5 Mo.'));
      const next = Model.parse(await file.text());
      if ((project.fields.length || project.observers.length || project.measurements.length) && !await confirmReplacement(translate('Ouvrir « ') + next.name + translate(' » ?'), translate('Nombre de champs dans ce projet : ') + next.fields.length + translate('. Ce projet remplacera le projet affiché. Vous pourrez annuler pendant cette session.'))) return;
      replaceProject(next);
      notify(translate('Projet ouvert. Nombre de champs : ') + next.fields.length + '.');
    } catch (error) { notify(translate('Import impossible : ') + translate(error.message) + translate(' Le projet actuel est conservé.'), 'error'); }
  });

  $('search-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const query = $('location-search').value.trim();
    if (query.length < 2) { $('location-search').focus(); return; }
    searchController?.abort();
    searchController = new AbortController();
    const controller = searchController;
    const sequence = ++searchSequence;
    const results = $('search-results');
    const status = document.createElement('p');
    status.textContent = translate('Recherche en cours…');
    results.replaceChildren(status);
    results.hidden = false;
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const params = new URLSearchParams({ type: 'locations', searchText: query, lang: globalThis.SolarI18n?.language || 'fr', limit: '6', sr: '4326' });
      const response = await fetch('https://api3.geo.admin.ch/rest/services/api/SearchServer?' + params, { signal: controller.signal });
      if (!response.ok) throw new Error(translate('Service de recherche indisponible.'));
      const data = await response.json();
      if (sequence !== searchSequence) return;
      if (!Array.isArray(data.results)) throw new Error(translate('Réponse de recherche incomplète.'));
      results.replaceChildren();
      for (const result of data.results) {
        const attrs = result.attrs || {};
        const lat = Number(attrs.lat);
        const lng = Number(attrs.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 45 || lat > 49 || lng < 5 || lng > 11.5) continue;
        // The API returns highlighted HTML; extract text, never inject remote markup into the page.
        const label = new DOMParser().parseFromString(String(attrs.label || attrs.detail || query), 'text/html').body.textContent;
        const button = document.createElement('button');
        button.className = 'search-result';
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', () => {
          editor.map.setView([lat, lng], attrs.origin === 'address' ? 19 : 17, { animate: false });
          $('location-search').value = label;
          results.hidden = true;
          $('map').focus({ preventScroll: true });
        });
        results.append(button);
      }
      if (!results.childElementCount) { status.textContent = translate('Aucun résultat. Essayez une localité ou une adresse suisse.'); results.append(status); }
    } catch (error) {
      if (sequence !== searchSequence) return;
      status.textContent = translate('Recherche indisponible. Vérifiez votre connexion ou déplacez directement la carte.');
      results.replaceChildren(status);
    } finally { clearTimeout(timeout); }
  });
  $('location-search').addEventListener('input', () => {
    searchController?.abort();
    searchSequence++;
    $('search-results').hidden = true;
  });
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('#search-form, #search-results')) $('search-results').hidden = true;
  });

  function selectedObserver() { return project.observers.find((o) => o.id === selectedObserverId); }

  function addObserver(position) {
    if (project.observers.length >= Model.LIMITS.maxObservers) { notify(translate('La limite de 100 observateurs est atteinte.'), 'warning'); return; }
    const observer = Model.createObserver(position, project.observers.length);
    if (change((next) => next.observers.push(observer))) {
      selectedObserverId = observer.id; render();
      notify(translate('Point ajouté. Son altitude est en cours de recherche ; indiquez la hauteur du point observé.')); $('observer-name').focus({ preventScroll: true });
    }
  }
  const observerControls = { name: 'observer-name', lat: 'observer-lat', lng: 'observer-lng', terrainAltitudeM: 'observer-altitude', heightM: 'observer-height', facadeAzimuthDeg: 'observer-facade' };
  function renderObservers(preserveInput) {
    if (!selectedObserver()) selectedObserverId = project.observers.at(-1)?.id || null;
    const observer = selectedObserver();
    $('observer-count').textContent = project.observers.length;
    $('observer-empty').hidden = Boolean(project.observers.length);
    $('observer-no-selection').hidden = Boolean(observer);
    $('observer-form').hidden = !observer;
    if (!preserveInput || !Object.values(observerControls).some((id) => document.activeElement === $(id) && !$(id).checkValidity())) $('observer-error').hidden = true;
    $('place-observer').disabled = project.observers.length >= Model.LIMITS.maxObservers;
    $('observer-center').disabled = project.observers.length >= Model.LIMITS.maxObservers;
    $('observer-list').replaceChildren(...project.observers.map((o, index) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'observer-item';
      button.textContent = (index + 1) + ' · ' + o.name;
      button.setAttribute('aria-pressed', String(o.id === selectedObserverId));
      button.addEventListener('click', () => {
        selectedObserverId = o.id; render();
        $('observer-list').children[index]?.focus({ preventScroll: true });
      });
      return button;
    }));
    if (observer) for (const [key, id] of Object.entries(observerControls)) {
      const value = ['lat', 'lng'].includes(key) ? observer.center[key] : observer[key];
      if (!preserveInput || document.activeElement !== $(id)) {
        $(id).value = value === null || value === undefined ? '' : key === 'facadeAzimuthDeg' ? Number(value.toFixed(1)) : value;
        $(id).setCustomValidity('');
      }
    }
    editor.renderObservers(project.observers, selectedObserverId);
  }
  let wall = null;
  function renderFacade() {
    const observer = selectedObserver(), facade = Facade.defined(observer);
    $('observer-view').value = facade ? 'facade' : 'free';
    $('observer-facade-field').hidden = !facade;
    // A hidden required input would block the form validation.
    $('observer-facade').disabled = !facade;
    wall = observer ? buildingUI.wall(observer) : null;
    const show = Boolean(wall && (wall.inside || facade));
    $('observer-wall').hidden = !show;
    if (!show) return;
    const degrees = number(wall.azimuthDeg, 0) + '°';
    $('observer-wall-status').classList.toggle('observer-inside', wall.inside);
    $('observer-wall-status').textContent = wall.inside
      ? translate('Ce point est à l’intérieur d’un bâtiment 3D : ses murs cachent les reflets. Mur proposé, orienté à ') + degrees + '.'
      : translate('Mur 3D le plus proche : ') + number(wall.distanceM, 1) + translate(' m, orienté à ') + degrees + '.';
    $('observer-wall-use').textContent = translate(wall.inside ? 'Placer devant ce mur' : 'Reprendre cette orientation');
    $('observer-wall-use').hidden = !wall.inside && Facade.difference(wall.azimuthDeg, observer.facadeAzimuthDeg) < 0.5;
  }
  function changeObserver(mutator) {
    const id = selectedObserverId;
    return change((next) => mutator(next.observers.find((o) => o.id === id)));
  }
  // Without a 3D wall, start facing the nearest field: this hides none of it.
  function suggestedFacade(observer) {
    if (wall) return wall.azimuthDeg;
    const gap = (field) => { const d = Geometry.localOffset(observer.center, field.center); return Math.hypot(d.eastM, d.northM); };
    const field = project.fields.slice().sort((a, b) => gap(a) - gap(b))[0];
    return field ? Geometry.bearing(observer.center, field.center) : 180;
  }
  $('observer-view').addEventListener('change', () => {
    const observer = selectedObserver();
    if (!observer) return;
    const azimuth = Math.round(suggestedFacade(observer)) % 360;
    if ($('observer-view').value !== 'facade') changeObserver((o) => { delete o.facadeAzimuthDeg; });
    else if (changeObserver((o) => { o.facadeAzimuthDeg = azimuth; })) notify(translate('Fenêtre en façade : vérifiez l’orientation proposée.'));
  });
  $('observer-wall-use').addEventListener('click', () => {
    if (!wall) return;
    const { inside, center, azimuthDeg } = wall;
    const moved = changeObserver((o) => {
      o.facadeAzimuthDeg = Number(azimuthDeg.toFixed(1));
      if (inside) o.center = center;
    }) && inside;
    if (moved) notify(translate('Point placé devant un mur orienté à ') + number(azimuthDeg, 0) + translate('°. Vérifiez que c’est la bonne fenêtre, sinon déplacez-le.'));
  });
  $('place-observer').addEventListener('click', () => {
    if (editor.placingObserver) editor.cancelObserverPlacement(); else editor.startObserverPlacement();
  });
  $('observer-center').addEventListener('click', () => { editor.cancelDraw(); addObserver(editor.getView().center); });
  $('observer-form').addEventListener('submit', (event) => event.preventDefault());
  function applyObserverInput(event) {
    const input = event.target, key = input.name;
    if (!Object.hasOwn(observerControls, key) || !selectedObserver()) return;
    if (['terrainAltitudeM', 'lat', 'lng'].includes(key)) terrain?.pause('observer', selectedObserverId);
    invalidateResults();
    input.setCustomValidity('');
    if (key === 'name' && !input.value.trim()) input.setCustomValidity(translate('Le nom ne peut pas être vide.'));
    if (!input.checkValidity()) {
      $('observer-error').textContent = translate('Valeur non enregistrée : ') + input.validationMessage;
      $('observer-error').hidden = false;
      return;
    }
    const value = key === 'name' ? input.value : input.value === '' ? null : input.valueAsNumber;
    const result = change((next) => {
      const o = next.observers.find((item) => item.id === selectedObserverId);
      if (['lat', 'lng'].includes(key)) o.center[key] = value;
      else {
        o[key] = value;
        if (key === 'terrainAltitudeM') o.terrainAltitudeInfo = { source: 'manual' };
      }
    }, undefined, selectedObserverId + ':' + input.id);
    if (!result) {
      input.setCustomValidity(lastChangeError);
      $('observer-error').textContent = translate('Valeur non enregistrée : ') + lastChangeError;
      $('observer-error').hidden = false;
    }
    if (result && ['lat', 'lng'].includes(key)) terrain?.resume('observer', selectedObserverId);
  }
  $('observer-form').addEventListener('input', applyObserverInput);
  $('observer-form').addEventListener('change', applyObserverInput);
  $('observer-form').addEventListener('focusout', () => { editGroup = null; });
  $('focus-observer').addEventListener('click', () => { if (selectedObserver()) editor.map.setView(selectedObserver().center, 19); });
  $('delete-observer').addEventListener('click', () => {
    if (selectedObserver()) change((next) => { next.observers = next.observers.filter((o) => o.id !== selectedObserverId); });
  });

  function renderSurface(field) {
    $('surface-preview').replaceChildren();
    if (!field) return;
    try {
      const panel = Reflection.surface(field);
      $('surface-summary').textContent = translate('Surface inclinée : ') + number(panel.areaM2) + translate(' m². Cotes des coins : ') + number(panel.minHeightM) + translate(' à ') + number(panel.maxHeightM) + translate(' m au-dessus de la référence terrain au centre.');
      if (panel.minHeightM < 0) $('surface-summary').textContent += translate(' Un coin est sous cette référence : vérifiez les hauteurs et la pente du terrain.');
      const svg = $('surface-preview'), ns = 'http://www.w3.org/2000/svg';
      const dy = Math.min(75, Math.tan(field.inclinationDeg * Math.PI / 180) * 210);
      const line = document.createElementNS(ns, 'line');
      for (const [key, value] of Object.entries({ x1: 30, y1: 80 - dy / 2, x2: 240, y2: 80 + dy / 2, stroke: field.color, 'stroke-width': 6 })) line.setAttribute(key, value);
      svg.append(line);
      for (const [x, y, label] of [[20, 22, translate('Côté haut')], [185, 140, translate('Côté bas →')], [88, 22, number(field.inclinationDeg) + translate('° · coupe indicative')]]) {
        const text = document.createElementNS(ns, 'text'); text.setAttribute('x', x); text.setAttribute('y', y); text.textContent = label; svg.append(text);
      }
    } catch (error) { $('surface-summary').textContent = translate(error.message); }
  }

  function invalidateResults() {
    annualUI?.invalidate();
    const hadResult = Boolean(lastResult);
    lastResult = null;
    $('calculation-results').hidden = true;
    if (hadResult) setStatus($('calculation-status'), () => translate('Les entrées ont changé. Relancez le calcul pour actualiser les résultats.'));
    editor.reflectionLayer.clearLayers();
  }
  function renderSimulation() {
    if (document.activeElement !== $('simulation-time')) {
      $('simulation-time').value = Sun.zurichInput(project.simulation.instantUTC);
      $('simulation-time').setCustomValidity('');
      $('time-error').hidden = true;
    }
    const occurrences = Sun.resolveZurich($('simulation-time').value);
    $('time-occurrence-label').hidden = occurrences.length !== 2;
    if (occurrences.length === 2) $('time-occurrence').value = String(Math.max(0, occurrences.indexOf(project.simulation.instantUTC)));
    $('calculate').disabled = project.fields.length === 0;
  }
  function applyTime() {
    invalidateResults();
    const input = $('simulation-time'); input.setCustomValidity('');
    const choices = Sun.resolveZurich(input.value);
    const wasRepeated = !$('time-occurrence-label').hidden;
    $('time-occurrence-label').hidden = choices.length !== 2;
    if (!wasRepeated) $('time-occurrence').value = '0';
    if (!choices.length || !input.checkValidity()) {
      const message = translate('Date invalide, ou heure qui n’existe pas en Suisse (passage à l’heure d’été). Années possibles : 1901 à 2099.');
      input.setCustomValidity(message); $('time-error').textContent = message; $('time-error').hidden = false;
      return false;
    }
    $('time-error').hidden = true;
    return change((next) => { next.simulation.instantUTC = choices[choices.length === 2 ? Number($('time-occurrence').value) : 0]; });
  }
  $('simulation-time').addEventListener('input', () => { invalidateResults(); $('simulation-time').setCustomValidity(''); });
  $('simulation-time').addEventListener('change', applyTime);
  $('time-occurrence').addEventListener('change', applyTime);
  $('time-now').addEventListener('click', () => {
    $('simulation-time').setCustomValidity(''); $('time-error').hidden = true;
    change((next) => { next.simulation.instantUTC = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(); });
  });
  function renderResults() {
    if (!lastResult || lastResult.signature !== Reflection.signature(project)) {
      $('calculation-results').hidden = true; editor.reflectionLayer.clearLayers(); return;
    }
    $('calculation-results').hidden = false;
    const hits = lastResult.rows.filter((r) => r.status === 'potential').length;
    const doubles = lastResult.rows.filter((r) => r.status === 'double').length;
    const unresolved = lastResult.rows.filter((r) => !['potential', 'double', 'clear'].includes(r.status)).length;
    const stamp = new Intl.DateTimeFormat(globalThis.SolarI18n?.language === 'en' ? 'en-CH' : 'fr-CH',
      { timeZone: 'Europe/Zurich', dateStyle: 'medium', timeStyle: 'long' }).format(new Date(lastResult.instantUTC));
    const completeness = lastResult.complete ? translate('Tous les couples ont été calculés.') :
      translate('Calcul incomplet : ') + (unresolved ? translate('Couples à vérifier : ') + unresolved + '.' : translate('ajoutez un point d’observation.'));
    $('calculation-status').textContent = translate('Calcul du ') + stamp + ' · ' +
      translate('Couples champ–observateur avec réflexion potentielle : ') + hits + '. ' +
      (doubles ? translate('Couples en double éblouissement, exclus de l’évaluation : ') + doubles + '. ' : '') + completeness;
    $('sun-summary').replaceChildren(...lastResult.fields.map((data) => {
      const card = document.createElement('p');
      const field = project.fields.find((f) => f.id === data.id);
      card.textContent = field.name + translate(' · Soleil : azimut ') + number(data.sun.azimuthDeg, 2) + translate('°, hauteur ') + number(data.sun.elevationDeg, 2) + '°.';
      if (data.error) card.textContent += ' ' + translate(data.error);
      else if (data.reflected && data.sun.elevationDeg > data.sun.radiusDeg && data.panel.normal.reduce((sum, x, i) => sum + x * data.sun.vector[i], 0) > Math.sin(data.sun.radiusDeg * Math.PI / 180)) card.textContent += translate(' Reflet central : hauteur ') + number(Math.asin(Math.max(-1, Math.min(1, data.reflected[2]))) * 180 / Math.PI, 2) + '°.';
      else card.textContent += translate(' Centre solaire sous l’horizon ou éclairage rasant. Voir le résultat par observateur.');
      return card;
    }));
    const fieldNames = new Map(project.fields.map((f) => [f.id, f.name]));
    const observerNames = new Map(project.observers.map((o) => [o.id, o.name]));
    $('reflection-rows').replaceChildren(...lastResult.rows.map((row) => {
      const tr = document.createElement('tr'); tr.className = 'result-' + row.status;
      const values = [fieldNames.get(row.fieldId), observerNames.get(row.observerId), translate(row.message),
        Number.isFinite(row.separationDeg) ? number(row.separationDeg, 3) + '° / ' + number(row.halfAngleDeg, 3) + '°' : '—'];
      for (const value of values) { const td = document.createElement('td'); td.textContent = value; tr.append(td); }
      return tr;
    }));
    editor.showReflections(lastResult, project.fields, project.observers, selectedId);
  }
  $('simulation-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!$('field-form').hidden && !$('field-form').reportValidity()) return;
    if (!$('observer-form').hidden && !$('observer-form').reportValidity()) return;
    if (!applyTime()) return;
    editor.cancelDraw();
    try { lastResult = Reflection.calculate({...Model.validateProject(project),buildingData:buildingUI.data(),reliefData:reliefUI.data()}); renderResults(); }
    catch (error) {
      invalidateResults();
      setStatus($('calculation-status'), () => translate('Calcul impossible : ') + translate(error.message));
    }
  });

  function renderAltitudeStatus() {
    for (const kind of ['field', 'observer']) {
      const object = kind === 'field' ? selectedField() : selectedObserver();
      const status = $(kind + '-altitude-status'), button = $(kind + '-altitude-auto');
      if (!object) { status.textContent = ''; button.disabled = true; continue; }
      const job = terrain?.status(kind, object.id);
      button.disabled = job?.state === 'queued' || job?.state === 'loading';
      status.classList.toggle('terrain-unavailable', ['error', 'outside'].includes(job?.state));
      status.title = '';
      if (job?.state === 'loading' || job?.state === 'queued') status.textContent = translate('Recherche de l’altitude du terrain…');
      else if (job?.state === 'error' || job?.state === 'outside') {
        status.textContent = job.httpStatus ? translate('Service swisstopo indisponible (HTTP ') + job.httpStatus + ').' : translate(job.message);
      } else if (job?.state === 'paused') status.textContent = translate('Saisie en cours · recherche suspendue.');
      else if (object.terrainAltitudeInfo?.source === 'swisstopo') {
        status.textContent = translate('Terrain LN02 · swisstopo');
        status.title = translate('Récupéré le ') + new Intl.DateTimeFormat(globalThis.SolarI18n?.language === 'en' ? 'en-CH' : 'fr-CH', { timeZone: 'Europe/Zurich', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(object.terrainAltitudeInfo.retrievedAt));
      } else if (object.terrainAltitudeInfo?.source === 'manual') status.textContent = object.terrainAltitudeM === null ? translate('Saisie manuelle · altitude non renseignée.') : translate('Altitude saisie manuellement.');
      else status.textContent = object.terrainAltitudeM === null ? translate('Altitude du terrain non renseignée.') : translate('Altitude conservée du projet · modifiable.');
    }
  }
  function applyTerrainAltitude(kind, objectId, position, result) {
    const list = kind === 'field' ? 'fields' : 'observers';
    const object = project[list].find((o) => o.id === objectId);
    if (!object || !SolarTerrain.samePosition(object.center, position) || object.terrainAltitudeM !== null || object.terrainAltitudeInfo) return false;
    const next = Model.cloneProject(project), target = next[list].find((o) => o.id === objectId);
    target.terrainAltitudeM = result.heightM;
    target.terrainAltitudeInfo = { source: 'swisstopo', center: { ...position }, retrievedAt: result.retrievedAt };
    // Complete the initiating edit without adding an independent Undo step.
    project = Model.touch(Model.validateProject(next));
    invalidateResults(); render(true); scheduleSave(); return true;
  }
  for (const kind of ['field', 'observer']) $(kind + '-altitude-auto').addEventListener('click', () => {
    const object = kind === 'field' ? selectedField() : selectedObserver();
    if (!object) return;
    $(kind + '-altitude').setCustomValidity('');
    terrain.pause(kind, object.id);
    if (change((next) => {
      const target = next[kind === 'field' ? 'fields' : 'observers'].find((o) => o.id === object.id);
      target.terrainAltitudeM = null; target.terrainAltitudeInfo = null;
    })) terrain.retry(kind, object.id);
  });

  // « ? » buttons unfold the longer explanation placed right after their short line.
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('.help-button');
    if (!button) return;
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    $(button.getAttribute('aria-controls')).hidden = !open;
  });
  function openHelp() { $('help-dialog').showModal(); }
  $('help-open').addEventListener('click', openHelp);
  $('help-empty').addEventListener('click', openHelp);
  $('help-close').addEventListener('click', () => $('help-dialog').close());
  window.addEventListener('pagehide', save);
  const resize = new ResizeObserver(() => editor.map.invalidateSize({ pan: false }));
  resize.observe($('map'));
  annualUI = new SolarAnnualUI({
    getProject: () => project,
    getBuildings: buildingUI.data,
    getRelief: reliefUI.data,
    setYear: (year) => change((next) => { next.simulation.annualYear = year; }),
    setDoubleGlare: (deg) => change((next) => {
      if (deg === 20) delete next.simulation.doubleGlareDeg; else next.simulation.doubleGlareDeg = deg;
    }),
    validateInputs: () => ($('field-form').hidden || $('field-form').reportValidity()) && ($('observer-form').hidden || $('observer-form').reportValidity())
  });
  terrain = SolarTerrain.createController({ lookup: SolarTerrain.createService(), getProject: () => project,
    apply: applyTerrainAltitude, onState: renderAltitudeStatus });
  window.addEventListener('pagehide', () => terrain.cancelAll());
  window.addEventListener('pageshow', () => terrain.sync());
  window.addEventListener('solar-languagechange', () => {
    buildingUI.sync(project,selectedId);
    renderFacade();
    reliefUI.sync(project);
    zonesUI?.sync(project, true);
    directionsUI?.sync(project, selectedId, true);
    // All study inputs, the map position, the undo stack and both results stay in memory.
    renderList();
    editor.render(project.fields, selectedId);
    renderSurface(selectedField());
    renderAltitudeStatus();
    renderResults();
    if (annualUI.result) annualUI.render();
    editor.refreshAttribution();
  });
  editor.setView(project.map);
  render();
  loading = false;
  if (startupMessage) notify(startupMessage, storageBlocked ? 'error' : 'info');
  if (storageBlocked) save();
  else setStatus($('save-status'), () => translate('✓ Sauvegarde automatique dans ce navigateur'));
})();
