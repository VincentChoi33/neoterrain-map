// Pure operations on a north-up, approximately metric raster.
// Normalized coordinates use [0,0] at the north-west corner. Windows are half-open.
export const classNames = ["water", "built", "steep", "trees", "other"];
export const source = "ESA WorldCover 2021 v200 + Mapzen Terrain Tiles";
export const credit =
  "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium";
export const heights =
  "Elevation via Mapzen Terrain Tiles. SRTM and GMTED2010 data courtesy of the U.S. Geological Survey.";
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const full = ({ grid: n }) => [0, 0, n, n];

export function slopeAt(z, n, spacing, i) {
  const x = i % n;
  const left = x ? i - 1 : i,
    right = x + 1 < n ? i + 1 : i;
  const up = i >= n ? i - n : i,
    down = i + n < z.length ? i + n : i;
  const east = (z[right] - z[left]) / ((right - left) * spacing);
  const south = (z[down] - z[up]) / (((down - up) / n) * spacing);
  return (Math.atan(Math.hypot(east, south)) * 180) / Math.PI;
}

export function unpack(id, meta, buffer) {
  const { grid: n, cell } = meta;
  const count = n * n;
  if (!Number.isInteger(n) || n < 2 || n > 1024 || !(cell > 0) || buffer.byteLength !== count * 5) {
    throw new RangeError("Invalid raster length or resolution");
  }
  const view = new DataView(buffer);
  const z = new Int16Array(count),
    slope = new Float32Array(count);
  for (let i = 0; i < count; i++) z[i] = view.getInt16(2 * i, true);
  for (let i = 0; i < count; i++) slope[i] = slopeAt(z, n, cell, i);
  return {
    ...meta,
    id,
    z,
    slope,
    cover: new Uint8Array(buffer, 2 * count, count),
    veg: new Int8Array(buffer, 3 * count, count),
    wet: new Int8Array(buffer, 4 * count, count),
  };
}

export function windowOf({ grid: n }, a, b) {
  const lo = a.map((v, i) => clamp(Math.floor(Math.min(v, b[i]) * n), 0, n - 1));
  const hi = a.map((v, i) => clamp(Math.ceil(Math.max(v, b[i]) * n), lo[i] + 1, n));
  return [...lo, ...hi];
}

export function coordinates({ bounds: [w, s, e, n] }, x, y) {
  return [w + (e - w) * x, n - (n - s) * y];
}

export function cellAt(scene, x, y) {
  const { grid: n } = scene;
  const col = clamp(Math.floor(x * n), 0, n - 1),
    row = clamp(Math.floor(y * n), 0, n - 1);
  const i = col + row * n;
  const [lon, lat] = coordinates(scene, (col + 0.5) / n, (row + 0.5) / n);
  return {
    index: i,
    x,
    y,
    lon,
    lat,
    elevation: scene.z[i],
    slope: scene.slope[i],
    code: scene.cover[i],
    ndvi: scene.veg[i] / 100,
    ndwi: scene.wet[i] / 100,
  };
}

// Never label an unflagged cell as safe or passable. A steep tree-covered
// cell counts once in the area totals. The inspector retains its cover code.
export function category(code, slope, limit) {
  if (code === 80) return "water";
  if (code === 50) return "built";
  if (slope > limit) return "steep";
  if (code === 10) return "trees";
  return "other";
}

export function analyse(scene, limit, window = full(scene)) {
  const { grid: n } = scene;
  const [x0, y0, x1, y1] = window;
  if (
    !window.every(Number.isInteger) ||
    x0 < 0 ||
    y0 < 0 ||
    x1 > n ||
    y1 > n ||
    x0 >= x1 ||
    y0 >= y1 ||
    !Number.isFinite(limit) ||
    limit < 0 ||
    limit > 90
  )
    throw new RangeError("Invalid analysis settings");
  const mask = new Uint8Array(n * n);
  const counts = Object.fromEntries(classNames.map((k) => [k, 0]));
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < mask.length; i++) {
    const kind = category(scene.cover[i], scene.slope[i], limit);
    mask[i] = classNames.indexOf(kind);
    if (i % n >= x0 && i % n < x1 && i >= y0 * n && i < y1 * n) {
      counts[kind]++;
      min = Math.min(scene.z[i], min);
      max = Math.max(scene.z[i], max);
    }
  }
  return { mask, counts, window, limit, min, max, total: (x1 - x0) * (y1 - y0) };
}

export function section(s, a, b, limit) {
  const length = Math.hypot(a[0] - b[0], a[1] - b[1]) * s.grid;
  const steps = Math.ceil(length);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / (steps || 1);
    const p = cellAt(s, a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]));
    return { ...p, distance: length * s.cell * t, kind: category(p.code, p.slope, limit) };
  });
}

export function summary(s, r) {
  const [x0, y0, x1, y1] = r.window;
  return {
    scene: s.id,
    source,
    attribution: [credit, heights],
    land_cover_license: "https://creativecommons.org/licenses/by/4.0/",
    grid_sha256: s.sha256,
    grid_bounds_wsen: s.bounds,
    grid_width: s.grid,
    cell_m: s.cell,
    window_wsen: [...coordinates(s, x0 / s.grid, y1 / s.grid), ...coordinates(s, x1 / s.grid, y0 / s.grid)],
    cell_window: r.window,
    area_m2: r.total * s.cell * s.cell,
    counts: r.counts,
    elevation_range_m: [r.min, r.max],
    slope_threshold_deg: r.limit,
    rules:
      "First match in order: permanent water, built-up, slope above threshold, tree cover, remainder. Approximate areas. No passability inference.",
    coordinate_reference:
      "WGS84 longitude, latitude. Cell indices start in the northwest. End indices are exclusive.",
  };
}

// Coalesce identical row runs vertically. The resulting rectangles partition
// the selected area exactly, without the topology loss of a simplified outline.
export function geoJSON(s, r) {
  const metadata = summary(s, r);
  const [x0, y0, x1, y1] = r.window;
  const n = s.grid,
    blocks = [];
  let previous = new Map();
  for (let y = y0; y < y1; y++) {
    const current = new Map();
    for (let x = x0; x < x1;) {
      const start = x,
        type = r.mask[y * n + x];
      while (x < x1 && r.mask[y * n + x] === type) x++;
      const key = [type, start, x].join("/");
      let block = previous.get(key);
      if (block) block.cells[3] = y + 1;
      else {
        block = { kind: classNames[type], cells: [start, y, x, y + 1] };
        blocks.push(block);
      }
      current.set(key, block);
    }
    previous = current;
  }
  const features = blocks.map((properties) => {
    const [a, b, c, d] = properties.cells;
    const [w, south] = coordinates(s, a / n, d / n),
      [e, north] = coordinates(s, c / n, b / n);
    return {
      type: "Feature",
      properties: { ...properties, area_m2: (c - a) * (d - b) * s.cell ** 2 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [w, south],
            [e, south],
            [e, north],
            [w, north],
            [w, south],
          ],
        ],
      },
    };
  });
  return { type: "FeatureCollection", bbox: metadata.window_wsen, metadata, features };
}

export function profileCSV(points) {
  return (
    [
      "distance_m,longitude,latitude,elevation_m,slope_deg,worldcover_code,ndvi,ndwi,class",
      ...points.map((p) =>
        [
          p.distance.toFixed(1),
          p.lon.toFixed(7),
          p.lat.toFixed(7),
          p.elevation,
          p.slope.toFixed(2),
          p.code,
          p.ndvi,
          p.ndwi,
          p.kind,
        ].join(","),
      ),
    ].join("\r\n") + "\r\n"
  );
}
