/* Geometry for ground footprints. No panel or reflection simulation is performed. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolarGeometry = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const translate = globalThis.SolarI18n?.t || ((key) => key);

  // Mean Earth radius (IUGG). Direct/inverse spherical geodesics keep dimensions
  // in metres at every latitude. A rectangle lives in the local azimuthal
  // equidistant plane centred on its centre. At the 2 km field-size limit, Earth
  // curvature causes only sub-millimetre differences in geodesic edge lengths.
  const EARTH_RADIUS_M = 6371008.8;
  const RAD = Math.PI / 180;

  function finite(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(label + translate(' doit être un nombre fini.'));
    }
    return value;
  }

  function point(value) {
    if (!value || typeof value !== 'object') throw new Error(translate('Coordonnées manquantes.'));
    const lat = finite(value.lat, translate('La latitude'));
    const lng = finite(value.lng, translate('La longitude'));
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new Error(translate('Coordonnées géographiques hors limites.'));
    }
    return { lat: lat, lng: lng };
  }

  function normalizeAngle(value) {
    finite(value, translate('L’azimut'));
    const remainder = value % 360;
    return remainder < 0 ? remainder + 360 : (remainder === 0 ? 0 : remainder);
  }

  function wrapLongitude(value) {
    return ((value + 180) % 360 + 360) % 360 - 180;
  }

  /** Move in the centre's local east/north plane, using a direct geodesic. */
  function offset(center, eastM, northM) {
    center = point(center);
    finite(eastM, translate('Le déplacement est'));
    finite(northM, translate('Le déplacement nord'));
    const distance = Math.hypot(eastM, northM);
    if (distance === 0) return { lat: center.lat, lng: center.lng };
    const angle = distance / EARTH_RADIUS_M;
    const direction = Math.atan2(eastM, northM);
    const lat = center.lat * RAD;
    const lng = center.lng * RAD;
    const sinLat = Math.sin(lat) * Math.cos(angle) + Math.cos(lat) * Math.sin(angle) * Math.cos(direction);
    const targetLat = Math.asin(Math.max(-1, Math.min(1, sinLat)));
    const targetLng = lng + Math.atan2(
      Math.sin(direction) * Math.sin(angle) * Math.cos(lat),
      Math.cos(angle) - Math.sin(lat) * Math.sin(targetLat)
    );
    return { lat: targetLat / RAD, lng: wrapLongitude(targetLng / RAD) };
  }

  /** Inverse geodesic, resolved in the centre's local east/north plane. */
  function localOffset(center, target) {
    center = point(center);
    target = point(target);
    const lat1 = center.lat * RAD;
    const lat2 = target.lat * RAD;
    const dLat = lat2 - lat1;
    const dLng = wrapLongitude(target.lng - center.lng) * RAD;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    const distance = 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(Math.max(0, h)), Math.sqrt(Math.max(0, 1 - h)));
    const direction = Math.atan2(
      Math.sin(dLng) * Math.cos(lat2),
      Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
    );
    return { eastM: distance * Math.sin(direction), northM: distance * Math.cos(direction) };
  }

  function bearing(center, target) {
    const delta = localOffset(center, target);
    return normalizeAngle(Math.atan2(delta.eastM, delta.northM) / RAD);
  }

  function dimensions(field) {
    if (!field || typeof field !== 'object') throw new Error(translate('Champ solaire manquant.'));
    finite(field.widthM, translate('La largeur'));
    finite(field.lengthM, translate('La longueur'));
    if (field.widthM <= 0 || field.lengthM <= 0) throw new Error(translate('Les dimensions doivent être positives.'));
  }

  /** Length follows azimuth clockwise from true north; width follows azimuth + 90°. */
  function corners(field) {
    dimensions(field);
    const angle = normalizeAngle(field.azimuthDeg) * RAD;
    const along = { east: Math.sin(angle), north: Math.cos(angle) };
    const across = { east: Math.cos(angle), north: -Math.sin(angle) };
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (signs) {
      const width = signs[0] * field.widthM / 2;
      const length = signs[1] * field.lengthM / 2;
      return offset(field.center, across.east * width + along.east * length, across.north * width + along.north * length);
    });
  }

  /** A north-up footprint from opposite corners; drag direction does not matter. */
  function fromDiagonal(a, b) {
    a = point(a);
    b = point(b);
    const latA = a.lat * RAD;
    const lngA = a.lng * RAD;
    const latB = b.lat * RAD;
    const lngB = b.lng * RAD;
    const x = Math.cos(latA) * Math.cos(lngA) + Math.cos(latB) * Math.cos(lngB);
    const y = Math.cos(latA) * Math.sin(lngA) + Math.cos(latB) * Math.sin(lngB);
    const z = Math.sin(latA) + Math.sin(latB);
    if (Math.hypot(x, y, z) < 1e-12) throw new Error(translate('Les points sont trop éloignés pour définir un rectangle.'));
    const center = { lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lng: wrapLongitude(Math.atan2(y, x) / RAD) };
    const start = localOffset(center, a);
    const end = localOffset(center, b);
    return {
      center: center,
      widthM: Math.abs(end.eastM - start.eastM),
      lengthM: Math.abs(end.northM - start.northM),
      azimuthDeg: 0
    };
  }

  function area(field) {
    dimensions(field);
    return field.widthM * field.lengthM;
  }

  /** Positive-area intersection of the actual four-sided footprints (SAT).
   * Project both rings into the same Mercator plane, as Leaflet does. Scaling
   * to local metres keeps the floating-point tolerance independent of latitude.
   * Edge/vertex contact is allowed; the 1 micrometre tolerance is numerical only.
   */
  function overlaps(a, b) {
    const distance = localOffset(a.center, b.center);
    const reach = Math.hypot(a.widthM, a.lengthM) + Math.hypot(b.widthM, b.lengthM);
    if (Math.hypot(distance.eastM, distance.northM) > reach) return false;
    const origin = fromDiagonal(a.center, b.center).center;
    const scale = EARTH_RADIUS_M * Math.cos(origin.lat * RAD);
    const y0 = Math.log(Math.tan(Math.PI / 4 + origin.lat * RAD / 2));
    const project = (p) => ({
      x: wrapLongitude(p.lng - origin.lng) * RAD * scale,
      y: (Math.log(Math.tan(Math.PI / 4 + p.lat * RAD / 2)) - y0) * scale
    });
    const rings = [corners(a).map(project), corners(b).map(project)];
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const next = ring[(i + 1) % ring.length];
        const dx = next.x - ring[i].x;
        const dy = next.y - ring[i].y;
        const norm = Math.hypot(dx, dy);
        const nx = -dy / norm, ny = dx / norm;
        const projections = rings.map((points) => points.map((p) => p.x * nx + p.y * ny));
        const penetration = Math.min(Math.max(...projections[0]), Math.max(...projections[1]))
          - Math.max(Math.min(...projections[0]), Math.min(...projections[1]));
        if (penetration <= 1e-6) return false;
      }
    }
    return true;
  }

  function findOverlap(field, fields) {
    return Array.from(fields).find((other) => other.id !== field.id && overlaps(field, other)) || null;
  }

  return Object.freeze({ corners: corners, offset: offset, localOffset: localOffset, bearing: bearing, fromDiagonal: fromDiagonal, normalizeAngle: normalizeAngle, area: area, overlaps: overlaps, findOverlap: findOverlap });
});
