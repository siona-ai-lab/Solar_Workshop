/* Versioned, validated data model. Unknown solar parameters remain null. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./geometry.js'));
  else root.SolarProject = factory(root.SolarGeometry);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Geometry) {
  'use strict';
  const translate = globalThis.SolarI18n?.t || ((key) => key);

  const COLORS = Object.freeze(['#087f8c', '#dc7053', '#527fc1', '#b18a2e', '#9273bc', '#568b62']);
  const LIMITS = Object.freeze({
    maxFields: 200,
    maxObservers: 100,
    maxFileBytes: 5_000_000,
    minDimensionM: 0.5,
    maxDimensionM: 2000,
    minLatitude: -80,
    maxLatitude: 80,
    minLongitude: -180,
    maxLongitude: 180,
    minZoom: 3,
    maxZoom: 22,
    maxInclinationDeg: 90,
    maxHeightM: 200,
    minTerrainAltitudeM: -500,
    maxTerrainAltitudeM: 9000,
    maxProjectNameLength: 160,
    maxFieldNameLength: 120,
    maxNotesLength: 4000
  });
  let counter = 0;

  function id(prefix) {
    const crypto = typeof globalThis !== 'undefined' && globalThis.crypto;
    if (crypto && typeof crypto.randomUUID === 'function') return prefix + '-' + crypto.randomUUID();
    counter += 1;
    return prefix + '-' + Date.now().toString(36) + '-' + counter.toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  function object(input, label) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(label + translate(' doit être un objet.'));
    return input;
  }

  function string(input, label, maxLength, allowEmpty) {
    if (typeof input !== 'string') throw new Error(label + translate(' doit être un texte.'));
    const result = input.trim();
    if (!allowEmpty && !result) throw new Error(label + translate(' ne peut pas être vide.'));
    if (result.length > maxLength) throw new Error(label + translate(' dépasse ') + maxLength + translate(' caractères.'));
    return result;
  }

  function number(input, label, min, max) {
    if (typeof input !== 'number' || !Number.isFinite(input)) throw new Error(label + translate(' doit être un nombre fini.'));
    if (input < min || input > max) throw new Error(label + translate(' doit être compris entre ') + min + translate(' et ') + max + '.');
    return input === 0 ? 0 : input;
  }

  function optionalNumber(input, label, min, max) {
    return input === null || input === undefined ? null : number(input, label, min, max);
  }

  function center(input, label) {
    object(input, label);
    return {
      lat: number(input.lat, label + translate(' : latitude'), LIMITS.minLatitude, LIMITS.maxLatitude),
      lng: number(input.lng, label + translate(' : longitude'), LIMITS.minLongitude, LIMITS.maxLongitude)
    };
  }

  function identifier(input, label) {
    const value = string(input, label, 100, false);
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)) throw new Error(label + translate(' contient des caractères non autorisés.'));
    return value;
  }

  function date(input, label) {
    const value = string(input, label, 40, false);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) throw new Error(label + translate(' doit être une date ISO en UTC.'));
    const stamp = new Date(value);
    if (!Number.isFinite(stamp.getTime()) || stamp.toISOString().slice(0, 19) !== value.slice(0, 19)) throw new Error(label + translate(' est invalide.'));
    return stamp.toISOString();
  }

  function palette(index) {
    const numeric = Number.isInteger(index) ? index : 0;
    return COLORS[((numeric % COLORS.length) + COLORS.length) % COLORS.length];
  }

  function createField(position, index) {
    index = Number.isInteger(index) && index >= 0 ? index : 0;
    return {
      id: id('field'),
      name: translate('Champ solaire ') + (index + 1),
      color: palette(index),
      center: center(position, translate('Le centre du champ')),
      widthM: 20,
      lengthM: 30,
      azimuthDeg: 180,
      inclinationDeg: null,
      heightM: null,
      terrainAltitudeM: null,
      terrainAltitudeInfo: null,
      beamSpreadDeg: 5,
      geometryConfirmed: true,
      notes: ''
    };
  }

  function createProject() {
    const now = new Date().toISOString();
    return {
      format: 'siona-solar-project',
      version: 2,
      id: id('project'),
      name: translate('Mon projet solaire'),
      createdAt: now,
      updatedAt: now,
      map: { center: { lat: 46.5197, lng: 6.6323 }, zoom: 18, basemap: 'aerial' },
      fields: [],
      observers: [],
      measurements: [],
      simulation: { instantUTC: now, annualYear: Math.max(1902, new Date(now).getUTCFullYear()) }
    };
  }

  function validateField(input, index) {
    const label = translate('Champ ') + (index + 1);
    object(input, label);
    const color = string(input.color, label + translate(' : couleur'), 7, false);
    if (!/^#[a-f0-9]{6}$/i.test(color)) throw new Error(label + translate(' : la couleur doit être au format #RRGGBB.'));
    return {
      id: identifier(input.id, label + translate(' : identifiant')),
      name: string(input.name, label + translate(' : nom'), LIMITS.maxFieldNameLength, false),
      color: color.toLowerCase(),
      ...(input.hostBuilding ? {hostBuilding:string(input.hostBuilding,label,300,false)} : {}),
      center: center(input.center, label + translate(' : centre')),
      widthM: number(input.widthM, label + translate(' : largeur'), LIMITS.minDimensionM, LIMITS.maxDimensionM),
      lengthM: number(input.lengthM, label + translate(' : longueur'), LIMITS.minDimensionM, LIMITS.maxDimensionM),
      azimuthDeg: Geometry.normalizeAngle(number(input.azimuthDeg, label + translate(' : azimut'), -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)),
      inclinationDeg: optionalNumber(input.inclinationDeg, label + translate(' : inclinaison'), 0, LIMITS.maxInclinationDeg),
      heightM: optionalNumber(input.heightM, label + translate(' : hauteur'), 0, LIMITS.maxHeightM),
      terrainAltitudeM: optionalNumber(input.terrainAltitudeM, label + translate(' : altitude du terrain'), LIMITS.minTerrainAltitudeM, LIMITS.maxTerrainAltitudeM),
      terrainAltitudeInfo: terrainInfo(input, label),
      beamSpreadDeg: number(input.beamSpreadDeg, label + translate(' : ouverture totale du faisceau'), 0, 90),
      geometryConfirmed: boolean(input.geometryConfirmed, label + translate(' : confirmation de la géométrie')),
      notes: input.notes === undefined ? '' : string(input.notes, label + translate(' : notes'), LIMITS.maxNotesLength, true)
    };
  }

  function boolean(value, label) {
    if (typeof value !== 'boolean') throw new Error(label + translate(' doit être un booléen.'));
    return value;
  }

  function terrainInfo(input, label) {
    const info = input.terrainAltitudeInfo;
    if (info === undefined || info === null) return null;
    object(info, label + translate(' : provenance de l’altitude'));
    if (info.source === 'manual') return { source: 'manual' };
    if (info.source !== 'swisstopo') throw new Error(label + translate(' : source d’altitude non reconnue.'));
    if (!Number.isFinite(input.terrainAltitudeM)) throw new Error(label + translate(' : une altitude automatique doit avoir une valeur.'));
    const position = center(info.center, label + translate(' : position de l’altitude'));
    if (position.lat !== input.center.lat || position.lng !== input.center.lng) throw new Error(label + translate(' : altitude automatique liée à une autre position.'));
    return { source: 'swisstopo', center: position, retrievedAt: date(info.retrievedAt, label + translate(' : date de récupération de l’altitude')) };
  }

  function createObserver(position, index = 0) {
    return { id: id('observer'), name: translate('Observation ') + (index + 1), center: center(position, translate('L’observateur')), terrainAltitudeM: null, terrainAltitudeInfo: null, heightM: null };
  }

  function validateObserver(input, index) {
    const label = translate('Observateur ') + (index + 1);
    object(input, label);
    return {
      id: identifier(input.id, label + translate(' : identifiant')),
      name: string(input.name, label + translate(' : nom'), LIMITS.maxFieldNameLength, false),
      center: center(input.center, label),
      terrainAltitudeM: optionalNumber(input.terrainAltitudeM, label + translate(' : altitude du terrain'), LIMITS.minTerrainAltitudeM, LIMITS.maxTerrainAltitudeM),
      terrainAltitudeInfo: terrainInfo(input, label),
      heightM: optionalNumber(input.heightM, label + translate(' : hauteur du point observé'), 0, LIMITS.maxHeightM),
      // Absent = free point that sees all around. Otherwise a window: outward direction of its wall.
      ...(input.facadeAzimuthDeg === undefined || input.facadeAzimuthDeg === null ? {} : { facadeAzimuthDeg:
        Geometry.normalizeAngle(number(input.facadeAzimuthDeg, label + translate(' : orientation de la façade'), -360, 360)) })
    };
  }

  /** Return a new whitelisted object, never mutate or trust the imported object. */
  function validateProject(input) {
    object(input, translate('Le projet'));
    if (input.format !== 'siona-solar-project') throw new Error(translate('Format de projet non reconnu. Utilisez un fichier de projet Siona Solar.'));
    if (![1, 2].includes(input.version)) throw new Error(translate('Version de projet non prise en charge : ') + String(input.version) + '.');
    object(input.map, translate('La carte'));
    if (!['aerial', 'map', 'blank'].includes(input.map.basemap)) throw new Error(translate('Le fond de carte du projet n’est pas reconnu.'));
    const zoom = number(input.map.zoom, translate('Le zoom'), LIMITS.minZoom, LIMITS.maxZoom);
    if (!Number.isInteger(zoom)) throw new Error(translate('Le zoom doit être un entier.'));
    if (!Array.isArray(input.fields)) throw new Error(translate('La liste des champs est manquante ou invalide.'));
    if (input.fields.length > LIMITS.maxFields) throw new Error(translate('Un projet peut contenir au maximum ') + LIMITS.maxFields + translate(' champs.'));
    const legacy = input.version === 1;
    const fields = input.fields.map((field, index) => validateField(legacy
      ? { ...object(field, translate('Le champ')), beamSpreadDeg: 5, geometryConfirmed: false } : field, index));
    const rawMeasurements = input.measurements === undefined ? [] : input.measurements;
    if (!Array.isArray(rawMeasurements)) throw new Error(translate('La liste des mesures est invalide.'));
    const measurements = rawMeasurements.map((segment) => {
      if (!Array.isArray(segment) || segment.length !== 2) throw new Error(translate('Une mesure doit contenir deux points.'));
      return segment.map((point) => center(point, translate('Point de mesure')));
    });
    const rawObservers = legacy ? [] : input.observers;
    if (!Array.isArray(rawObservers) || rawObservers.length > LIMITS.maxObservers) throw new Error(translate('La liste des observateurs doit contenir au maximum 100 points.'));
    const observers = rawObservers.map(validateObserver);
    const ids = new Set();
    fields.forEach(function (field) {
      if (ids.has(field.id)) throw new Error(translate('Deux champs partagent le même identifiant : ') + field.id + '.');
      ids.add(field.id);
    });
    observers.forEach((observer) => {
      if (ids.has(observer.id)) throw new Error(translate('Deux objets partagent le même identifiant : ') + observer.id + '.');
      ids.add(observer.id);
    });
    const instantUTC = date(legacy ? input.updatedAt : object(input.simulation, translate('La simulation')).instantUTC, translate('La date de simulation'));
    const year = new Date(instantUTC).getUTCFullYear();
    if (year < 1901 || year > 2099) throw new Error(translate('La simulation est limitée aux années 1901 à 2099.'));
    const annualYear = legacy || input.simulation.annualYear === undefined ? Math.max(1902, year)
      : number(input.simulation.annualYear, translate('L’année annuelle'), 1902, 2099);
    if (!Number.isInteger(annualYear)) throw new Error(translate('L’année annuelle doit être entière.'));
    // Absent = Swissolar benchmark (20°). Capped at 20° so the setting can only exclude less.
    const doubleGlareDeg = input.simulation?.doubleGlareDeg === undefined ? 20
      : number(input.simulation.doubleGlareDeg, translate('L’angle de double éblouissement'), 0, 20);
    for (let i = 0; i < fields.length; i++) {
      const conflict = Geometry.findOverlap(fields[i], fields.slice(i + 1));
      if (conflict) throw new Error(translate('Intersection interdite entre « ') + fields[i].name + translate(' » et « ') + conflict.name + translate(' ». Les rectangles peuvent se toucher, mais pas se chevaucher.'));
    }
    return {
      format: 'siona-solar-project',
      version: 2,
      id: identifier(input.id, translate('L’identifiant du projet')),
      name: string(input.name, translate('Le nom du projet'), LIMITS.maxProjectNameLength, false),
      createdAt: date(input.createdAt, translate('La date de création')),
      updatedAt: date(input.updatedAt, translate('La date de modification')),
      map: { center: center(input.map.center, translate('Le centre de la carte')), zoom: zoom, basemap: input.map.basemap },
      fields: fields,
      observers: observers,
      measurements,
      simulation: { instantUTC: instantUTC, annualYear, ...(doubleGlareDeg !== 20 ? { doubleGlareDeg } : {}), ...(input.simulation?.buildings===true ? {buildings:true} : {}), ...(input.simulation?.relief===true ? {relief:true} : {}) }
    };
  }

  function cloneProject(project) {
    return validateProject(project);
  }

  function checkFileSize(text) {
    if (new TextEncoder().encode(text).byteLength > LIMITS.maxFileBytes) {
      throw new Error(translate('Le fichier dépasse la taille maximale de 5 Mo.'));
    }
  }

  function serialize(project) {
    const text = JSON.stringify(validateProject(project), null, 2);
    checkFileSize(text);
    return text;
  }

  function parse(text) {
    if (typeof text !== 'string') throw new Error(translate('Le contenu du fichier doit être un texte JSON.'));
    checkFileSize(text);
    let input;
    try { input = JSON.parse(text); }
    catch (_) { throw new Error(translate('Le fichier ne contient pas un JSON valide.')); }
    return validateProject(input);
  }

  function duplicateField(field, index, fields = [field]) {
    const copy = validateField(field, 0);
    copy.id = id('field');
    copy.name = copy.name.slice(0, LIMITS.maxFieldNameLength - 8) + translate(' (copie)');
    copy.color = palette(index);
    delete copy.hostBuilding;
    copy.terrainAltitudeM = null;
    copy.terrainAltitudeInfo = null;
    // The diagonal clears the source even when it is rotated. Search past
    // occupied positions so repeated copies do not pile up on the same spot.
    const step = Math.hypot(copy.widthM, copy.lengthM) + 5;
    for (let attempt = 1; attempt <= 200; attempt++) {
      copy.center = Geometry.offset(field.center, step * attempt, 0);
      if (!Geometry.findOverlap(copy, fields) && Math.abs(copy.center.lat) <= LIMITS.maxLatitude) return copy;
    }
    throw new Error(translate('Pas de place libre à l’est pour la copie. Dessinez le nouveau champ dans une zone libre.'));
  }

  function touch(project) {
    project.updatedAt = new Date().toISOString();
    return project;
  }

  return Object.freeze({ createProject, createField, createObserver, cloneProject, validateProject, serialize, parse, duplicateField, touch, COLORS, LIMITS });
});
