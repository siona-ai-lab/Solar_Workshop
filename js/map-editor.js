(function (global) {
  'use strict';
  const translate = globalThis.SolarI18n?.t || ((key, value) => value === undefined ? key : key.replace('{}', () => value));

  const DEFAULT_VIEW = { center: { lat: 46.5197, lng: 6.6323 }, zoom: 18, basemap: 'aerial' };
  const BASEMAPS = {
    aerial: {
      label: 'photographique',
      url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg'
    },
    map: {
      label: 'cartographique',
      url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg'
    }
  };
  const CORNER_SIGNS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const cloneField = (field) => ({ ...field, center: { ...field.center } });
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const normalizedAngle = (value) => ((value % 360) + 360) % 360;

  class SolarMapEditor {
    constructor(containerId, callbacks = {}) {
      if (!global.L || !global.SolarGeometry) {
        throw new Error(translate('Leaflet et le module de géométrie doivent être chargés avant la carte.'));
      }
      this.callbacks = callbacks;
      this.fields = new Map();
      this.polygons = new Map();
      this.selectedId = null;
      this.basemap = 'blank';
      this.drawing = false;
      this.firstCorner = null;
      this.dragContext = null;
      this.handles = [];
      this.activeTileLayer = null;
      this.suppressViewChange = false;
      this.map = L.map(containerId, {
        zoomControl: false,
        doubleClickZoom: true,
        minZoom: 3,
        maxZoom: 22,
        maxBounds: [[-80, -180], [80, 180]],
        maxBoundsViscosity: 1
      })
        .setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);
      L.control.zoom({ position: 'bottomright' }).addTo(this.map);
      L.control.scale({ imperial: false, metric: true, position: 'bottomleft' }).addTo(this.map);
      this.map.createPane('distanceLines').style.zIndex = 440;
      this.map.createPane('distanceLabels').style.zIndex = 625;
      this.measurementLayer = L.layerGroup().addTo(this.map);
      this.selectedMeasurement = null;
      this.fieldLayer = L.layerGroup().addTo(this.map);
      this.handleLayer = L.layerGroup().addTo(this.map);
      this.draftLayer = L.layerGroup().addTo(this.map);
      this.observerLayer = L.layerGroup().addTo(this.map);
      this.reflectionLayer = L.layerGroup().addTo(this.map);
      this.map.on('click', (event) => this.handleMapClick(event));
      this.map.on('mousemove', (event) => this.updateDraft(event.latlng));
      this.map.on('moveend', () => {
        if (!this.suppressViewChange) this.emit('onViewChange', this.getView());
      });
      this.map.on('zoomend', () => {
        const selected = this.fields.get(this.selectedId);
        if (selected && !this.drawing && !this.dragContext) this.updateHandles(selected);
      });
      this.suppressViewChange = true;
      this.setBasemap(DEFAULT_VIEW.basemap);
      this.suppressViewChange = false;
    }

    emit(name, ...args) {
      if (typeof this.callbacks[name] === 'function') this.callbacks[name](...args);
    }

    status(format, type) {
      this.emit('onStatus', format(), type, format);
    }

    refreshAttribution() {
      if (!this.activeTileLayer) return;
      const layer = this.activeTileLayer;
      this.map.attributionControl.removeAttribution(layer.options.attribution);
      layer.options.attribution = this.basemapAttribution();
      this.map.attributionControl.addAttribution(layer.options.attribution);
    }

    basemapAttribution() {
      return translate('Fond © <a href="https://www.swisstopo.admin.ch/" target="_blank" rel="noopener noreferrer">swisstopo</a>');
    }

    render(fields, selectedId) {
      // Rebuilding invalidates all previous drag closures, including a drag interrupted by undo/import.
      this.dragContext = null;
      this.removeHandles();
      this.fieldLayer.clearLayers();
      this.fields = new Map(fields.map((field) => [field.id, cloneField(field)]));
      this.polygons.clear();
      this.selectedId = this.fields.has(selectedId) ? selectedId : null;
      for (const field of this.fields.values()) {
        const selected = field.id === this.selectedId;
        const polygon = L.polygon(SolarGeometry.corners(field), {
          color: field.color,
          weight: selected ? 3 : 2,
          fillColor: field.color,
          fillOpacity: selected ? 0.28 : 0.13,
          bubblingMouseEvents: false
        }).addTo(this.fieldLayer);
        const label = document.createElement('span');
        label.textContent = field.name;
        polygon.bindTooltip(label, {
          permanent: true,
          direction: 'top',
          offset: [0, -18],
          className: 'field-label',
          opacity: 1,
          interactive: false
        });
        polygon.on('click', (event) => {
          if (event.originalEvent) L.DomEvent.stopPropagation(event.originalEvent);
          if (this.drawing || this.placingObserver) this.handleMapClick(event);
          else { this.selectMeasurement(null); this.emit('onSelect', field.id); }
        });
        this.polygons.set(field.id, polygon);
        const axis = this.axes(field).length;
        const tip = SolarGeometry.offset(field.center, axis.eastM * field.lengthM * 0.35, axis.northM * field.lengthM * 0.35);
        L.polyline([field.center, tip], { color: field.color, weight: 2, interactive: false }).addTo(this.fieldLayer);
        L.marker(tip, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'slope-arrow', html: `<span style="transform:rotate(${field.azimuthDeg}deg)">↑</span>`, iconSize: [20, 20], iconAnchor: [10, 10] }) }).addTo(this.fieldLayer);
      }
      const selected = this.fields.get(this.selectedId);
      if (selected) {
        this.polygons.get(selected.id).bringToFront();
        if (!this.drawing && !this.measuring) this.createHandles(selected);
      }
    }

    setView(view = {}) {
      this.suppressViewChange = true;
      try {
        if (view.basemap) this.setBasemap(view.basemap);
        const center = view.center || this.getView().center;
        const zoom = Number.isFinite(view.zoom) ? clamp(view.zoom, 3, 22) : this.map.getZoom();
        this.map.setView(center, zoom, { animate: false });
      } finally {
        this.suppressViewChange = false;
      }
    }

    getView() {
      const center = this.map.getCenter();
      return { center: { lat: center.lat, lng: center.lng }, zoom: this.map.getZoom(), basemap: this.basemap };
    }

    setBasemap(id) {
      if (id !== 'blank' && !BASEMAPS[id]) return;
      if (id === this.basemap && (id === 'blank' || this.activeTileLayer)) return;
      if (this.activeTileLayer) this.map.removeLayer(this.activeTileLayer);
      this.activeTileLayer = null;
      this.basemap = id;
      this.map.getContainer().classList.toggle('map-blank', id === 'blank');
      if (id !== 'blank') {
        const definition = BASEMAPS[id];
        let failureReported = false;
        const layer = L.tileLayer(definition.url, {
          attribution: this.basemapAttribution(),
          minZoom: 3,
          maxNativeZoom: 19,
          maxZoom: 22,
          noWrap: true
        });
        layer.on('tileerror', () => {
          if (this.activeTileLayer !== layer || failureReported) return;
          failureReported = true;
          this.status(() => translate("Le fond {} est indisponible ou incomplet. Vérifiez la connexion, ou passez à l’option « Sans fond » pour continuer à dessiner.", translate(definition.label)), 'warning');
        });
        this.activeTileLayer = layer;
        layer.addTo(this.map);
      }
      if (!this.suppressViewChange) this.emit('onViewChange', this.getView());
    }

    startMeasurement() {
      this.cancelDraw();
      this.startTwoPointTool();
      this.measuring = true;
      this.map.getContainer().classList.add('map-measuring');
      this.emit('onMeasureMode', true);
      this.status(() => translate('Cliquez sur le départ, puis sur l’arrivée. Échap pour annuler.'), 'info');
    }

    measurementGraphic(points, layer, interactive) {
      const line = L.polyline(points, { pane: 'distanceLines', color: '#0891b2', weight: 4,
        interactive, bubblingMouseEvents: false }).addTo(layer);
      const label = L.marker(points[0], { pane: 'distanceLabels', interactive, keyboard: false,
        icon: L.divIcon({ className: 'measure-label', html: '<span></span>', iconSize: [0, 0], iconAnchor: [0, 0] })
      }).addTo(layer);
      const graphic = { line, label };
      this.updateMeasurement(graphic, points);
      return graphic;
    }

    updateMeasurement({ line, label }, [start, end]) {
      line.setLatLngs([start, end]);
      const midpoint = this.map.project(start).add(this.map.project(end)).divideBy(2);
      label.setLatLng(this.map.unproject(midpoint));
      label.getElement().firstChild.textContent = Math.round(this.map.distance(start, end)) + ' m';
    }

    renderMeasurements(segments) {
      this.measurementLayer.clearLayers();
      this.measurements = segments.map((points, index) => {
        const graphic = this.measurementGraphic(points, this.measurementLayer, true);
        const select = (event) => {
          if (this.drawing || this.placingObserver) return this.handleMapClick(event);
          this.selectMeasurement(index);
          this.map.getContainer().focus({ preventScroll: true });
          this.status(() => translate('Mesure sélectionnée. Suppr ou ⌫ pour l’effacer.'), 'info');
        };
        graphic.line.on('click', select);
        graphic.label.on('click', select);
        return graphic;
      });
      this.selectMeasurement(this.selectedMeasurement);
    }

    selectMeasurement(index) {
      const previous = this.measurements?.[this.selectedMeasurement];
      previous?.line.setStyle({ weight: 4 });
      previous?.label.getElement().classList.remove('selected');
      const selected = this.measurements?.[index];
      this.selectedMeasurement = selected ? index : null;
      selected?.line.setStyle({ weight: 7 });
      selected?.label.getElement().classList.add('selected');
    }

    startDraw() {
      if (this.measuring) this.cancelDraw();
      this.cancelObserverPlacement();
      if (this.drawing) return;
      this.startTwoPointTool();
      this.drawing = true;
      this.map.getContainer().classList.add('map-drawing');
      this.emit('onModeChange', true);
      this.status(() => translate('Cliquez sur un premier coin, puis sur le coin opposé du nouveau champ. Échap pour annuler.'), 'info');
    }

    startTwoPointTool() {
      this.selectMeasurement(null);
      if (this.restoreDoubleClickTimer) {
        clearTimeout(this.restoreDoubleClickTimer);
        this.restoreDoubleClickTimer = null;
        if (this.doubleClickZoomWasEnabled) this.map.doubleClickZoom.enable();
      }
      this.firstCorner = null;
      this.draftLayer.clearLayers();
      this.removeHandles();
      this.doubleClickZoomWasEnabled = this.map.doubleClickZoom.enabled();
      this.map.doubleClickZoom.disable();
    }

    cancelDraw() {
      this.cancelObserverPlacement();
      const wasDrawing = this.drawing;
      const wasMeasuring = this.measuring;
      this.measuring = false;
      this.measurePreview = null;
      this.selectMeasurement(null);
      this.map.getContainer().classList.remove('map-measuring');
      if (wasMeasuring) this.emit('onMeasureMode', false);
      this.drawing = false;
      this.firstCorner = null;
      this.draftLayer.clearLayers();
      this.map.getContainer().classList.remove('map-drawing');
      // The second click may also produce a dblclick event; restore zoom only after that event.
      if ((wasDrawing || wasMeasuring) && this.doubleClickZoomWasEnabled) {
        this.restoreDoubleClickTimer = setTimeout(() => {
          this.restoreDoubleClickTimer = null;
          if (!this.drawing && !this.measuring) this.map.doubleClickZoom.enable();
          this.doubleClickZoomWasEnabled = false;
        }, 400);
      }
      this.removeHandles();
      const selected = this.fields.get(this.selectedId);
      if (selected) this.createHandles(selected);
      if (wasDrawing) this.emit('onModeChange', false);
    }

    handleMapClick(event) {
      this.selectMeasurement(null);
      if (this.measuring && event.latlng) {
        const point = { lat: event.latlng.lat, lng: event.latlng.lng };
        if (!this.firstCorner) {
          this.firstCorner = point;
          this.measurePreview = this.measurementGraphic([point, point], this.draftLayer, false);
        } else if (this.map.distance(this.firstCorner, point) > 0) {
          const points = [this.firstCorner, point];
          this.cancelDraw();
          this.emit('onMeasure', points);
        }
        return;
      }
      if (this.placingObserver && event.latlng) {
        this.cancelObserverPlacement();
        this.emit('onCreateObserver', { lat: event.latlng.lat, lng: event.latlng.lng });
        return;
      }
      if (!this.drawing || !event.latlng) return;
      const point = { lat: event.latlng.lat, lng: event.latlng.lng };
      if (!this.firstCorner) {
        this.firstCorner = point;
        L.circleMarker(point, { radius: 5, color: '#ffffff', fillColor: '#16735c', fillOpacity: 1, weight: 2, interactive: false }).addTo(this.draftLayer);
        this.status(() => translate('Choisissez le coin opposé. Le rectangle pourra ensuite être orienté et ajusté.'), 'info');
        return;
      }
      let geometry;
      try {
        geometry = SolarGeometry.fromDiagonal(this.firstCorner, point);
      } catch (error) {
        this.status(() => translate('Ces deux points ne forment pas un rectangle. Choisissez un autre coin opposé.'), 'warning');
        return;
      }
      if (!this.validDrawGeometry(geometry)) {
        this.status(() => translate('Chaque dimension doit mesurer entre 0.5 et 2000 m. Choisissez un autre coin opposé.'), 'warning');
        return;
      }
      const conflict = SolarGeometry.findOverlap(geometry, this.fields.values());
      if (conflict) {
        this.updateDraft(point);
        this.status(() => translate("Intersection interdite avec « {} ». Choisissez un autre coin ou annulez le dessin.", conflict.name), 'warning');
        return;
      }
      this.cancelDraw();
      this.emit('onCreate', geometry);
    }

    validDrawGeometry(geometry) {
      return geometry && Number.isFinite(geometry.widthM) && Number.isFinite(geometry.lengthM)
        && geometry.widthM >= 0.5 && geometry.widthM <= 2000
        && geometry.lengthM >= 0.5 && geometry.lengthM <= 2000
        && geometry.center && Math.abs(geometry.center.lat) <= 80 && Math.abs(geometry.center.lng) <= 180;
    }

    updateDraft(point) {
      if (this.measurePreview) return this.updateMeasurement(this.measurePreview, [this.firstCorner, point]);
      if (!this.drawing || !this.firstCorner) return;
      let geometry;
      try {
        geometry = SolarGeometry.fromDiagonal(this.firstCorner, point);
      } catch (error) {
        return;
      }
      if (!geometry || !Number.isFinite(geometry.widthM) || !Number.isFinite(geometry.lengthM)) return;
      this.draftLayer.clearLayers();
      const valid = this.validDrawGeometry(geometry) && !SolarGeometry.findOverlap(geometry, this.fields.values());
      if (geometry.widthM > 0 && geometry.lengthM > 0) {
        L.polygon(SolarGeometry.corners(geometry), {
          color: valid ? '#16735c' : '#ac3f36',
          fillColor: valid ? '#16735c' : '#ac3f36',
          fillOpacity: 0.17,
          weight: 2,
          dashArray: '7 5',
          interactive: false
        }).addTo(this.draftLayer);
      }
      L.circleMarker(this.firstCorner, { radius: 5, color: '#ffffff', fillColor: '#16735c', fillOpacity: 1, weight: 2, interactive: false }).addTo(this.draftLayer);
    }

    axes(field) {
      const angle = field.azimuthDeg * Math.PI / 180;
      return { width: { eastM: Math.cos(angle), northM: -Math.sin(angle) }, length: { eastM: Math.sin(angle), northM: Math.cos(angle) } };
    }

    corner(field, signWidth, signLength) {
      const axes = this.axes(field);
      return SolarGeometry.offset(field.center,
        axes.width.eastM * signWidth * field.widthM / 2 + axes.length.eastM * signLength * field.lengthM / 2,
        axes.width.northM * signWidth * field.widthM / 2 + axes.length.northM * signLength * field.lengthM / 2);
    }

    rotationPosition(field) {
      const screenCenter = this.map.latLngToContainerPoint(field.center);
      const screenOffset = this.map.containerPointToLatLng([screenCenter.x + 34, screenCenter.y]);
      const spacingM = Math.max(1, this.map.distance(field.center, screenOffset));
      const length = this.axes(field).length;
      return SolarGeometry.offset(field.center, length.eastM * (field.lengthM / 2 + spacingM), length.northM * (field.lengthM / 2 + spacingM));
    }

    resizeFromCorner(field, point, signWidth, signLength) {
      const fixed = this.corner(field, -signWidth, -signLength);
      const axes = this.axes(field);
      let center = { ...field.center };
      let widthM = field.widthM;
      let lengthM = field.lengthM;
      // Re-evaluate the local plane as the centre moves. A single planar offset
      // would let the supposedly fixed corner drift on the spherical Earth.
      for (let iteration = 0; iteration < 4; iteration += 1) {
        const start = SolarGeometry.localOffset(center, fixed);
        const end = SolarGeometry.localOffset(center, point);
        const eastM = end.eastM - start.eastM;
        const northM = end.northM - start.northM;
        widthM = clamp(signWidth * (eastM * axes.width.eastM + northM * axes.width.northM), 0.5, 2000);
        lengthM = clamp(signLength * (eastM * axes.length.eastM + northM * axes.length.northM), 0.5, 2000);
        center = SolarGeometry.offset(fixed,
          axes.width.eastM * signWidth * widthM / 2 + axes.length.eastM * signLength * lengthM / 2,
          axes.width.northM * signWidth * widthM / 2 + axes.length.northM * signLength * lengthM / 2);
        for (let correction = 0; correction < 3; correction += 1) {
          const predicted = this.corner({ ...field, center, widthM, lengthM }, -signWidth, -signLength);
          const error = SolarGeometry.localOffset(predicted, fixed);
          center = SolarGeometry.offset(center, error.eastM, error.northM);
        }
      }
      return { center, widthM, lengthM };
    }

    createHandles(field) {
      const length = this.axes(field).length;
      const top = SolarGeometry.offset(field.center, length.eastM * field.lengthM / 2, length.northM * field.lengthM / 2);
      this.rotationStem = L.polyline([top, this.rotationPosition(field)], { color: '#ffffff', weight: 2, dashArray: '3 4', interactive: false }).addTo(this.handleLayer);
      this.addHandle(field, 'move', field.center, null, translate('Déplacer le champ. Les coordonnées sont aussi modifiables dans ses propriétés.'));
      CORNER_SIGNS.forEach((signs, index) => {
        this.addHandle(field, 'resize', this.corner(field, signs[0], signs[1]), signs, translate("Redimensionner le champ depuis le coin {}. Vous pouvez aussi modifier ses dimensions dans les propriétés.", index + 1));
      });
      this.addHandle(field, 'rotate', this.rotationPosition(field), null, translate('Tourner le champ. L’azimut est aussi modifiable dans ses propriétés.'));
    }

    addHandle(field, kind, position, signs, title) {
      const marker = L.marker(position, {
        draggable: true,
        autoPan: true,
        keyboard: false,
        title,
        zIndexOffset: kind === 'move' ? 1000 : 900,
        icon: L.divIcon({ className: `map-handle map-handle-${kind}`, html: kind === 'rotate' ? '↻' : kind === 'move' ? '✥' : '', iconSize: [24, 24], iconAnchor: [12, 12] })
      }).addTo(this.handleLayer);
      const handle = { marker, kind, signs };
      this.handles.push(handle);
      marker.on('click', (event) => {
        if (event.originalEvent) L.DomEvent.stopPropagation(event.originalEvent);
      });
      marker.on('dragstart', () => {
        const current = this.fields.get(field.id);
        if (!current || this.drawing || !this.handles.includes(handle)) return;
        this.dragContext = { field: cloneField(current), handle, patch: null };
        this.emit('onPreviewChange');
      });
      marker.on('drag', () => this.dragHandle(handle));
      marker.on('dragend', () => {
        const context = this.dragContext;
        if (!context || context.handle !== handle) return;
        this.dragContext = null;
        const current = this.fields.get(field.id);
        if (current) this.updateHandles(current);
        if (context.patch) this.emit('onChange', field.id, context.patch);
        this.emit('onPreviewEnd');
      });
    }

    dragHandle(handle) {
      const context = this.dragContext;
      if (!context || context.handle !== handle) return;
      const original = context.field;
      const point = handle.marker.getLatLng();
      let patch;
      if (handle.kind === 'move') {
        patch = { center: { lat: clamp(point.lat, -80, 80), lng: ((point.lng + 180) % 360 + 360) % 360 - 180 } };
      } else if (handle.kind === 'rotate') {
        if (this.map.distance(original.center, point) < 0.1) return;
        patch = { azimuthDeg: normalizedAngle(SolarGeometry.bearing(original.center, point)) };
      } else {
        const [signWidth, signLength] = handle.signs;
        patch = this.resizeFromCorner(original, point, signWidth, signLength);
      }
      const updated = { ...original, ...patch };
      const conflict = SolarGeometry.findOverlap(updated, this.fields.values());
      if (conflict) {
        this.updateHandles(this.fields.get(original.id));
        if (context.conflictId !== conflict.id) this.status(() => translate("Intersection interdite avec « {} » : le champ reste à sa dernière position libre.", conflict.name), 'warning');
        context.conflictId = conflict.id;
        return;
      }
      context.conflictId = null;
      context.patch = patch;
      this.fields.set(original.id, updated);
      const polygon = this.polygons.get(original.id);
      if (polygon) {
        polygon.setLatLngs(SolarGeometry.corners(updated));
        if (polygon.getTooltip()) polygon.getTooltip().setLatLng(updated.center);
      }
      this.updateHandles(updated, handle);
    }

    updateHandles(field, draggingHandle = null) {
      for (const handle of this.handles) {
        if (handle === draggingHandle) continue;
        const position = handle.kind === 'move' ? field.center
          : handle.kind === 'rotate' ? this.rotationPosition(field)
            : this.corner(field, handle.signs[0], handle.signs[1]);
        handle.marker.setLatLng(position);
      }
      if (this.rotationStem) {
        const length = this.axes(field).length;
        const top = SolarGeometry.offset(field.center, length.eastM * field.lengthM / 2, length.northM * field.lengthM / 2);
        this.rotationStem.setLatLngs([top, this.rotationPosition(field)]);
      }
    }

    removeHandles() {
      this.handleLayer.clearLayers();
      this.handles = [];
      this.rotationStem = null;
    }

    fitAll(fields = [...this.fields.values()], observers = []) {
      if (!fields.length && !observers.length) return;
      const bounds = L.latLngBounds([...fields.flatMap((field) => SolarGeometry.corners(field)), ...observers.map((o) => o.center)]);
      this.map.fitBounds(bounds, { padding: [55, 55], maxZoom: 20, animate: false });
    }

    focusField(field) {
      if (!field) return;
      this.map.fitBounds(L.latLngBounds(SolarGeometry.corners(field)), { padding: [75, 75], maxZoom: 20, animate: false });
    }

    startObserverPlacement() {
      this.cancelDraw();
      this.placingObserver = true;
      this.map.getContainer().classList.add('map-drawing');
      this.emit('onObserverMode', true);
      this.status(() => translate('Cliquez pour placer le point d’observation. Échap pour annuler.'), 'info');
    }

    cancelObserverPlacement() {
      if (!this.placingObserver) return;
      this.placingObserver = false;
      this.map.getContainer().classList.remove('map-drawing');
      this.emit('onObserverMode', false);
    }

    renderObservers(observers, selectedId) {
      this.observerLayer.clearLayers();
      for (const [index, observer] of observers.entries()) {
        const marker = L.marker(observer.center, {
          draggable: true, autoPan: true, title: observer.name,
          icon: L.divIcon({ className: 'observer-marker' + (observer.id === selectedId ? ' selected' : ''), html: String(index + 1) +
            (Number.isFinite(observer.facadeAzimuthDeg) ? '<i class="observer-facade" style="transform:rotate(' + Number(observer.facadeAzimuthDeg) + 'deg)"></i>' : ''), iconSize: [28, 28], iconAnchor: [14, 14] })
        }).addTo(this.observerLayer);
        const label = document.createElement('span');
        label.textContent = observer.name;
        marker.bindTooltip(label, { direction: 'top', offset: [0, -12] });
        marker.on('click', (event) => {
          if (this.drawing || this.placingObserver) this.handleMapClick(event);
          else { this.selectMeasurement(null); this.emit('onSelectObserver', observer.id); }
        });
        marker.on('dragstart', () => this.emit('onPreviewChange'));
        marker.on('dragend', () => {
          const p = marker.getLatLng();
          this.emit('onChangeObserver', observer.id, { center: { lat: p.lat, lng: p.lng } });
          this.emit('onPreviewEnd');
        });
      }
    }

    showReflections(result, fields, observers, selectedId) {
      this.reflectionLayer.clearLayers();
      if (!result) return;
      const field = fields.find((f) => f.id === selectedId);
      const data = result.fields.find((f) => f.id === selectedId);
      if (!field || !data?.panel) return;
      const arrow = (vector, color, name) => {
        if (Math.hypot(vector[0], vector[1]) < 1e-6) return;
        const end = SolarGeometry.offset(field.center, vector[0] * 80, vector[1] * 80);
        const label = document.createElement('span'); label.textContent = name;
        L.polyline([field.center, end], { color, weight: 3, dashArray: '7 5', interactive: false }).addTo(this.reflectionLayer);
        L.circleMarker(end, { radius: 4, color, interactive: false }).bindTooltip(label, { permanent: true, direction: 'top' }).addTo(this.reflectionLayer);
      };
      if (data.sun.elevationDeg > 0) {
        arrow(data.sun.vector, '#987019', translate('Vers le Soleil'));
        if (data.panel.normal.reduce((v, x, i) => v + x * data.sun.vector[i], 0) > 0) arrow(data.reflected, '#bd5541', translate('Reflet central'));
      }
      for (const row of result.rows.filter((r) => r.fieldId === field.id && r.status === 'potential')) {
        const observer = observers.find((o) => o.id === row.observerId);
        if (observer) L.polyline([field.center, observer.center], { color: '#bd5541', weight: 2, opacity: 0.7, interactive: false }).addTo(this.reflectionLayer);
      }
    }

    destroy() {
      this.dragContext = null;
      this.callbacks = {};
      if (this.restoreDoubleClickTimer) clearTimeout(this.restoreDoubleClickTimer);
      this.map.remove();
      this.fields.clear();
      this.polygons.clear();
    }
  }

  global.SolarMapEditor = SolarMapEditor;
})(window);
