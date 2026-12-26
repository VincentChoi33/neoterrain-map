import { terrainRay } from "./terrain.mjs";
const vector = (a, b, c) => [a, b, c];

// A forward-facing fan attached to the roof. Synthetic rays intercept the
// mathematical ground only. No simulated intensity or return from foliage.
export function sweep(run, key, cols = 104, rows = 28) {
  const body = run[key],
    co = Math.cos(run.yaw),
    si = Math.sin(run.yaw);
  const climb = Math.sin(body.pitch),
    level = Math.cos(body.pitch),
    left = Math.sin(body.roll),
    right = Math.cos(body.roll);
  // The mount rotates with the cabin, using the same pitch and roll as the beams.
  const mountY = 1.34 * level + 0.38 * climb,
    mountS = 0.38 * level - 1.34 * climb,
    mountX = -mountY * left;
  const origin = [
    run.x + mountX * co + mountS * si,
    body.y + mountY * right,
    run.s - mountX * si + mountS * co,
  ];
  const list = [];
  for (let j = 0; j < rows; j++) {
    const angle = ((-54 + (57 * j) / (rows - 1)) * Math.PI) / 180;
    const yy = Math.sin(angle),
      len = Math.cos(angle);
    for (let i = 0; i < cols; i++) {
      const phi = ((-63 + (126 * i) / (cols - 1)) * Math.PI) / 180;
      const x = len * Math.sin(phi),
        s = len * Math.cos(phi);
      const z0 = s * level - yy * climb,
        y0 = yy * level + s * climb;
      const x1 = x * right - y0 * left,
        y1 = y0 * right + x * left;
      const dir = vector(x1 * co + z0 * si, y1, z0 * co - x1 * si);
      const hit = terrainRay(run.height, origin, dir, 38, 0.4);
      if (hit) list.push(...hit);
    }
  }
  return { origin, hits: Float32Array.from(list), rays: cols * rows };
}
