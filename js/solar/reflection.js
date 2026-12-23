/* Finite planar surfaces and angular distance to their full apparent polygon.
 * All numerical functions are independent of Leaflet and the DOM.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../geometry.js'), require('./sun.js'), require('./building-mask.js'), require('./relief.js'), require('./facade.js'));
  else root.SolarReflection = factory(root.SolarGeometry, root.SolarSun, root.SolarBuildingMask, root.SolarRelief, root.SolarFacade);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Geometry, Sun, Mask, Relief, Facade) {
  'use strict';
  const VERSION = 'instant-1.11';
  const D = Math.PI / 180;
  const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const scale = (a, s) => a.map((v) => v * s);
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const norm = (a) => Math.hypot(...a);
  const unit = (a) => { const n = norm(a); if (n < 1e-12) throw new Error('Vecteur nul.'); return scale(a, 1 / n); };
  const angle = (a, b) => Math.atan2(norm(cross(a, b)), dot(a, b));
  function reflect(s, n) { return sub(scale(n, 2 * dot(n, s)), s); }
  function ecef(position, height = 0) {
    const lat = position.lat * D, lng = position.lng * D;
    const N = 6378137 / Math.sqrt(1 - 0.0066943799901413165 * Math.sin(lat) ** 2);
    return [(N + height) * Math.cos(lat) * Math.cos(lng), (N + height) * Math.cos(lat) * Math.sin(lng), (N * (1 - 0.0066943799901413165) + height) * Math.sin(lat)];
  }
  // Local ENU chart: common vertical datum, locally constant geoid offset.
  // Height DIFFERENCES are used, never absolute LN02 heights as ellipsoidal heights.
  // Restricted to 2 km; not a surveying-grade LN02 -> ellipsoid transformation.
  function local(origin, point, heightDifference = 0) {
    const v = sub(ecef(point, heightDifference), ecef(origin));
    const p = origin.lat * D, l = origin.lng * D;
    return [dot(v, [-Math.sin(l), Math.cos(l), 0]), dot(v, [-Math.sin(p)*Math.cos(l), -Math.sin(p)*Math.sin(l), Math.cos(p)]), dot(v, [Math.cos(p)*Math.cos(l), Math.cos(p)*Math.sin(l), Math.sin(p)])];
  }
  function surface(field) {
    if (!field.geometryConfirmed) throw new Error('Confirmez les conventions 3D de ce champ importé.');
    for (const key of ['inclinationDeg', 'heightM', 'terrainAltitudeM', 'beamSpreadDeg']) {
      if (!Number.isFinite(field[key])) throw new Error('Inclinaison, hauteur au centre, altitude et élargissement requis.');
    }
    if (field.inclinationDeg < 0 || field.inclinationDeg > 85) throw new Error('Une surface continue peut être inclinée de 0 à 85°. Au-delà, il faut une géométrie particulière.');
    const a = field.azimuthDeg * D, b = field.inclinationDeg * D;
    const normal = [Math.sin(b)*Math.sin(a), Math.sin(b)*Math.cos(a), Math.cos(b)];
    // The source dimensions define the physical rectangle exactly in local ENU.
    // Leaflet's geodesic approximation is only its geographic preview.
    const corners = [[-1,-1], [1,-1], [1,1], [-1,1]].map(([w, l]) => {
      const x = Math.cos(a)*w*field.widthM/2 + Math.sin(a)*l*field.lengthM/2;
      const y = -Math.sin(a)*w*field.widthM/2 + Math.cos(a)*l*field.lengthM/2;
      return [x, y, -(normal[0]*x + normal[1]*y) / normal[2]];
    });
    // Ground shape is unknown: do not invent a horizontal terrain to reject a roof slope.
    const relativeHeights = corners.map((p) => field.heightM + p[2]);
    let area = 0;
    for (let i = 1; i < corners.length - 1; i++) area += norm(cross(sub(corners[i], corners[0]), sub(corners[i+1], corners[0]))) / 2;
    return { normal, corners, areaM2: area, minHeightM: Math.min(...relativeHeights), maxHeightM: Math.max(...relativeHeights) };
  }
  function inside(point, corners, normal) {
    const sides = corners.map((p, i) => dot(cross(sub(corners[(i+1)%corners.length], p), sub(point, p)), normal));
    return sides.every((v) => v >= -1e-8) || sides.every((v) => v <= 1e-8);
  }
  function closestDirection(corners, normal, observer, direction) {
    const r = unit(direction);
    const signed = dot(sub(observer, corners[0]), normal);
    const denominator = dot(r, normal);
    if (Math.abs(denominator) > 1e-12) {
      const t = signed / denominator;
      const p = sub(observer, scale(r, t));
      if (t > 0 && inside(p, corners, normal)) return { angleRad: 0, point: p };
    }
    let best = { angleRad: Infinity, point: null };
    for (let i = 0; i < corners.length; i++) {
      const p = corners[i], q = corners[(i+1)%corners.length];
      const a = sub(observer, p), e = sub(p, q);
      const ra = dot(r, a), re = dot(r, e), aa = dot(a, a), ae = dot(a, e), ee = dot(e, e);
      const divisor = re*ae - ra*ee;
      const candidates = [0, 1];
      if (Math.abs(divisor) > 1e-20) {
        const t = (ra*ae - re*aa) / divisor;
        if (t > 0 && t < 1) candidates.push(t);
      }
      for (const t of candidates) {
        const point = add(p, scale(sub(q, p), t));
        const angleRad = angle(r, sub(observer, point));
        if (angleRad < best.angleRad) best = { angleRad, point };
      }
    }
    return best;
  }
  // On the unit sphere, a plane bounds directions u by axis·u >= offset.
  // The nearest feasible direction to the solar centre is either the centre,
  // the nearest point of one boundary circle, or where two boundaries meet.
  function meetsSolarDisk(planes, centre, radius) {
    const eps = 2e-13;
    const accepts = (u) => angle(centre, u) <= radius + 1e-10 &&
      planes.every(({axis, offset}) => dot(axis, u) >= offset - eps);
    if (accepts(centre)) return true;
    for (let i = 0; i < planes.length; i++) {
      const {axis, offset} = planes[i];
      const circleRadius = Math.sqrt(Math.max(0, (1 - offset) * (1 + offset)));
      let tangent = cross(cross(axis, centre), axis);
      if (norm(tangent) < eps) {
        tangent = cross(axis, Math.abs(axis[0]) < 0.8 ? [1,0,0] : [0,1,0]);
      }
      const base = scale(axis, offset);
      if (accepts(add(base, scale(tangent, circleRadius / norm(tangent))))) return true;
      for (let j = 0; j < i; j++) {
        const other = planes[j];
        const line = cross(axis, other.axis);
        const sine = norm(line);
        if (sine < eps) continue;
        const along = scale(line, 1 / sine);
        const inPlane = cross(along, axis);
        const x = (other.offset - offset * dot(axis, other.axis)) / sine;
        if (Math.abs(x) > circleRadius + eps) continue;
        const y = Math.sqrt(Math.max(0, (circleRadius - x) * (circleRadius + x)));
        const foot = add(base, scale(inPlane, x));
        if (accepts(add(foot, scale(along, y))) || accepts(sub(foot, scale(along, y)))) return true;
      }
    }
    return false;
  }

  function visibleDiskReachesObserver(panel, target, materialRadius, sun) {
    const plane = (axis, offset = 0) => ({axis, offset});
    // Both physical cuts apply to the SAME incident direction.
    const visible = [plane([0,0,1]), plane(panel.normal)];
    const meets = (region) => meetsSolarDisk([...visible, ...region], sun.vector, sun.radiusDeg * D);
    // Undo the mirror reflection. In incident space the observer sees a convex
    // spherical quadrilateral. Material spread expands it by an angular radius.
    const vertices = panel.corners.map(p => reflect(unit(sub(target, p)), panel.normal));
    const inward = [], strips = [];
    for (let i = 0; i < vertices.length; i++) {
      const j = (i + 1) % vertices.length;
      const a = vertices[i], b = vertices[j];
      const fromCorner = sub(target, panel.corners[i]);
      const edgeNormal = unit(cross(sub(panel.corners[j], panel.corners[i]), fromCorner));
      const axis = reflect(edgeNormal, panel.normal); // along a × b
      inward.push(plane(dot(axis, vertices[(j + 1) % vertices.length]) >= 0 ? axis : scale(axis,-1)));
      // Directions within materialRadius of the great circle, with the
      // perpendicular foot on its finite minor arc between a and b.
      const limit = -Math.sin(materialRadius);
      strips.push([plane(axis, limit), plane(scale(axis,-1), limit),
        plane(cross(axis, a)), plane(cross(b, axis))]);
    }
    if (meets(inward)) return true;
    if (materialRadius === 0) return false;
    // The closest point outside a convex polygon lies on an edge or a vertex.
    if (strips.some(meets)) return true;
    // Measure vertex separation as an angle, even for very small material cones.
    const clippedDisk = [...visible, plane(sun.vector, Math.cos(sun.radiusDeg * D))];
    return vertices.some(vertex => meetsSolarDisk(clippedDisk, vertex, materialRadius));
  }

  function preparePair(field, observer, panel) {
    for (const key of ['terrainAltitudeM', 'heightM']) if (!Number.isFinite(observer[key])) return { status: 'incomplete', message: 'Altitude et hauteur de l’observateur requises.' };
    const target = local(field.center, observer.center, observer.terrainAltitudeM + observer.heightM - field.terrainAltitudeM - field.heightM);
    if (Math.hypot(target[0], target[1]) > 2000) return { status: 'unsupported', message: 'Distance supérieure à 2 km : hors du domaine de ce prototype.' };
    const front = dot(target, panel.normal);
    if (front <= -0.001) return { status: 'clear', message: 'Observateur derrière la face réfléchissante.' };
    // A window only sees the half-space in front of its wall. The eye and the
    // field share one local frame: over 2 km their norths differ by under 0.03°.
    const facadeDeg = Facade.defined(observer) ? observer.facadeAzimuthDeg : null;
    const parts = facadeDeg === null ? [panel.corners] : Facade.visibleParts(panel.corners, target, facadeDeg);
    if (!parts.length) return { status: 'clear', behindFacade: true, message: 'Champ derrière la façade de l’observateur.' };
    if (front < 0.001) return { status: 'indeterminate', message: 'Observateur dans le plan des panneaux (à 1 mm près).' };
    const radius = Math.max(...panel.corners.map(norm)), distance = norm(target);
    return { target, panel, parts, facadeDeg, observerId:observer.id, beamSpreadDeg: field.beamSpreadDeg, angularRadius: distance <= radius ? Math.PI : Math.asin(radius / distance) };
  }
  function closestPart(parts, panel, target, reflected) {
    return parts.map((corners) => closestDirection(corners, panel.normal, target, reflected))
      .reduce((best, next) => next.angleRad < best.angleRad ? next : best);
  }
  function unmaskedPair(prepared, sun, fast = false) {
    if (prepared.status) return prepared;
    const { target, panel, beamSpreadDeg, parts = [panel.corners] } = prepared;
    if (sun.elevationDeg <= -sun.radiusDeg) return { status: 'clear', message: 'Soleil sous l’horizon géométrique.' };
    const incident = dot(panel.normal, sun.vector), edge = Math.sin(sun.radiusDeg * D);
    if (incident <= -edge) return { status: 'clear', message: 'Face réfléchissante non éclairée.' };
    const reflected = reflect(sun.vector, panel.normal);
    // beamSpreadDeg is material FULL opening under collimated illumination.
    // This simple support-envelope model adds the solar radius exactly once.
    const halfAngleDeg = beamSpreadDeg / 2 + sun.radiusDeg;
    if (fast && angle(reflected, target) > prepared.angularRadius + halfAngleDeg * D + 1e-8) return { status: 'clear' };
    const closest = closestPart(parts, panel, target, reflected);
    const separationDeg = closest.angleRad / D;
    const hit = separationDeg <= halfAngleDeg + 1e-8;
    if (hit && (sun.elevationDeg <= sun.radiusDeg || incident <= edge)) {
      const reaches = parts.some((corners) => visibleDiskReachesObserver({ corners, normal: panel.normal }, target, beamSpreadDeg * D / 2, sun));
      return { status: reaches ? 'potential' : 'clear', message: reaches
        ? 'Réflexion potentielle depuis la partie visible du disque solaire.'
        : 'Partie visible du disque solaire hors faisceau pour cet observateur.', point: closest.point };
    }
    return { status: hit ? 'potential' : 'clear', message: hit ? 'Réflexion potentielle' : 'Hors du faisceau modélisé', separationDeg, halfAngleDeg, reflected, target, point: closest.point };
  }
  // Double glare (Swissolar 20°, adjustable from 0 to 20° per project): seen
  // from the eye, the direct Sun and the glaring ray are within this angle.
  // The glaring ray comes from the brightest point: the point of the field
  // closest to the mirror direction, not the field centre, which can be many
  // degrees away on a large nearby field. 0° disables the exclusion. Without
  // masks, the Sun is assumed visible, as in Blendtool. With masks, the Sun seen from the observer's eye
  // must be proven visible (excluded) or hidden (counted); otherwise the
  // reflection stays indeterminate, so missing data never reassures.
  // A reflection the masks leave open (it may or may not reach the eye) is
  // excluded only when the Sun is proven visible from the eye: either it
  // exists and is double glare, or it does not exist. Both are not counted.
  const DOUBLE_GLARE_DEG = 20;
  function doubleGlareDeg(project) { return project?.simulation?.doubleGlareDeg ?? DOUBLE_GLARE_DEG; }
  function brightestPoint(prepared, sun, result) {
    // The masks keep only the parts of the field the eye may see.
    if (!prepared.visible?.length) return result.point;
    const { panel, target } = prepared, reflected = reflect(sun.vector, panel.normal);
    return closestPart(prepared.visible, panel, target, reflected).point;
  }
  function doubleGlare(prepared, sun, result) {
    const limitDeg = prepared.doubleGlareDeg ?? DOUBLE_GLARE_DEG;
    return limitDeg > 0 && angle(sub(brightestPoint(prepared, sun, result), prepared.target), sun.vector) < limitDeg * D;
  }
  // Without masks or facade the Sun is assumed visible. The wall of a facade
  // hides it like a building would; one proof of hiding is enough.
  function sunFromEye(prepared, sun) {
    const wall = Number.isFinite(prepared.facadeDeg) ? Facade.sunSide(sun.vector, prepared.facadeDeg) : 'visible';
    if (wall === 'hidden') return wall;
    const mask = prepared.mask || prepared.relief ? Mask.sunFromEye(prepared, sun, Relief) : 'visible';
    return mask === 'visible' ? wall : mask;
  }
  function evaluatePair(prepared, sun, fast = false) {
    const result = unmaskedPair(prepared, sun, fast);
    if (result.status !== 'potential') return result;
    const masked = prepared.mask || prepared.relief
      ? Mask.filter(prepared, sun, { reflect, angle, closest: closestDirection }, Relief) || result : result;
    if (masked.status === 'clear' || !doubleGlare(prepared, sun, result)) return masked;
    const double = { ...result, status: 'double', message: 'Double éblouissement : reflet trop proche du Soleil direct, exclu de l’évaluation.' };
    const eye = sunFromEye(prepared, sun);
    if (masked.status === 'indeterminate') {
      // Only a proof of the Sun seen from the eye closes an open result.
      if (eye !== 'visible') return masked;
      return { ...double, message: 'Double éblouissement : reflet incertain avec les masques, mais l’observateur voit le Soleil ; ce temps n’est pas compté.' };
    }
    if (masked.status !== 'potential') return masked;
    if (eye === 'visible') return double;
    if (eye === 'hidden') return { ...masked, message: 'Réflexion potentielle ; Soleil direct masqué pour l’observateur, ce n’est donc pas du double éblouissement.' };
    return { status: 'indeterminate', message: 'Double éblouissement possible : visibilité du Soleil depuis l’observateur non établie.' };
  }
  function buildings(field,project) {
    return project.simulation.buildings ? Mask.prepare(field,project.buildingData?.[field.id] || {complete:false,buildings:[]},local) : null;
  }
  function relief(field, project, panel) {
    return project.simulation.relief ? Relief.prepare(field, project.reliefData, panel) : null;
  }
  function pair(field, observer, sun, panel) { return evaluatePair(preparePair(field, observer, panel), sun); }
  function signature(project) {
    return JSON.stringify({ engine: VERSION, instant: project.simulation.instantUTC,
      ...(project.simulation.buildings ? {buildings:project.fields.map(f=>[f.id,f.hostBuilding??null])} : {}),
      ...(project.simulation.relief ? {relief:true} : {}),
      ...(doubleGlareDeg(project) !== DOUBLE_GLARE_DEG ? {doubleGlareDeg:doubleGlareDeg(project)} : {}),
      fields: project.fields.map(({ id, center, widthM, lengthM, azimuthDeg, inclinationDeg, heightM, terrainAltitudeM, beamSpreadDeg, geometryConfirmed }) => ({ id, center, widthM, lengthM, azimuthDeg, inclinationDeg, heightM, terrainAltitudeM, beamSpreadDeg, geometryConfirmed })),
      observers: project.observers.map(({ id, center, heightM, terrainAltitudeM, facadeAzimuthDeg }) => ({ id, center, heightM, terrainAltitudeM, facadeAzimuthDeg })) });
  }
  function calculate(project) {
    const rows = [], fields = [];
    for (const field of project.fields) {
      const sun = Sun.position(project.simulation.instantUTC, field.center);
      let panel, error;
      try { panel = surface(field); } catch (e) { error = e.message; }
      fields.push({ id: field.id, sun, panel, error, reflected: panel ? reflect(sun.vector, panel.normal) : null });
      const mask=panel && buildings(field,project);
      const terrain = panel && relief(field, project, panel);
      for (const observer of project.observers) {
        const result = error ? { status: 'incomplete', message: error } : evaluatePair({...preparePair(field,observer,panel),mask,relief:terrain,doubleGlareDeg:doubleGlareDeg(project)},sun);
        rows.push({ fieldId: field.id, observerId: observer.id, ...result });
      }
    }
    return { version: VERSION, signature: signature(project), instantUTC: project.simulation.instantUTC, doubleGlareDeg: doubleGlareDeg(project), fields, rows,
      complete: project.fields.length > 0 && project.observers.length > 0 && rows.every((r) => ['potential', 'double', 'clear'].includes(r.status)) };
  }
  return Object.freeze({ VERSION, DOUBLE_GLARE_DEG, doubleGlareDeg, buildings, relief, surface, reflect, closestDirection, local, pair, preparePair, evaluatePair, calculate, signature });
});
