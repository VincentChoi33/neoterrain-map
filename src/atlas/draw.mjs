import { clamp, classNames, cellAt, coordinates } from "./terrain.mjs";

// Same palette on the raster, profile strip, swatches and exports legend.
export const palette = {
  water: "#297fae",
  built: "#a57586",
  steep: "#e37739",
  trees: "#4e8659",
  other: "#c7b079",
};
const ramp = [
  [55, 151, 185],
  [188, 144, 159],
  [246, 146, 79],
  [127, 168, 106],
  [214, 202, 152],
];
const ink = "#163d34",
  green = "#146550",
  offwhite = "#fcfdfa";
const mix = (a, b, t) => a * (1 - t) + b * t;
function surface(size) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  return c;
}

// Build the lighting and image texture once. The threshold only changes the
// class colour, so no external requests or repeat elevation calculations occur.
export function textures(scene, image) {
  const n = scene.grid,
    N = n * 3;
  const base = surface(N),
    mask = surface(N),
    ctx = base.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, N, N);
  const colour = ctx.getImageData(0, 0, N, N);
  const pixels = colour.data;
  const light = new Float32Array(N * N),
    relief = new Float32Array(n * n);
  const { z } = scene;
  for (let i = 0; i < z.length; i++) {
    const u = i % n;
    const x = (z[u < n - 1 ? i + 1 : i] - z[u ? i - 1 : i]) / (2 * scene.cell);
    const y = (z[i + n < z.length ? i + n : i] - z[i >= n ? i - n : i]) / (2 * scene.cell);
    // Northwest illumination. Preserve texture even on steep shaded faces.
    relief[i] = (0.62 + 0.5 * x + 0.61 * y) / Math.hypot(1, x, y);
  }
  const blend = (a, x, y) => {
    const i = Math.floor(x),
      j = Math.floor(y);
    const k = i + j * n,
      r = i === n - 1 ? 0 : 1,
      d = j === n - 1 ? 0 : n;
    return mix(mix(a[k], a[k + r], x - i), mix(a[k + d], a[k + d + r], x - i), y - j);
  };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = x + y * N,
        j = 4 * i;
      const sx = Math.max(0, (x - 1) / 3),
        sy = Math.max(0, (y - 1) / 3);
      const lit = blend(relief, sx, sy);
      const height = blend(z, sx, sy);
      const lum = pixels[j] * 0.23 + pixels[j + 1] * 0.64 + pixels[j + 2] * 0.13;
      const ocean = scene.cover[((x / 3) | 0) + ((y / 3) | 0) * n] === 80;
      const line = !ocean && height > 40 && Math.abs(height / 50 - Math.round(height / 50)) < 0.024;
      light[i] = ocean ? 0.88 + lum / 600 : (0.5 + 0.5 * lit + lum / 500) * (line ? 0.74 : 1);
      const exposure = 1.04 + 0.22 * (lit - 0.5);
      pixels[j] = pixels[j] * exposure * 0.99;
      pixels[j + 1] = pixels[j + 1] * exposure * 1.08;
      pixels[j + 2] = pixels[j + 2] * exposure * 1.095 + 6;
    }
  }
  ctx.putImageData(colour, 0, 0);
  const ac = mask.getContext("2d"),
    out = ac.createImageData(N, N);
  function shade(types, highlight) {
    const p = out.data;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const k = ((x / 3) | 0) + ((y / 3) | 0) * n;
        const kind = types[k];
        const colour = ramp[kind],
          i = x + y * N,
          j = i * 4;
        const muted = highlight !== null && classNames[kind] !== highlight;
        const mult = light[i] * (highlight !== null && !muted ? 1.15 : 1);
        if (muted) {
          const l = mult * 95;
          p[j] = l * 0.9;
          p[j + 1] = l * 1.03;
          p[j + 2] = l;
        } else {
          p[j] = colour[0] * mult;
          p[j + 1] = colour[1] * mult;
          p[j + 2] = colour[2] * mult;
        }
        p[j + 3] = 255;
      }
    }
    ac.putImageData(out, 0, 0);
  }
  return { base, mask, shade };
}

function ctxFor(canvas) {
  const width = canvas.clientWidth,
    height = canvas.clientHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const c = canvas.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, width, height);
  return [c, width, height];
}

// Square, north-up source. The viewport always stays inside the sampled data.
export function frame(canvas, view) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const size = Math.max(w, h) * view.zoom;
  const x = clamp(0.5 * w - view.cx * size, w - size, 0);
  const y = clamp(0.5 * h - view.cy * size, h - size, 0);
  return {
    w,
    h,
    size,
    x,
    y,
    world: (u, v) => [clamp((u - x) / size, 0, 1), clamp((v - y) / size, 0, 1)],
    screen: (p) => [x + p[0] * size, y + p[1] * size],
  };
}

function dot(c, x, y, r, fill, stroke, width) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
}

export function renderMap(canvas, state, view, t) {
  const [c, w, h] = ctxFor(canvas);
  if (!w || !h) return;
  const { x, y, size, screen } = frame(canvas, view);
  const { base, mask } = state.layers;
  c.drawImage(view.mode === "photo" ? base : mask, x, y, size, size);
  if (view.mode === "split") {
    c.save();
    c.beginPath();
    c.rect(0, 0, view.split * w, h);
    c.clip();
    c.drawImage(base, x, y, size, size);
    c.restore();
  }
  const limits = state.result.window.map((v) => v / state.scene.grid);
  const sel = state.dragBox || (state.partial ? [limits.slice(0, 2), limits.slice(2)] : null);
  if (sel) {
    const [a, b] = screen(sel[0]),
      [d, e] = screen(sel[1]);
    c.save();
    c.beginPath();
    c.rect(0, 0, w, h);
    c.rect(a, b, d - a, e - b);
    c.fillStyle = "rgba(11,27,28,.36)";
    c.fill("evenodd");
    c.strokeStyle = "#fff";
    c.lineWidth = 2;
    c.setLineDash([7, 4]);
    c.strokeRect(a, b, d - a, e - b);
    c.restore();
  }
  const [p, q] = state.ends.map(screen);
  c.save();
  c.beginPath();
  c.moveTo(...p);
  c.lineTo(...q);
  c.lineWidth = 4;
  c.strokeStyle = "rgba(10,37,32,.62)";
  c.stroke();
  c.strokeStyle = "#fff";
  c.lineWidth = 2;
  c.stroke();
  c.fillStyle = ink;
  c.font = "800 12px Manrope, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  [p, q].forEach(([px, py], i) => {
    dot(c, px, py, 13, ink, "#fff", 2);
    c.fillStyle = "#fff";
    c.fillText(i ? "B" : "A", px, py);
  });
  c.restore();
  if (state.modeStart) {
    dot(c, ...screen(state.modeStart), 7, "#e16b23", "#fff", 2);
  }
  if (state.probe) {
    const [px, py] = screen(state.probe);
    dot(c, px, py, 8, "#fff", ink, 2);
    dot(c, px, py, 4, "#16483b");
    if (!state.pointInfo && !state.mode) {
      const p = cellAt(state.scene, ...state.probe);
      const label = p.elevation + " m";
      c.font = "500 12px Plex, monospace";
      const tw = c.measureText(label).width + 16;
      const lx = clamp(px - tw / 2, 4, w - tw - 4),
        ly = py < 48 ? py + 16 : py - 41;
      if (px >= 0 && px < w && py >= 0 && py < h) {
        c.fillStyle = "#102e26";
        c.beginPath();
        c.roundRect(lx, ly, tw, 24, 5);
        c.fill();
        c.fillStyle = "#fff";
        c.fillText(label, lx + 8, ly + 16);
      }
    }
  }
  // A dual scale in local metres, independent of device pixel ratio.
  const metres = state.scene.cell * state.scene.grid;
  const dist = [2000, 1000, 500, 250, 100, 50].find((m) => (m * size) / metres <= Math.min(w / 4, 110)) || 50;
  return { px: (dist * size) / metres, label: dist >= 1000 ? dist / 1000 + " km" : dist + " m" };
}

export function plotBox(w, h) {
  return { x: 42, width: Math.max(1, w - 53), y: 9, height: Math.max(1, h - 34) };
}

export function renderChart(canvas, profile, position) {
  const [c, w, h] = ctxFor(canvas);
  if (!w || !h || !profile.length) return;
  const box = plotBox(w, h);
  const base = box.y + box.height;
  const top = Math.max(...profile.map((p) => p.elevation)),
    bottom = Math.min(0, ...profile.map((p) => p.elevation));
  const tick = top - bottom > 350 ? 100 : top - bottom > 120 ? 50 : 10;
  const ymax = Math.max(tick, Math.ceil(top / tick) * tick);
  const span = Math.max(1, profile.length - 1);
  const X = (i) => box.x + (i / span) * box.width;
  const Y = (p) => base - ((p.elevation - bottom) / (ymax - bottom)) * box.height;
  c.lineWidth = 1;
  c.strokeStyle = "#dce5df";
  c.font = "500 10px Plex, monospace";
  c.textAlign = "right";
  for (let j = 0; j <= 2; j++) {
    const cy = box.y + (j * box.height) / 2;
    c.setLineDash([2, 3]);
    c.beginPath();
    c.moveTo(box.x, cy);
    c.lineTo(w - 10, cy);
    c.stroke();
    c.fillStyle = "#536d63";
    c.fillText(Math.round(ymax - ((ymax - bottom) * j) / 2) + " m", box.x - 7, cy + 3);
  }
  c.setLineDash([]);
  const grad = c.createLinearGradient(0, box.y, 0, base);
  grad.addColorStop(0, "#70b99f95");
  grad.addColorStop(1, "#8fc4a826");
  c.beginPath();
  c.moveTo(X(0), base);
  profile.forEach((v, i) => c.lineTo(X(i), Y(v)));
  c.lineTo(X(span), base);
  c.closePath();
  c.fillStyle = grad;
  c.fill();
  c.beginPath();
  c.strokeStyle = green;
  c.lineWidth = 1.8;
  c.lineJoin = "round";
  profile.forEach((v, i) => c.lineTo(X(i), Y(v)));
  c.stroke();
  profile.slice(0, -1).forEach((v, i) => {
    c.fillStyle = palette[v.kind];
    c.fillRect(X(i), base + 2, box.width / span + 0.5, 5);
  });
  const count = w > 600 ? 6 : 3;
  c.fillStyle = "#456258";
  for (let i = 0; i <= count; i++) {
    const d = (profile.at(-1).distance * i) / count;
    const txt =
      i === 0 ? "A" : i === count ? "B" : d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(1) + " km";
    c.textAlign = i === 0 ? "left" : i === count ? "right" : "center";
    c.fillText(txt, X((i / count) * span), base + 21);
  }
  if (position !== null) {
    const i = clamp(Math.round(span * position), 0, profile.length - 1);
    c.lineWidth = 1;
    c.strokeStyle = ink;
    c.beginPath();
    c.moveTo(X(i), box.y - 2);
    c.lineTo(X(i), base + 8);
    c.stroke();
    dot(c, X(i), Y(profile[i]), 4.5, ink, offwhite, 2);
  }
}
