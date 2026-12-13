/* Raster bounds in LV95. Each cell stores the lower and upper terrain altitude. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../terrain'));
  else root.SolarRelief = factory(root.SolarTerrain);
})(globalThis, function (Terrain) {
  'use strict';
  // 2 m terrain up to 5 km from the field contour: ridges a few kilometres
  // away stay within metres, not within the 100 m regional cells. The local
  // grid approximation stays within 4 cm at 5 km (see docs/09).
  const NEAR = 5000, FAR = 100000, RADIUS = 6371000;
  const NEAR_TILE = 1000, FAR_TILE = 20000;
  // Ground within this horizontal distance of the panel point or of the
  // observer is not tested. Their heights come from the project, while one
  // 2 m cell and its margin cannot describe the ground right under them.
  // 3 m covers the whole cell that contains the point (diagonal 2.83 m).
  // Ignoring an obstacle can only keep a reflection, never remove one.
  const ENDPOINT_MARGIN = 3;
  const tileKey = (x, y, span) => Math.floor(x / span) + '_' + Math.floor(y / span);
  const gridDistance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const xy = pos => {
    const p = Terrain.lv95(pos);
    return [p.easting, p.northing];
  };

  function load(indexUrl, request = globalThis.fetch) {
    const tiles = new Map();
    const get = async (path, signal) => {
      const response = await request(new URL(path, indexUrl), { signal });
      if (!response.ok) throw new Error(String(response.status));
      return response;
    };
    async function tile(level, key, entry, signal) {
      if (!entry) return null;
      const id = level + '/' + key + '/' + entry.digest;
      if (tiles.has(id)) return tiles.get(id);
      const response = await get(entry.file, signal);
      const bytes = await response.arrayBuffer();
      const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      const digest = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
      if (digest !== entry.digest) throw new Error('Invalid terrain checksum');
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      const raw = await new Response(stream).arrayBuffer();
      const step = level === 'near' ? 2 : 100, span = level === 'near' ? NEAR_TILE : FAR_TILE;
      const size = span / step;
      if (raw.byteLength !== size * size * (level === 'near' ? 2 : 4)) throw new Error('Invalid terrain tile size');
      const result = { step, span, size, values: new Int16Array(raw), paired: level === 'far' };
      tiles.set(id, result);
      if (tiles.size > 256) tiles.delete(tiles.keys().next().value);
      return result;
    }
    return async (fields, signal) => {
      const index = await (await get(indexUrl, signal)).json();
      if (index.format !== 'siona-relief/1') throw new Error('Invalid terrain index');
      const result = { edition: index.edition, fields: {}, near: {}, far: {} };
      const wanted = { near: new Set(), far: new Set() };
      for (const field of fields) {
        const p = xy(field.center);
        const extent = Math.hypot(field.widthM, field.lengthM) / 2;
        result.fields[field.id] = true;
        for (const [level, span, radius] of [['near', NEAR_TILE, NEAR], ['far', FAR_TILE, FAR]]) {
          const reach = radius + extent + span * 0.002;
          for (let e = Math.floor((p[0] - reach) / span); e <= Math.floor((p[0] + reach) / span); e++) {
            for (let n = Math.floor((p[1] - reach) / span); n <= Math.floor((p[1] + reach) / span); n++) {
              const center = [(e + 0.5) * span, (n + 0.5) * span];
              if (gridDistance(p, center) <= reach + span * Math.SQRT1_2) wanted[level].add(e + '_' + n);
            }
          }
        }
      }
      const jobs = Object.entries(wanted).flatMap(([level, keys]) => [...keys].map(key => [level, key]));
      let missing = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (jobs.length && !signal?.aborted) {
          const [level, key] = jobs.pop();
          try {
            const loaded = await tile(level, key, index[level][key], signal);
            if (loaded) result[level][key] = loaded;
            else missing++;
          } catch { missing++; }
        }
      }));
      return { ...result, missing };
    };
  }

  function cell(data, level, x, y) {
    const span = level === 'near' ? NEAR_TILE : FAR_TILE;
    const tile = data[level]?.[tileKey(x, y, span)];
    if (!tile) return [-Infinity, Infinity];
    const col = Math.floor((x - Math.floor(x / span) * span) / tile.step);
    const row = Math.floor((y - Math.floor(y / span) * span) / tile.step);
    const i = (row * tile.size + col) * (tile.paired ? 2 : 1);
    const lo = tile.values[i], hi = tile.paired ? tile.values[i + 1] : lo;
    if (lo === -32768 || hi === -32768 || lo > hi) return [-Infinity, Infinity];
    if (tile.paired) return [lo, hi];
    // Near heights use quarter metres, including rounding in the allowance.
    const height = lo / 4;
    const uncertainty = height < 2000 ? 1.25 : 3;
    return [height - uncertainty, height + uncertainty];
  }

  function prepare(field, data, panel) {
    if (!data?.fields?.[field.id]) return { unavailable: true };
    const origin = xy(field.center), base = field.terrainAltitudeM + field.heightM;
    // Local Jacobian for true east/north to the Swiss grid, including convergence.
    const lat = field.center.lat * Math.PI / 180;
    const a = 6378137, e2 = 0.0066943799901413165;
    const w = Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    const rad = 180 / Math.PI;
    const east = xy({ ...field.center, lng: field.center.lng + 10 * rad * w / (a * Math.cos(lat)) });
    const north = xy({ ...field.center, lat: field.center.lat + 10 * rad * w ** 3 / (a * (1 - e2)) });
    const toGrid = (x, y) => [(east[0] - origin[0]) * x / 10 + (north[0] - origin[0]) * y / 10,
      (east[1] - origin[1]) * x / 10 + (north[1] - origin[1]) * y / 10];
    const [ex, ey] = toGrid(1, 0), [nx, ny] = toGrid(0, 1);
    const determinant = ex * ny - ey * nx;
    const azimuth = field.azimuthDeg * Math.PI / 180;
    const cosine = Math.cos(azimuth), sine = Math.sin(azimuth);
    function nearFootprint(easting, northing) {
      const de = easting - origin[0], dn = northing - origin[1];
      const x = (ny * de - nx * dn) / determinant, y = (ex * dn - ey * de) / determinant;
      const width = Math.max(0, Math.abs(x * cosine - y * sine) - field.widthM / 2);
      const length = Math.max(0, Math.abs(x * sine + y * cosine) - field.lengthM / 2);
      return Math.hypot(width, length) <= NEAR;
    }
    return { origin, base, toGrid, nearFootprint, extent: Math.max(...panel.corners.map(p => Math.hypot(p[0], p[1]))),
      data, minPanelHeight: Math.min(...panel.corners.map(p => p[2])), bounds: new Map() };
  }

  function levelAt(model, x, y) {
    const near = model.nearFootprint ? model.nearFootprint(x, y) : gridDistance([x, y], model.origin) <= NEAR + model.extent;
    return near ? 'near' : 'far';
  }

  const HORIZON_BINS = 180;
  const TAU = 2 * Math.PI;
  const tileMaximums = new WeakMap();
  function maximum(tile) {
    if (!tile) return 9015;
    if (tileMaximums.has(tile)) return tileMaximums.get(tile);
    let highest = -Infinity;
    for (let i = 1; i < tile.values.length; i += 2) {
      const value = tile.values[i];
      if (value === -32768) { highest = 9015; break; }
      highest = Math.max(highest, value);
    }
    tileMaximums.set(tile, highest);
    return highest;
  }

  function farHorizon(model) {
    const upper = new Float64Array(HORIZON_BINS);
    const width = TAU / HORIZON_BINS;
    const radius = FAR_TILE * Math.SQRT1_2 + model.extent * 1.01;
    const [east, north] = model.origin;
    const range = FAR * 1.01 + radius;
    for (let x = Math.floor((east - range) / FAR_TILE); x <= Math.floor((east + range) / FAR_TILE); x++) {
      for (let y = Math.floor((north - range) / FAR_TILE); y <= Math.floor((north + range) / FAR_TILE); y++) {
        const dx = (x + 0.5) * FAR_TILE - east, dy = (y + 0.5) * FAR_TILE - north;
        const distance = Math.hypot(dx, dy);
        if (distance > range) continue;
        const angle = Math.atan2(dx, dy);
        const half = distance <= radius ? Math.PI : Math.asin(radius / distance);
        const lowestPanel = model.base + model.minPanelHeight;
        const minimumDistance = Math.max(NEAR / 1.01, (distance - radius) / 1.01);
        const slope = Math.max(0, (maximum(model.data.far?.[x + '_' + y]) - lowestPanel) / minimumDistance);
        for (let bin = Math.floor((angle - half) / width); bin <= Math.floor((angle + half) / width); bin++) {
          const i = (bin + HORIZON_BINS) % HORIZON_BINS;
          upper[i] = Math.max(upper[i], slope);
        }
      }
    }
    return upper;
  }

  // Traverse each raster cell touched by the projected ray. Height in the
  // tangent frame is quadratic in distance once curvature is included.
  function sight(model, point, direction, limit, horizon = FAR, start = ENDPOINT_MARGIN) {
    if (model.unavailable) return 'missing';
    const outgoing = Number.isFinite(limit);
    const horizontal = Math.hypot(direction[0], direction[1]);
    // A vertical ray never leaves the ground excluded around its start.
    if (horizontal < 1e-10) return 'free';
    const [dx, dy] = model.toGrid(direction[0] / horizontal, direction[1] / horizontal);
    const [ox, oy] = model.toGrid(point[0], point[1]);
    const x0 = model.origin[0] + ox, y0 = model.origin[1] + oy;
    // The outgoing ray ends at the observer: skip the ground next to it too.
    const max = outgoing ? limit * horizontal - ENDPOINT_MARGIN : horizon;
    const slope = direction[2] / horizontal;
    const z = t => model.base + point[2] + slope * t + ((point[0] + direction[0] * t / horizontal) ** 2 +
      (point[1] + direction[1] * t / horizontal) ** 2) / (2 * RADIUS);
    const vertex = -RADIUS * slope - (point[0] * direction[0] + point[1] * direction[1]) / horizontal;
    const minimumHeight = (from, to) => z(Math.max(from, Math.min(to, vertex)));
    const edge = (v, d, step) => d > 0 ? (Math.floor(v / step) + 1) * step : Math.floor(v / step) * step;
    const exit = (x, y, step) => Math.min(max, dx ? (edge(x, dx, step) - x0) / dx : Infinity,
      dy ? (edge(y, dy, step) - y0) / dy : Infinity);
    let unknown = false, missing = false;
    for (let at = start; at < max;) {
      const x = x0 + dx * (at + 1e-6), y = y0 + dy * (at + 1e-6);
      const level = outgoing ? 'near' : levelAt(model, x, y);
      if (level === 'far' && Number.isFinite(model.minPanelHeight)) {
        model.horizon ??= farHorizon(model);
        const bearing = (Math.atan2(dx, dy) + TAU) % TAU;
        if (slope > model.horizon[Math.floor(bearing * HORIZON_BINS / TAU)]) break;
      }
      const step = level === 'near' ? 2 : 100;
      if (z(at) > 9100 && at >= vertex) break;
      const block = step * 10;
      const bx = Math.floor(x / block), by = Math.floor(y / block);
      const key = level + '/' + bx + '/' + by;
      let highBound = model.bounds.get(key);
      if (highBound === undefined) {
        highBound = -Infinity;
        for (let i = 0; i < 10 && highBound < Infinity; i++) {
          for (let j = 0; j < 10; j++) {
            highBound = Math.max(highBound, cell(model.data, level, bx * block + (i + 0.5) * step,
              by * block + (j + 0.5) * step)[1]);
          }
        }
        model.bounds.set(key, highBound);
      }
      const blockEnd = exit(x, y, block);
      const endX = x0 + dx * blockEnd, endY = y0 + dy * blockEnd;
      const withinLevel = outgoing || levelAt(model, endX, endY) === level;
      if (withinLevel && blockEnd > at && minimumHeight(at, blockEnd) > highBound) {
        at = blockEnd;
        continue;
      }
      let next = exit(x, y, step);
      // Do not reuse either source across the border between resolutions.
      if (!outgoing && levelAt(model, x0 + dx * next, y0 + dy * next) !== level) {
        let inside = at, outside = next;
        while (outside - inside > 1e-4) {
          const middle = (inside + outside) / 2;
          if (levelAt(model, x0 + dx * middle, y0 + dy * middle) === level) inside = middle;
          else outside = middle;
        }
        next = outside;
      }
      const end = Math.max(at + 1e-6, next);
      const middle = (at + Math.min(max, end)) / 2;
      const [low, high] = cell(model.data, level, x, y);
      const minimum = minimumHeight(at, Math.min(end, max));
      if (z(middle) < low) return 'blocked';
      if (!Number.isFinite(high)) missing = true;
      else if (minimum <= high) unknown = true;
      at = end;
    }
    return missing ? 'missing' : unknown ? 'unknown' : 'free';
  }

  // A cross-section below the lower bound of every cell it touches proves
  // that every ray in the envelope is obstructed. Failed proofs stay open.
  function sectionBlocked(model, points, level) {
    const grid = points.map(p => model.toGrid(p[0], p[1]));
    const maxHeight = Math.max(...points.map(p => model.base + p[2] + (p[0] ** 2 + p[1] ** 2) / (2 * RADIUS)));
    const step = level === 'near' ? 2 : 100;
    const margin = level === 'near' ? 1 : Math.max(2, Math.max(...points.map(p => Math.hypot(p[0], p[1]))) ** 2 / 18000000);
    const bounds = [0, 1].map(i => [Math.floor((model.origin[i] + Math.min(...grid.map(p => p[i])) - margin) / step),
      Math.floor((model.origin[i] + Math.max(...grid.map(p => p[i])) + margin) / step)]);
    // Blocks of 10 x 10 cells keep their lowest bound: a block above the
    // section clears all its cells at once, so wide 2 m sections stay cheap.
    const blocks = bounds.map(([low, high]) => [Math.floor(low / 10), Math.floor(high / 10)]);
    if ((blocks[0][1] - blocks[0][0] + 1) * (blocks[1][1] - blocks[1][0] + 1) > 4096) return false;
    model.lows ??= new Map();
    for (let bx = blocks[0][0]; bx <= blocks[0][1]; bx++) {
      for (let by = blocks[1][0]; by <= blocks[1][1]; by++) {
        const key = level + '/' + bx + '/' + by;
        let lowBound = model.lows.get(key);
        if (lowBound === undefined) {
          lowBound = Infinity;
          for (let i = 0; i < 10 && lowBound > -Infinity; i++) {
            for (let j = 0; j < 10; j++) {
              lowBound = Math.min(lowBound, cell(model.data, level, (bx * 10 + i + 0.5) * step, (by * 10 + j + 0.5) * step)[0]);
            }
          }
          model.lows.set(key, lowBound);
        }
        if (lowBound > maxHeight) continue;
        for (let x = Math.max(bounds[0][0], bx * 10); x <= Math.min(bounds[0][1], bx * 10 + 9); x++) {
          for (let y = Math.max(bounds[1][0], by * 10); y <= Math.min(bounds[1][1], by * 10 + 9); y++) {
            if (cell(model.data, level, (x + 0.5) * step, (y + 0.5) * step)[0] <= maxHeight) return false;
          }
        }
      }
    }
    return true;
  }

  function blocksObserver(model, panel, target) {
    if (model.unavailable) return false;
    const count = Math.max(16, Math.ceil(Math.hypot(target[0], target[1]) / 2));
    const shortest = Math.min(...panel.corners.map(p => Math.hypot(target[0] - p[0], target[1] - p[1])));
    for (let i = 1; i < count; i++) {
      const f = i / count;
      // Same exclusion as sight(): no section touches the ground next to either end.
      if (f * shortest < ENDPOINT_MARGIN || (1 - f) * shortest < ENDPOINT_MARGIN) continue;
      if (sectionBlocked(model, panel.corners.map(p => p.map((v, j) => v + f * (target[j] - v))), 'near')) return true;
    }
    return false;
  }

  function blocksSun(model, patches, directions) {
    if (model.unavailable || directions.some(d => d[2] <= 0)) return false;
    const horizontal = Math.hypot(directions[0][0], directions[0][1]);
    if (horizontal < 1e-8) return false;
    return patches.every(patch => {
      for (let distance = ENDPOINT_MARGIN; distance <= FAR; distance += distance < 100 ? 2 : Math.max(2, distance * 0.025)) {
        const points = patch.flatMap(p => directions.map(d => p.map((v, j) => v + distance / horizontal * d[j])));
        const radii = points.map(p => Math.hypot(p[0], p[1]));
        if (Math.max(...radii) > FAR) break;
        const boundary = NEAR + model.extent;
        if (Math.min(...radii) <= boundary && Math.max(...radii) > NEAR - 1) continue;
        if (sectionBlocked(model, points, Math.max(...radii) <= NEAR - 1 ? 'near' : 'far')) return true;
      }
      return false;
    });
  }

  // Lowest and highest near terrain (absolute, margins included) under a
  // square given in metres east/north of the field centre. null if a cell
  // is missing or the square leaves the near grid.
  function groundRange(model, x0, y0, x1, y1) {
    if (model.unavailable) return null;
    const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => model.toGrid(x, y));
    const xs = corners.map(p => p[0] + model.origin[0]), ys = corners.map(p => p[1] + model.origin[1]);
    let low = Infinity, high = -Infinity;
    for (let x = Math.floor(Math.min(...xs) / 2) * 2; x < Math.max(...xs); x += 2) {
      for (let y = Math.floor(Math.min(...ys) / 2) * 2; y < Math.max(...ys); y += 2) {
        const [a, b] = cell(model.data, 'near', x + 1, y + 1);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
        low = Math.min(low, a); high = Math.max(high, b);
      }
    }
    return Number.isFinite(low) ? [low, high] : null;
  }

  return { NEAR, FAR, load, prepare, sight, blocksObserver, blocksSun, groundRange };
});
