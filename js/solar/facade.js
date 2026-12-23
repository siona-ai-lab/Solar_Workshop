/* Fenêtre en façade : l'observateur ne voit que devant le plan vertical de son
 * mur. Le mur n'est pas un obstacle pour les autres points d'observation.
 * Les directions sont en Est/Nord/Haut ; l'azimut pointe vers l'extérieur.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolarFacade = factory();
})(globalThis, function () {
  'use strict';
  const D = Math.PI / 180;
  // Une orientation lue sur une carte est imprécise : la fenêtre voit donc
  // 95° de chaque côté de son axe. Un champ dans cette marge reste compté.
  const MARGIN_DEG = 5;
  const defined = (observer) => Number.isFinite(observer?.facadeAzimuthDeg);
  const difference = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

  function clean(poly) {
    const kept = poly.filter((p, i) => {
      const q = poly[(i + 1) % poly.length];
      return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-6;
    });
    return kept.length >= 3 ? kept : null;
  }
  function half(poly, eye, azimuthDeg) {
    const x = Math.sin(azimuthDeg * D), y = Math.cos(azimuthDeg * D);
    const side = (p) => (p[0] - eye[0]) * x + (p[1] - eye[1]) * y;
    if (poly.every((p) => side(p) >= 0)) return poly;
    const part = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], u = side(a), v = side(b);
      if (u >= 0) part.push(a);
      if ((u >= 0) !== (v >= 0)) part.push(a.map((c, k) => c + (b[k] - c) * u / (u - v)));
    }
    return clean(part);
  }
  /* Parties convexes du champ devant la façade, marge comprise. Un secteur de
   * plus de 180° est l'union de deux demi-plans : les parties peuvent se
   * recouvrir. Tableau vide : tout le champ est derrière le mur. */
  function visibleParts(corners, eye, azimuthDeg) {
    const parts = [];
    for (const turn of [MARGIN_DEG, -MARGIN_DEG]) {
      const part = half(corners, eye, azimuthDeg + turn);
      if (part === corners) return [corners];
      if (part) parts.push(part);
    }
    return parts;
  }
  /* Le Soleil est-il devant le mur ? La marge joue dans les deux sens : près
   * du plan de la façade, rien n'est prouvé. */
  function sunSide(vector, azimuthDeg) {
    if (Math.hypot(vector[0], vector[1]) < 0.1) return 'unknown';
    const gap = difference(Math.atan2(vector[0], vector[1]) / D, azimuthDeg);
    return gap <= 90 - MARGIN_DEG ? 'visible' : gap >= 90 + MARGIN_DEG ? 'hidden' : 'unknown';
  }

  // Coupe horizontale d'un bâtiment à la hauteur des yeux, en segments MN95.
  function slice(item, z, walls) {
    const obj = item.object, u = item.unitsPerMeter, segments = [];
    const faces = walls ? obj.faces.wall || [] : Object.values(obj.faces).flat();
    for (const face of faces) {
      const tri = face.map((i) => obj.vertices[i].map((c, k) => obj.origin[k] + c / u)), cut = [];
      for (let i = 0; i < 3; i++) {
        const a = tri[i], b = tri[(i + 1) % 3];
        if ((a[2] > z) !== (b[2] > z)) {
          const t = (z - a[2]) / (b[2] - a[2]);
          cut.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        }
      }
      if (cut.length === 2) segments.push(cut);
    }
    return segments;
  }
  function outline(item) {
    const { origin, outlineXY } = item.object, u = item.unitsPerMeter;
    return outlineXY.flat().flatMap((ring) => {
      const points = ring.map((p) => [origin[0] + p[0] / u, origin[1] + p[1] / u]);
      return points.map((p, i) => [p, points[(i + 1) % points.length]]);
    });
  }
  function inside(p, segments) {
    let hit = false;
    for (const [a, b] of segments) {
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  }
  function gap(p, [a, b]) {
    const dx = b[0] - a[0], dy = b[1] - a[1], square = dx * dx + dy * dy;
    const t = square ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / square)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function wallsOf(segments, point) {
    const walls = [];
    for (const [a, b] of segments) {
      const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
      if (length < 0.05) continue;
      let normal = [dy / length, -dx / length];
      const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const at = (s) => inside([middle[0] + s * normal[0], middle[1] + s * normal[1]], segments);
      const front = at(0.02);
      if (front === at(-0.02)) continue; // coupe ouverte : côté extérieur inconnu
      if (front) normal = normal.map((c) => -c);
      const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length ** 2));
      const foot = [a[0] + t * dx, a[1] + t * dy];
      const away = [point[0] - foot[0], point[1] - foot[1]];
      // Une fenêtre n'est pas dans l'angle : le point placé s'en écarte.
      const shy = Math.min(0.5, length / 2) / length, along = Math.max(shy, Math.min(1 - shy, t));
      const window = [a[0] + along * dx, a[1] + along * dy];
      walls.push({ foot, window, normal, distanceM: Math.hypot(...away), ahead: away[0] * normal[0] + away[1] * normal[1],
        azimuthDeg: (Math.atan2(normal[0], normal[1]) / D + 360) % 360 });
    }
    return walls;
  }
  // Une aile du bâtiment bouche-t-elle la vue juste devant cette fenêtre ?
  function recessed(p, normal, segments) {
    return [-60, -30, 0, 30, 60].some((turn) => {
      const c = Math.cos(turn * D), s = Math.sin(turn * D);
      const dx = 10 * (normal[0] * c - normal[1] * s), dy = 10 * (normal[0] * s + normal[1] * c);
      return segments.some(([a, b]) => {
        const ex = b[0] - a[0], ey = b[1] - a[1], det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-9) return false;
        const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / det, u = ((a[0] - p[0]) * dy - (a[1] - p[1]) * dx) / det;
        return t > 0 && t < 1 && u >= 0 && u <= 1;
      });
    });
  }
  const RECESS_M = 3;        // un mur dégagé est préféré, même un peu plus loin
  const MAX_DISTANCE_M = 3;  // un point plus éloigné n'est plus à la fenêtre
  const CLEARANCE_M = 0.2;   // recul du point placé devant le mur
  /* Mur 3D auquel la fenêtre semble appartenir. `z` : altitude des yeux, ou
   * null si elle est inconnue (l'emprise au sol sert alors de repère). Un point
   * à l'intérieur est rattaché de préférence au mur orienté comme sa façade,
   * et à un mur dégagé plutôt qu'à un renfoncement. */
  function nearestWall(items, point, z, azimuthDeg = null) {
    const shapes = items.map((item) => {
      if (!Number.isFinite(z) || !item.object.faces.wall?.length) return outline(item);
      const walls = slice(item, z, true);
      return wallsOf(walls, point).length ? walls : slice(item, z, false);
    });
    const enclosed = shapes.some((segments) => inside(point, segments));
    const walls = [];
    for (const segments of shapes) {
      const own = inside(point, segments);
      if (enclosed && !own) continue;
      for (const wall of wallsOf(segments, point)) {
        if (!own && (wall.distanceM > MAX_DISTANCE_M || wall.ahead < 0)) continue;
        const placed = wall.window.map((c, k) => c + CLEARANCE_M * wall.normal[k]);
        // Un mur mitoyen n'a pas de fenêtre.
        if (shapes.some((other) => inside(placed, other))) continue;
        if (own && shapes.some((other) => other.some((edge) => gap(placed, edge) < CLEARANCE_M - 0.01))) continue;
        const rank = wall.distanceM + (own && recessed(placed, wall.normal, segments) ? RECESS_M : 0);
        walls.push({ ...wall, placed, inside: own, rank });
      }
    }
    const matching = enclosed && Number.isFinite(azimuthDeg) ? walls.filter((w) => difference(w.azimuthDeg, azimuthDeg) <= 45) : [];
    return (matching.length ? matching : walls).sort((a, b) => a.rank - b.rank)[0] || null;
  }
  return Object.freeze({ MARGIN_DEG, defined, difference, visibleParts, sunSide, nearestWall });
});
