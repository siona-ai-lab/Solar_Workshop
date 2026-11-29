/* Independent implementation of Meeus solar equations described by NOAA.
 * Geocentric direction, geometric elevation (no atmospheric refraction).
 * Reference and accuracy scope: docs/04-calcul-instantane.md. No SPA code used.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolarSun = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const D = Math.PI / 180;
  const wrap = (x) => ((x % 360) + 360) % 360;
  const clamp = (x) => Math.max(-1, Math.min(1, x));
  function position(instant, location) {
    const date = new Date(instant);
    if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 1901 || date.getUTCFullYear() > 2099) throw new Error('Date solaire hors de la plage 1901–2099.');
    if (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lng) || Math.abs(location.lat) > 80 || Math.abs(location.lng) > 180) throw new Error('Position solaire invalide.');
    const T = (date.getTime() / 86400000 + 2440587.5 - 2451545) / 36525;
    const L = wrap(280.46646 + T * (36000.76983 + T * 0.0003032));
    const M = wrap(357.52911 + T * (35999.05029 - 0.0001537 * T)) * D;
    const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    const C = Math.sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T))
      + Math.sin(2 * M) * (0.019993 - 0.000101 * T) + 0.000289 * Math.sin(3 * M);
    const omega = (125.04 - 1934.136 * T) * D;
    const lambda = (L + C - 0.00569 - 0.00478 * Math.sin(omega)) * D;
    const epsilon = (23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega)) * D;
    const declination = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
    const y = Math.tan(epsilon / 2) ** 2;
    const equationMinutes = 4 / D * (y * Math.sin(2 * L * D) - 2 * e * Math.sin(M)
      + 4 * e * y * Math.sin(M) * Math.cos(2 * L * D) - 0.5 * y * y * Math.sin(4 * L * D) - 1.25 * e * e * Math.sin(2 * M));
    const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + date.getUTCMilliseconds() / 60000;
    const hourAngle = (wrap((minutes + equationMinutes + 4 * location.lng) / 4) - 180) * D;
    const phi = location.lat * D;
    const vector = [
      -Math.cos(declination) * Math.sin(hourAngle),
      Math.cos(phi) * Math.sin(declination) - Math.sin(phi) * Math.cos(declination) * Math.cos(hourAngle),
      Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle)
    ];
    const distanceAU = 1.000001018 * (1 - e * e) / (1 + e * Math.cos(M + C * D));
    return {
      vector, azimuthDeg: wrap(Math.atan2(vector[0], vector[1]) / D),
      elevationDeg: Math.asin(clamp(vector[2])) / D,
      radiusDeg: 0.266563 / distanceAU
    };
  }

  const localFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  function zurichInput(instant) {
    const p = Object.fromEntries(localFormatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
  }
  // Return both occurrences of a repeated autumn hour; never normalize a missing spring hour.
  function resolveZurich(value) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return [];
    const full = value.length === 16 ? value + ':00' : value;
    const naive = Date.parse(full + 'Z');
    if (!Number.isFinite(naive)) return [];
    return [2, 1].map((offset) => new Date(naive - offset * 3600000).toISOString())
      .filter((instant) => zurichInput(instant) === full);
  }
  return Object.freeze({ position, zurichInput, resolveZurich });
});
