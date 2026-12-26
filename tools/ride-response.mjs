// Offline validation of Ridgeline's symmetric, small-amplitude heave mode.
// Run node tools/ride-response.mjs from the repository root.
import { Chassis, SPEC, tunes } from "../src/drive/dynamics.mjs";

const plus = ([a, b], [c, d]) => [a + c, b + d];
const minus = ([a, b], [c, d]) => [a - c, b - d];
const product = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c];
const norm = ([a, b]) => Math.hypot(a, b);
const amplitude = 0.001;

// The four identical wheel inputs leave no pitch, roll or anti-roll force.
// In this case a quarter of the body mass couples to one wheel mass. The
// closed-form frequency response uses continuous time, independent of the
// program's time step or update order.
function analytic(frequency, tune) {
  const w = 2 * Math.PI * frequency;
  const S = [SPEC.springK, w * tunes[tune]];
  const T = [SPEC.tireK, w * SPEC.tireC];
  const body = minus(S, [(SPEC.mass / 4) * w * w, 0]);
  const wheel = minus(plus(S, T), [SPEC.unsprung * w * w, 0]);
  const determinant = minus(product(body, wheel), product(S, S));
  return (w * w * amplitude * norm(product(S, T))) / norm(determinant);
}
function observed(frequency, tune, hz) {
  const model = new Chassis();
  const w = 2 * Math.PI * frequency;
  let sin = 0,
    cos = 0,
    n = 0;
  // Exclude eight seconds of start-up. Integrate another eight seconds,
  // always an integer number of periods for the frequencies tested here.
  for (let i = 1; i <= 16 * hz; i++) {
    const theta = (w * i) / hz,
      h = amplitude * Math.sin(theta);
    model.step([h, h, h, h], 1 / hz, tune);
    if (model.wheels.some((q) => q.load <= 0 || Math.abs(q.compression) >= SPEC.stopTravel))
      throw Error("The linear regime was exceeded");
    if (Math.abs(model.roll) + Math.abs(model.pitch) > 1e-9) throw Error("Lost symmetry");
    if (i <= 8 * hz) continue;
    sin += model.az * Math.sin(theta);
    cos += model.az * Math.cos(theta);
    n++;
  }
  return (2 * Math.hypot(sin, cos)) / n;
}
console.log(
  "damper,frequency_hz,step_hz,input_amplitude_m,exact_accel_amplitude_mps2,model_accel_amplitude_mps2,absolute_error_pct",
);
for (const tune of ["trail", "firm"])
  for (const frequency of [0.5, 1, 1.5, 2, 3, 5, 8, 10, 12, 15]) {
    const exact = analytic(frequency, tune);
    for (const hz of [240, 480, 960]) {
      const result = observed(frequency, tune, hz);
      const err100 = 100 * Math.abs(result / exact - 1);
      console.log([tune, frequency, hz, amplitude, exact, result, err100].join(","));
    }
  }
