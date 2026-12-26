// Road coordinates: x is right, s is forward. The renderer uses z = -s.
// Metres throughout. These are constructed test surfaces with known inputs,
// deliberately independent of the 30 m cells in the separate regional atlas.
export const END = 560;
export const names = ["ridge", "ruts", "washboard"];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const smooth = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
export const centre = (s) =>
  7.6 * Math.sin(s * 0.036) + 5.4 * Math.sin(s * 0.018 + 0.28) - 1.72 * Math.cos(0.064 * s);
export const centreSlope = (s) =>
  0.2736 * Math.cos(s * 0.036) + 0.0972 * Math.cos(s * 0.018 + 0.28) + 0.11008 * Math.sin(0.064 * s);
export const hillside = (s) =>
  2.3 * Math.sin(0.051 * s - 0.58) +
  0.96 * Math.sin(0.113 * s + 0.36) +
  0.031 * s +
  1.7 * Math.cos(s * 0.022);
const sq = (x) => x * x;
export function terrain(x, s, course = "ridge") {
  const lateral = x - centre(s),
    q = Math.abs(lateral);
  const bend = 0.043 * Math.sin(s * 0.16) + 0.04 * Math.cos(0.075 * s);
  let z = hillside(s) - 0.013 * sq(Math.min(3.3, q)) + clamp(lateral, -4, 4) * bend;
  const shoulder = smooth((q - 2.9) / 2);
  const b = Math.max(0, q - 3.1);
  const edge =
    (lateral > 0 ? -1 : 1) * b * (0.33 + 0.14 * Math.sin(0.17 * s + 0.06 * b)) +
    0.53 * Math.sin(s * 0.23 + x * 0.73) +
    0.32 * Math.cos(x * 0.68 - s * 0.39) +
    0.19 * Math.cos(x * 1.33 + s * 0.93);
  z += edge * shoulder;
  if (q > 5.1) return z;
  const small =
    0.01 * Math.sin(s * 2.62 + lateral * 1.3) +
    0.003 * Math.cos(5.4 * s - lateral * 2.7) +
    0.009 * Math.sin(s * 1.33 - lateral * 3);
  let input = 0;
  if (course === "ridge") {
    // Staggered rounded rock steps and alternating cross-slope.
    const cycle = ((s % 23) + 23) % 23;
    input =
      0.052 * Math.sin(s * 0.96 + lateral * 0.9) +
      0.025 * Math.sin(s * 1.69 - 0.66 * lateral) +
      0.135 * Math.exp(-sq((cycle - 5.1) / 1.12)) * Math.exp(-sq((lateral + 0.91) / 1.34)) +
      0.18 * Math.exp(-sq((cycle - 12.9) / 1.23)) * Math.exp(-sq((lateral - 0.7) / 1.08)) +
      0.082 * Math.exp(-sq((cycle - 18.7) / 0.83));
  } else if (course === "ruts") {
    const rut = Math.abs(lateral - 0.42 * Math.sin(s * 0.58)) - 0.95;
    input =
      -0.17 * Math.exp(-sq(rut / 0.5)) * (0.72 + 0.27 * Math.cos(0.81 * s)) +
      0.046 * Math.sin(1.6 * s + 0.75 * lateral) +
      0.042 * Math.sin(1.25 * s) * clamp(lateral, -1.7, 1.7);
  } else if (course === "washboard") {
    // 1.55 m corrugations with a quieter interval between patches.
    input =
      0.03 * Math.sin((2 * Math.PI * (s + 0.035 * lateral)) / 1.55) * (0.7 + 0.3 * Math.cos(s * 0.23)) +
      0.018 * Math.sin(s * 1.2);
  }
  return z + (small + input) * (1 - shoulder);
}

export function makeRoad(course) {
  if (!names.includes(course)) throw RangeError("Unknown course");
  return (x, s) => terrain(x, s, course);
}

// First crossing of a downward ray with the same continuous surface used
// for wheel contact. Refine the first sign change, never draw past the crest.
export function terrainRay(height, origin, vector, range = 40, step = 0.32) {
  const [x, y, s] = origin,
    [dx, dy, ds] = vector;
  if (!(step > 0 && range > 0 && Number.isFinite(range))) throw RangeError("Bad ray interval");
  const len = Math.hypot(dx, dy, ds);
  if (!(len > 0)) throw RangeError("Zero direction");
  const gap = (d) => y + (dy * d) / len - height(x + (dx * d) / len, s + (ds * d) / len);
  if (gap(0) <= 0) return null;
  let low = 0;
  while (low < range) {
    let high = Math.min(low + step, range);
    if (gap(high) <= 0) {
      for (let j = 0; j < 9; j++) {
        const mid = (low + high) / 2;
        if (gap(mid) > 0) low = mid;
        else high = mid;
      }
      const t = (low + high) / 2;
      return [x + (dx * t) / len, y + (dy * t) / len, s + (ds * t) / len, t];
    }
    low = high;
  }
  return null;
}
