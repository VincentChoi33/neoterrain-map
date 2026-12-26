import { Run } from "./dynamics.mjs";
import { END } from "./terrain.mjs";

export const speeds = [8, 16, 24, 32, 40, 48];

// An independent run with a constant speed and line. Two seconds of
// approach plus up to 15 m of lead-in keep transients out of the window.
export function trial(course, speed, station, line = 0, withStrip = true) {
  if (!Number.isFinite(station) || station < 8 || station > END - 8) throw RangeError("Invalid station");
  const car = new Run(course, speed, Math.max(0, station - 15), line);
  if (withStrip && !car.placeBump(station)) throw RangeError("Cannot place test strip");
  return car;
}

export function measure(course, speed, station, line, withStrip = true) {
  const run = trial(course, speed, station, line, withStrip);
  let trail = 0,
    firm = 0,
    count = 0;
  const squares = [0, 0];
  while (run.s < station + 5 && !run.over) {
    run.tick(speed, line);
    if (run.s < station - 3 || run.s > station + 5) continue;
    const a = run.trail.az,
      b = run.firm.az;
    trail = Math.max(trail, Math.abs(a));
    firm = Math.max(firm, Math.abs(b));
    squares[0] += a * a;
    squares[1] += b * b;
    count++;
  }
  return {
    speed,
    trail,
    firm,
    trailRms: Math.sqrt(squares[0] / count),
    firmRms: Math.sqrt(squares[1] / count),
  };
}
export function comparison(course, speed, station, line) {
  const strip = measure(course, speed, station, line);
  const base = measure(course, speed, station, line, false);
  return { ...strip, noStripTrail: base.trail, noStripFirm: base.firm };
}
export function sweepCSV(results, course, station, line) {
  const columns =
    "course,station_m,line_m,speed_kmh,trail_peak_mps2,firm_peak_mps2,no_strip_trail_peak_mps2,no_strip_firm_peak_mps2,trail_rms_mps2,firm_rms_mps2";
  const table = results.map((r) =>
    [
      course,
      station,
      line,
      r.speed,
      r.trail,
      r.firm,
      r.noStripTrail,
      r.noStripFirm,
      r.trailRms,
      r.firmRms,
    ].join(","),
  );
  return [columns, ...table, ""].join("\r\n");
}
