import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Chassis, Run, DT, SPEC, corners, G, staticLoad, wheelPoints } from "../src/drive/dynamics.mjs";
import { terrainRay, centre, terrain, names } from "../src/drive/terrain.mjs";
import { comparison, measure, trial, speeds, sweepCSV } from "../src/drive/trial.mjs";
import { sweep } from "../src/drive/scan.mjs";

test("a level static load shares sprung and unsprung weight equally", () => {
  const car = new Chassis();
  for (let i = 0; i < 1200; i++) car.step([0, 0, 0, 0], DT, "trail");
  assert.ok(Math.abs(car.az) < 1e-9 && Math.abs(car.pitch) + Math.abs(car.roll) < 1e-12);
  assert.ok(car.wheels.every((w) => Math.abs(w.load - staticLoad) < 1e-8));
  assert.ok(
    Math.abs(car.wheels.reduce((s, w) => w.load + s, 0) - (SPEC.mass + 4 * SPEC.unsprung) * G) < 1e-7,
  );
});

test("an imposed heave decays, without negative tyre forces", () => {
  const car = new Chassis();
  const equilibrium = car.y;
  car.y += 0.081;
  for (let i = 0; i < 2400; i++) {
    car.step([0, 0, 0, 0], DT, "firm");
    assert.ok(car.wheels.every((w) => w.load >= 0));
    assert.ok(Math.abs(car.roll) + Math.abs(car.pitch) < 1e-9);
  }
  assert.ok(Math.abs(car.y - equilibrium) < 1e-6);
  assert.ok(Math.abs(car.vy) < 1e-5);
  assert.throws(() => car.step([0, 0, 0, 0], 0.5, "trail"), /step/);
});

test("a symmetric axle step causes pitch, and mirroring a single wheel reverses roll", () => {
  const left = new Chassis(),
    right = new Chassis(),
    axle = new Chassis();
  for (let j = 0; j < 40; j++) {
    const y = 0.083 * (1 - Math.cos((Math.PI * j) / 40)) * 0.5;
    axle.step([y, y, 0, 0], DT, "trail");
    left.step([y, 0, 0, 0], DT, "trail");
    right.step([0, y, 0, 0], DT, "trail");
  }
  assert.ok(Math.abs(axle.roll) < 1e-10 && axle.pitch > 0.008);
  assert.ok(left.roll < 0 && Math.abs(left.roll + right.roll) < 1e-10);
  assert.ok(Math.abs(left.y - right.y) < 1e-10);
});

test("halving the physics step converges on the same response to a smooth bump", () => {
  function route(dt) {
    const car = new Chassis();
    for (let i = 1; i <= Math.round(0.8 / dt); i++) {
      const t = i * dt,
        h = 0.07 * Math.exp(-(((t - 0.39) / 0.093) ** 2));
      car.step([h, h, 0, 0], dt, "trail");
    }
    return car;
  }
  const answer = route(DT),
    fine = route(DT / 2),
    ref = route(DT / 4);
  assert.ok(Math.abs(fine.y - ref.y) < Math.abs(answer.y - ref.y));
  assert.ok(Math.abs(answer.y - ref.y) < 0.002);
  assert.ok(Math.abs(answer.pitch - ref.pitch) < 0.002);
});

test("two virtual vehicles stay on the same wheel inputs and expose separate histories", () => {
  for (const course of names) {
    const run = new Run(course, 24);
    let max = 0,
      moving = false;
    for (let i = 0; i < 2400; i++) {
      run.tick(i < 1200 ? 24 : 40, i < 1200 ? 0 : 1);
      const points = wheelPoints(run.x, run.s, run.yaw);
      for (let j = 0; j < 4; j++) {
        const a = run.trail.wheels[j],
          b = run.firm.wheels[j];
        assert.equal(a.ground, b.ground);
        assert.equal(a.ground, terrain(...points[j], course));
        assert.ok(a.load >= 0 && b.load >= 0);
        max = Math.max(max, Math.abs(a.compression), Math.abs(b.compression));
        if (Math.abs(a.load - b.load) > 100) moving = true;
      }
    }
    assert.ok(max > 0 && max < 0.34 && moving);
    assert.equal(run.rows.length, 200);
    assert.ok(run.offset > 0.98 && run.offset < 1.02);
    const lines = run.csv().trim().split("\r\n");
    assert.equal(lines.length, 201);
    assert.ok(lines.every((row) => row.split(",").length === 30));
    const window = run.window.firm;
    const expected = Math.sqrt(window.reduce((sum, v) => sum + v, 0) / window.length);
    assert.ok(Math.abs(run.rms("firm") - expected) < 1e-10);
    assert.throws(() => run.tick(NaN));
  }
});

test("no missed or invented ground intersections on flat and occluded rays", () => {
  const flat = () => 0;
  assert.equal(terrainRay(flat, [0, 1, 0], [0, 1, 1]), null);
  assert.equal(terrainRay(flat, [0, 1, 0], [0, -0.01, 1], 10), null);
  const hit = terrainRay(flat, [0, 2, 0], [0, -1, 2]);
  assert.ok(Math.abs(hit[1]) < 0.001 && Math.abs(hit[2] - 4) < 0.001);
  const first = terrainRay((x, s) => (s > 3 && s < 6 ? 1.5 : 0), [0, 2, 0], [0, -1, 5]);
  assert.ok(Math.abs(first[2] - 3) < 0.001);
});

test("all exported synthetic returns meet their own height profile within 3 mm", () => {
  const run = new Run("ruts");
  for (let k = 0; k < 350; k++) run.tick(28, 0);
  const scan = sweep(run, "firm");
  assert.ok(scan.hits.length > 400 && scan.hits.length <= scan.rays * 4);
  for (let i = 0; i < scan.hits.length; i += 4) {
    const [x, y, s, t] = scan.hits.subarray(i, i + 4);
    assert.ok(t > 0 && t <= 38);
    assert.ok(Math.abs(y - run.height(x, s)) < 0.003);
    assert.ok(Math.abs(Math.hypot(x - scan.origin[0], y - scan.origin[1], s - scan.origin[2]) - t) < 1e-5);
  }
});

test("every track stays finite over a full run, and a replay is deterministic", () => {
  for (const id of names) {
    const r = new Run(id, 48);
    let steps = 0;
    while (!r.over && steps++ < 20000) r.tick(48, 0);
    assert.ok(r.over);
    assert.ok(r.rows.every((row) => row.every(Number.isFinite)));
    assert.ok(r.rows.every((row) => Math.abs(row[7]) < 35 && Math.abs(row[8]) < 35));
    const repeat = new Run(id, 48);
    for (let k = 0; k < r.index; k++) repeat.tick(48);
    assert.deepEqual(r.rows, repeat.rows);
  }
});
test("a user-inserted strip is a 14 cm physical input to both dampers and the scan", () => {
  const a = new Run("washboard", 24),
    b = new Run("washboard", 24);
  assert.equal(a.insertBump(), true);
  assert.equal(a.insertBump(), false);
  const s = a.bump.station;
  assert.ok(Math.abs(a.height(centre(s), s) - b.height(centre(s), s) - 0.14) < 1e-10);
  let changed = false;
  while (a.s < s + 6) {
    a.tick(24);
    b.tick(24);
    if (Math.abs(a.s - (s - 5)) < 0.015) {
      const hits = sweep(a, "trail").hits;
      let found = 0;
      for (let i = 0; i < hits.length; i += 4) {
        if (Math.abs(hits[i + 2] - s) < 0.7 && Math.abs(hits[i] - centre(hits[i + 2])) < 2.0) {
          assert.ok(hits[i + 1] - a.road(hits[i], hits[i + 2]) > 0.03);
          found++;
        }
      }
      assert.ok(found > 0);
      changed = true;
    }
  }
  assert.ok(changed);
  assert.ok(a.bump.trail > 0 && a.bump.firm > 0);
  assert.ok(Math.abs(a.trail.peak - b.trail.peak) > 1);
  assert.ok(Math.abs(a.firm.peak - b.firm.peak) > 1);
  assert.equal(a.s, b.s);
});
test("every matched-speed comparison replays the exact peaks on the selected line", () => {
  for (const [id, station, line] of [
    ["ridge", 15, 0],
    ["washboard", 191, 1],
    ["ruts", 490, -1],
  ]) {
    for (const v of speeds) {
      const record = comparison(id, v, station, line);
      const r = trial(id, v, station, line);
      while (r.s < station + 5) r.tick(v, line);
      assert.equal(r.bump.trail, record.trail);
      assert.equal(r.bump.firm, record.firm);
      assert.ok(Math.abs(r.offset - line) < 1e-10);
      assert.ok(record.trail >= record.trailRms && record.firm >= record.firmRms);
      assert.ok(record.noStripTrail > 0 && record.noStripFirm > 0);
      assert.equal(record.noStripTrail, measure(id, v, station, line, false).trail);
    }
  }
  assert.throws(() => trial("ruts", 16, 560, 1), /station/);
  assert.throws(() => trial("ruts", 16, 25, 1.5), /position/);
});

test("the six-speed CSV includes paired, unmodified runs and preserves the damping crossover", () => {
  const rows = speeds.map((v) => comparison("washboard", v, 15, 0));
  const text = sweepCSV(rows, "washboard", 15, 0);
  const lines = text.trim().split("\r\n");
  assert.equal(lines.length, 7);
  assert.ok(lines.every((q) => q.split(",").length === 10));
  assert.ok(rows[1].firm < rows[1].trail);
  assert.ok(rows[2].firm > rows[2].trail);
  // Independently integrated sampled wheel histories. The reference
  // uses a separate DOP853 solve over every linear road segment.
  assert.ok(Math.abs(rows[2].trail - 6.364578) < 0.0005);
  assert.ok(Math.abs(rows[2].firm - 8.063829) < 0.0005);
  assert.ok(Math.abs(rows[2].noStripTrail - 2.384577) < 0.0005);
  assert.ok(Math.abs(rows[2].noStripFirm - 3.289667) < 0.0005);
});

test("symmetric harmonic heave agrees with the independent frequency response and converges under refinement", () => {
  const script = fileURLToPath(new URL("../tools/ride-response.mjs", import.meta.url));
  const lines = execFileSync(process.execPath, [script], { encoding: "utf8" }).trim().split(/\r?\n/);
  assert.equal(lines.length, 61);
  const checks = new Map();
  for (const row of lines.slice(1)) {
    const [damper, freq, hz, h, exact, measured, error] = row.split(",");
    assert.equal(Number(h), 0.001);
    assert.ok(Number(exact) > 0 && Number(measured) > 0);
    const relative = 100 * Math.abs(Number(measured) / Number(exact) - 1);
    assert.ok(Math.abs(relative - Number(error)) < 1e-9);
    const label = damper + "-" + freq;
    const series = checks.get(label) || {};
    series[hz] = relative;
    checks.set(label, series);
  }
  assert.equal(checks.size, 20);
  for (const [label, errors] of checks) {
    assert.ok(errors[240] < 1.1, label + " at 240 Hz");
    assert.ok(errors[480] < 0.35 * errors[240], label + " at 480 Hz");
    assert.ok(errors[960] < 0.35 * errors[480], label + " at 960 Hz");
  }
});
test("displayed suspension length and heave use the completed step at all four corners", () => {
  const car = new Chassis();
  for (let i = 1; i <= 360; i++) {
    const h = 0.04 * Math.sin(i * DT * 13);
    car.step([h, 0.2 * h, -h, h * 0.5], DT, "trail");
    const resultant = car.wheels.reduce((sum, w) => sum + w.force, 0);
    assert.ok(Math.abs(resultant / SPEC.mass - G - car.az) < 1e-10);
    const equilibrium = SPEC.freeLength - (SPEC.mass * G) / (4 * SPEC.springK);
    for (let j = 0; j < 4; j++) {
      const [x, s] = corners[j],
        wheel = car.wheels[j];
      const length = car.y + x * car.roll + s * car.pitch - wheel.y;
      assert.ok(Math.abs(equilibrium - length - wheel.compression) < 1e-10);
    }
  }
});
