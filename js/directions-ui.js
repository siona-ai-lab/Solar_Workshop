/* Volet « Directions des reflets » : diagramme polaire du champ sélectionné. */
(function (root) {
  root.SolarDirectionsUI = function () {
    const $ = id => document.getElementById(id);
    const translate = message => root.SolarI18n?.t(message) || message;
    const details = $('directions-details'), svg = $('directions-diagram'), status = $('directions-status'), list = $('directions-observers');
    const ns = 'http://www.w3.org/2000/svg', C = 150, R = 124;
    let project, fieldId, key = null, last = null, timer = null;
    const KEYS = { winter: ['21 déc.', '#8fc3ff'], equinox: ['21 mars / 21 sept.', '#64f2ff'], summer: ['21 juin', '#d8b56a'] };
    const STATES = {
      possible: ['Reflet possible', '#ffac72'], clear: ['Aucun reflet', '#75d6a7'], behind: ['Derrière la face', '#75d6a7'],
      far: ['Au-delà de 2 km', '#b3c4d5'], incomplete: ['Altitude ou hauteur manquante', '#b3c4d5']
    };
    function node(name, attributes, parent = svg) {
      const element = document.createElementNS(ns, name);
      for (const [k, v] of Object.entries(attributes)) element.setAttribute(k, v);
      parent.append(element);
      return element;
    }
    function draw(result) {
      svg.replaceChildren(); list.replaceChildren();
      if (!result || result.error) return;
      const span = 90 - result.minElevationDeg, scale = R / span;
      const xy = (az, el) => { const r = (90 - el) * scale; return [C + r * Math.sin(az * Math.PI / 180), C - r * Math.cos(az * Math.PI / 180)]; };
      const path = segments => segments.filter(s => s.length > 1).map(s => {
        let d = '', prev = null;
        for (const [az, el] of s) {
          const [x, y] = xy(az, el);
          // Lever le crayon au passage du zénith (saut d'azimut).
          d += (prev && Math.hypot(x - prev[0], y - prev[1]) < R / 3 ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
          prev = [x, y];
        }
        return d;
      }).join('');
      // Cercles d'élévation tous les 30° (15° sous l'horizon), horizon en gras.
      for (let el = 60; el >= result.minElevationDeg; el -= el > 0 ? 30 : 15) {
        node('circle', { cx: C, cy: C, r: (90 - el) * scale, fill: 'none', stroke: el === 0 ? '#b3c4d5' : '#344b5f', 'stroke-width': el === 0 ? 1.6 : 0.8 });
        if (el !== 90) node('text', { x: C + 3, y: C - (90 - el) * scale - 2, class: 'directions-axis' }).textContent = el + '°';
      }
      node('circle', { cx: C, cy: C, r: R, fill: 'none', stroke: '#344b5f', 'stroke-width': 0.8 });
      for (let az = 0; az < 360; az += 30) {
        const [x, y] = xy(az, result.minElevationDeg);
        node('line', { x1: C, y1: C, x2: x, y2: y, stroke: '#344b5f', 'stroke-width': 0.6 });
      }
      [['N', 0], ['E', 90], ['S', 180], ['O', 270]].forEach(([label, az]) => {
        const r = R + 11, x = C + r * Math.sin(az * Math.PI / 180), y = C - r * Math.cos(az * Math.PI / 180) + 4;
        node('text', { x, y, 'text-anchor': 'middle', class: 'directions-cardinal' }).textContent = translate(label);
      });
      // Bande annuelle : largeur du trait = ouverture du faisceau plus le disque solaire.
      node('path', { d: path(result.band), fill: 'none', stroke: '#bd5541', 'stroke-opacity': 0.35,
        'stroke-width': Math.max(1.5, 2 * result.halfAngleDeg * scale), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      for (const k of result.keys) node('path', { d: path(k.segments), fill: 'none', stroke: KEYS[k.kind][1], 'stroke-width': 1.6 });
      result.observers.forEach((o, i) => {
        const item = document.createElement('li'), mark = document.createElement('span');
        mark.className = 'directions-mark'; mark.textContent = i + 1; mark.style.background = STATES[o.state][1];
        item.append(mark, ' ' + o.name + ' : ' + translate(STATES[o.state][0]) +
          (o.distanceM !== undefined ? ' · ' + Math.round(o.distanceM) + ' m, ' + o.elevationDeg.toFixed(1) + '°' : ''));
        list.append(item);
        if (o.azimuthDeg === undefined || o.state === 'far') return;
        const [x, y] = xy(o.azimuthDeg, Math.max(o.elevationDeg, result.minElevationDeg));
        node('circle', { cx: x, cy: y, r: 6, fill: STATES[o.state][1], stroke: '#030609', 'stroke-width': 1 });
        node('text', { x, y: y + 3.5, 'text-anchor': 'middle', class: 'directions-number' }).textContent = i + 1;
      });
    }
    function describe() {
      const legend = $('directions-legend');
      legend.replaceChildren();
      if (last && !last.error) for (const kind of ['summer', 'equinox', 'winter']) {
        const item = document.createElement('span'), swatch = document.createElement('i');
        swatch.style.background = KEYS[kind][1]; item.append(swatch, translate(KEYS[kind][0])); legend.append(item);
      }
      status.textContent = !last ? translate('Calcul des directions…')
        : last.error ? translate('Complétez l’inclinaison, la hauteur et l’altitude du champ pour afficher les directions.')
        : translate('Direction du reflet central pendant l’année ') + last.year +
          translate(', vue depuis le centre du champ : nord en haut, zénith au centre, horizon en trait clair. La bande orange est large de l’ouverture du faisceau et du disque solaire ; pour un observateur proche, la taille du champ l’élargit encore. C’est un repérage sans masques ni durées : le calcul annuel donne le verdict.');
    }
    function update() {
      if (!details.open || !project) return;
      const field = project.fields.find(f => f.id === fieldId);
      const next = JSON.stringify([fieldId, project.simulation.annualYear, field && [field.center, field.widthM, field.lengthM, field.azimuthDeg,
        field.inclinationDeg, field.heightM, field.terrainAltitudeM, field.beamSpreadDeg], project.observers]);
      if (next === key) return;
      key = next; last = null; draw(null); describe();
      clearTimeout(timer);
      timer = setTimeout(() => { last = root.SolarDirections.compute(project, fieldId); draw(last); describe(); }, 30);
    }
    details.addEventListener('toggle', update);
    return {
      sync(current, selectedId, language = false) {
        project = current; fieldId = selectedId;
        if (language && last) { draw(last); describe(); } else update();
      }
    };
  };
})(globalThis);
