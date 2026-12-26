import { clamp, centre, centreSlope, makeRoad, END } from "./terrain.mjs";

export const G = 9.81,
  DT = 1 / 240;
export const SPEC = Object.freeze({
  mass: 1740,
  unsprung: 52,
  pitchInertia: 2980,
  rollInertia: 835,
  track: 1.72,
  wheelbase: 2.74,
  tireRadius: 0.427,
  tireK: 246000,
  tireC: 660,
  springK: 34200,
  freeLength: 0.565,
  stopTravel: 0.118,
  rollBar: 4900,
  cgArm: 0.49,
});
export const tunes = Object.freeze({ trail: 2450, firm: 4900 });
export const corners = [
  [-1, 1],
  [1, 1],
  [-1, -1],
  [1, -1],
].map(([a, b]) => [(a * SPEC.track) / 2, (b * SPEC.wheelbase) / 2]);
export const staticLoad = (SPEC.mass / 4 + SPEC.unsprung) * G;
export const normalLength = SPEC.freeLength - (SPEC.mass * G) / (4 * SPEC.springK);

// Small-angle full-car ride model. Seven second-order states: body heave,
// pitch and roll plus one independent vertical position at each wheel.
// Horizontal speed and the longitudinal test line are prescribed inputs.
export class Chassis {
  constructor(road = [0, 0, 0, 0]) {
    const m = SPEC;
    this.y = road.reduce((a, b) => a + b) / 4 + m.tireRadius - staticLoad / m.tireK + normalLength;
    this.roll = this.pitch = this.vy = this.rollRate = this.pitchRate = this.az = 0;
    this.wheels = road.map((h) => ({
      y: h + m.tireRadius - staticLoad / m.tireK,
      v: 0,
      load: staticLoad,
      ground: h,
      compression: 0,
      force: 0,
    }));
    this.peak = 0;
    this.air = 0;
  }
  step(heights, dt, tuning, accel = 0, lateral = 0) {
    const m = SPEC,
      ws = this.wheels;
    const damp = tunes[tuning];
    if (!damp || !(dt > 0 && dt <= 1 / 120)) throw RangeError("Invalid damper or step");
    for (let j = 0; j < 4; j++) {
      const [x, s] = corners[j],
        w = ws[j];
      const ground = heights[j];
      const speed = (ground - w.ground) / dt;
      const deflection = ground + m.tireRadius - w.y;
      w.load = deflection > 0 ? Math.max(0, m.tireK * deflection + m.tireC * (speed - w.v)) : 0;
      w.ground = ground;
      const length = this.y + x * this.roll + s * this.pitch - w.y;
      const rate = this.vy + x * this.rollRate + s * this.pitchRate - w.v;
      w.compression = normalLength - length;
      const hard = Math.max(0, w.compression - m.stopTravel) - Math.max(0, -w.compression - m.stopTravel);
      w.force = m.springK * (m.freeLength - length) - damp * rate + hard * 152000;
    }
    for (const j of [0, 2]) {
      const diff = (ws[j].compression - ws[j + 1].compression) * m.rollBar;
      ws[j].force += diff;
      ws[j + 1].force -= diff;
    }
    let f = -m.mass * G,
      roll = lateral * m.mass * m.cgArm,
      pitch = accel * m.mass * m.cgArm;
    for (let j = 0; j < 4; j++) {
      const [x, s] = corners[j],
        w = ws[j];
      f += w.force;
      roll += x * w.force;
      pitch += s * w.force;
      w.v += dt * ((w.load - w.force) / m.unsprung - G);
      w.y += dt * w.v;
      if (w.load === 0) this.air += dt;
    }
    this.az = f / m.mass;
    this.peak = Math.max(this.peak, Math.abs(this.az));
    this.vy += dt * this.az;
    this.y += this.vy * dt;
    this.rollRate += (dt * roll) / m.rollInertia;
    this.roll += dt * this.rollRate;
    this.pitchRate += (dt * pitch) / m.pitchInertia;
    this.pitch += dt * this.pitchRate;
  }
}
export function wheelPoints(x, s, yaw) {
  const c = Math.cos(yaw),
    u = Math.sin(yaw);
  return corners.map(([a, b]) => [x + c * a + u * b, s - u * a + c * b]);
}

// A rounded test strip spanning the two wheel tracks, 14 cm high and 2.4 m long.
export function bumpHeight(x, s, station) {
  const u = Math.abs(x - centre(s)),
    q = (s - station) / 1.2;
  if (u >= 2.85 || Math.abs(q) >= 1) return 0;
  const blend = clamp((2.85 - u) / 0.45, 0, 1);
  return 0.07 * (1 + Math.cos(Math.PI * q)) * blend * blend * (3 - 2 * blend);
}
export class Run {
  constructor(course = "ridge", speed = 28, start = 0, line = 0) {
    if (!Number.isFinite(start) || start < 0 || start >= END || !Number.isFinite(line) || Math.abs(line) > 1)
      throw RangeError("Invalid test position");
    this.kind = course;
    this.road = makeRoad(course);
    this.bump = null;
    this.height = (x, s) => this.road(x, s) + (this.bump ? bumpHeight(x, s, this.bump.station) : 0);
    // Approach the start line at the requested speed. Avoid a spurious
    // vertical acceleration caused by instantaneously starting on a slope.
    if (!Number.isFinite(speed) || speed < 1 || speed > 50) throw RangeError("Start speed must be 1–50 km/h");
    this.s = start - Math.max(1, (speed / 3.6) * 2);
    this.x = centre(this.s) + line;
    this.yaw = Math.atan(centreSlope(this.s));
    this.speed = speed / 3.6;
    this.offset = line;
    this.shift = 0;
    this.distance = 0;
    this.elapsed = 0;
    this.wheelPoints = wheelPoints(this.x, this.s, this.yaw);
    const heights = this.wheelPoints.map(([x, s]) => this.height(x, s));
    this.trail = new Chassis(heights);
    this.firm = new Chassis(heights);
    for (const q of Object.keys(tunes)) {
      for (let k = 0; k < 480; k++) this[q].step(heights, DT, q);
      this[q].peak = this[q].air = 0;
    }
    this.index = 0;
    this.steer = 0;
    this.rows = [];
    this.over = false;
    this.window = { trail: new Float64Array(720), firm: new Float64Array(720) };
    this.sums = { trail: 0, firm: 0 };
    if (speed > 0) {
      while (this.s < start) this.tick(speed, line);
      this.elapsed = this.index = this.distance = 0;
      this.rows.length = 0;
      for (const q of ["trail", "firm"]) {
        this.window[q].fill(0);
        this.sums[q] = 0;
        this[q].peak = this[q].air = 0;
      }
    }
  }
  insertBump() {
    if (this.over || (this.bump && this.s < this.bump.station + 10)) return false;
    return this.placeBump(this.s + Math.max(9, this.speed * 2.25));
  }
  placeBump(station) {
    if (!Number.isFinite(station) || station < this.s + 4 || station > END - 8) return false;
    this.bump = { station, trail: 0, firm: 0 };
    return true;
  }
  tick(speedKmh, line = 0) {
    if (this.over) return;
    if (
      !Number.isFinite(speedKmh) ||
      speedKmh < 0 ||
      speedKmh > 50 ||
      Math.abs(line) > 1.35 ||
      !Number.isFinite(line)
    )
      throw RangeError("Control out of bounds");
    const dt = DT;
    const accel = clamp((speedKmh / 3.6 - this.speed) * 2, -4.6, 2.65);
    this.speed = Math.max(0, this.speed + accel * dt);
    // A bounded, smooth transition between parallel test lines. The driver
    // follows the selected line. There is no claim of autonomous planning.
    const prev = this.yaw;
    const target = clamp((line - this.offset) * 1.35, -1.48, 1.48);
    this.shift += clamp(target - this.shift, -1.65 * dt, 1.65 * dt);
    this.shift = clamp(this.shift, -this.speed * 0.12, this.speed * 0.12);
    this.offset += this.shift * dt;
    const slope = centreSlope(this.s);
    const ds = ((this.speed - (this.shift * slope) / Math.hypot(1, slope)) * dt) / Math.hypot(1, slope);
    const x0 = this.x;
    this.s += ds;
    this.x = centre(this.s) + this.offset;
    const d = Math.hypot(this.x - x0, ds);
    this.distance += d;
    if (d > 1e-8) this.yaw = Math.atan2(this.x - x0, ds);
    const lat = (this.speed * (this.yaw - prev)) / dt;
    this.steer = Math.atan2(SPEC.wheelbase * (this.yaw - prev), Math.max(0.001, d));
    this.wheelPoints = wheelPoints(this.x, this.s, this.yaw);
    const h = this.wheelPoints.map(([x, s]) => this.height(x, s));
    for (const q of ["trail", "firm"]) {
      this[q].step(h, dt, q, accel, lat);
      if (this.bump && this.s >= this.bump.station - 3 && this.s <= this.bump.station + 5)
        this.bump[q] = Math.max(this.bump[q], Math.abs(this[q].az));
      const old = this.window[q][this.index % 720],
        sq = this[q].az ** 2;
      this.sums[q] += sq - old;
      this.window[q][this.index % 720] = sq;
    }
    this.index++;
    this.elapsed = this.index * dt;
    if (this.index % 12 === 0) {
      this.rows.push([
        this.elapsed,
        this.s,
        this.x,
        this.speed * 3.6,
        this.offset,
        ...["trail", "firm"].flatMap((q) => {
          const b = this[q];
          return [
            b.az,
            this.rms(q),
            (b.pitch * 180) / Math.PI,
            (b.roll * 180) / Math.PI,
            ...b.wheels.map((w) => w.load),
            ...b.wheels.map((w) => w.compression * 1000),
          ];
        }),
        this.bump?.station ?? -1,
      ]);
    }
    if (this.s >= END) this.over = true;
  }
  rms(q) {
    return Math.sqrt(Math.max(0, this.sums[q]) / Math.max(1, Math.min(this.index, 720)));
  }
  csv() {
    const columns = ["time_s", "station_m", "x_m", "speed_kmh", "line_m"];
    for (const k of ["trail", "firm"])
      columns.push(
        ...[
          "az_mps2",
          "rms_mps2",
          "pitch_deg",
          "roll_deg",
          "fl_n",
          "fr_n",
          "rl_n",
          "rr_n",
          "fl_mm",
          "fr_mm",
          "rl_mm",
          "rr_mm",
        ].map((c) => k + "_" + c),
      );
    columns.push("bump_station_m");
    return (
      [columns.join(","), ...this.rows.map((row) => row.map((v) => v.toFixed(5)).join(","))].join("\r\n") +
      "\r\n"
    );
  }
}
