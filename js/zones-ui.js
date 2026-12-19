/* Couche « Zones de reflets » : repérage orange/vert de tous les champs. */
(function (root) {
  root.SolarZonesUI = function (editor, getRelief = () => null) {
    const $ = id => document.getElementById(id);
    const translate = message => root.SolarI18n?.t(message) || message;
    const setStatus = root.SolarI18n?.status || ((element, format) => { element.textContent = format(); });
    const button = $('reflection-zones'), panel = $('zones-panel'), height = $('zones-height'), status = $('zones-status');
    let project, active = false, key = null, overlay = null, timer = null, last = null;
    const reliefVersion = new WeakMap();
    function clear() { overlay?.remove(); overlay = null; }
    function describe() {
      setStatus(status, () => {
        if (!last) return translate('Calcul des zones…');
        if (!last.nx) return translate('Complétez au moins un champ (inclinaison, hauteur, altitude) pour afficher les zones.');
        return translate('Repérage pour l’année ') + last.year + translate(last.relief
          ? ' : tous les champs, sur toute la surface de chaque case, avec le relief du terrain, sans masques ni durées. Vérifiez les cases orange en y plaçant des observateurs.'
          : ' : tous les champs, sur toute la surface de chaque case, sol plat à l’altitude de chaque champ, sans masques ni durées. Vérifiez les cases orange en y plaçant des observateurs.') +
          (last.flatCells ? ' ' + translate('Relief manquant, sol plat supposé pour certaines cases : ') + last.flatCells + '.' : '') +
          (last.skipped.length ? ' ' + translate('Champs incomplets ignorés : ') + last.skipped.length + '.' : '');
      });
    }
    function draw(result) {
      clear();
      if (!result.nx) return;
      const canvas = document.createElement('canvas');
      canvas.width = result.nx; canvas.height = result.ny;
      const context = canvas.getContext('2d'), image = context.createImageData(result.nx, result.ny);
      const colours = [null, [60, 160, 80, 70], [234, 120, 30, 150]];
      result.cells.forEach((state, i) => { if (colours[state]) image.data.set(colours[state], i * 4); });
      context.putImageData(image, 0, 0);
      const south = result.north - result.ny * result.cellM, east = result.west + result.nx * result.cellM;
      const sw = SolarGeometry.offset(result.origin, result.west, south), ne = SolarGeometry.offset(result.origin, east, result.north);
      overlay = L.imageOverlay(canvas.toDataURL(), [[sw.lat, sw.lng], [ne.lat, ne.lng]], { interactive: false, className: 'zones-overlay' }).addTo(editor.map);
      overlay.bringToBack();
    }
    function update() {
      if (!active || !project || !height.checkValidity()) return;
      const relief = project.simulation.relief ? getRelief() : null;
      if (relief) reliefVersion.has(relief) || reliefVersion.set(relief, reliefVersion.size + 1);
      const next = JSON.stringify([height.valueAsNumber, project.simulation.annualYear, relief ? reliefVersion.get(relief) : 0, project.fields.map(({ center, widthM, lengthM, azimuthDeg,
        inclinationDeg, heightM, terrainAltitudeM, beamSpreadDeg, geometryConfirmed }) => [center, widthM, lengthM, azimuthDeg, inclinationDeg, heightM, terrainAltitudeM, beamSpreadDeg, geometryConfirmed])]);
      if (next === key) return;
      key = next; last = null; describe();
      clearTimeout(timer);
      // Laisser le message s'afficher avant le calcul (quelques dixièmes de seconde par champ).
      timer = setTimeout(() => {
        last = SolarZones.compute(project, { heightM: height.valueAsNumber, relief });
        draw(last); describe();
      }, 30);
    }
    button.addEventListener('click', () => {
      active = !active;
      button.setAttribute('aria-pressed', String(active));
      panel.hidden = !active;
      if (active) update(); else { clearTimeout(timer); clear(); key = null; }
    });
    height.addEventListener('input', update);
    return {
      sync(current, language = false) {
        project = current;
        if (language && active) describe(); else update();
      }
    };
  };
})(globalThis);
