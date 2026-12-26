import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  unpack,
  slopeAt,
  category,
  cellAt,
  analyse,
  section,
  geoJSON,
  summary,
  classNames,
  full,
  windowOf,
  profileCSV,
} from "../src/atlas/terrain.mjs";

const scenes = new URL("../assets/scenes/", import.meta.url);
const meta = JSON.parse(readFileSync(new URL("scenes.json", scenes)));
function scene(id) {
  const raw = readFileSync(new URL(id + ".bin", scenes));
  assert.equal(createHash("sha256").update(raw).digest("hex"), meta[id].sha256);
  return unpack(id, meta[id], raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}

test("The grid uses metres, one-sided derivatives at edges and north-up cell centres", () => {
  const z = [0, 30, 60, 0, 30, 60, 0, 30, 60];
  for (let i = 0; i < 9; i++) assert.equal(slopeAt(z, 3, 30, i), 45);
  const s = scene("paldang");
  assert.throws(() => unpack("paldang", meta.paldang, new ArrayBuffer(99)), /length/);
  const corner = cellAt(s, 0, 0);
  assert.ok(corner.lon > s.bounds[0] && corner.lat < s.bounds[3]);
  assert.equal(cellAt(s, 1, 1).index, 159999);
  assert.ok(corner.lat > cellAt(s, 0, 1).lat);
  assert.equal(category(80, 55, 12), "water");
  assert.equal(category(50, 47, 20), "built");
  assert.equal(category(10, 27, 24), "steep");
  assert.equal(category(10, 24, 24), "trees");
});

test("Every measured site has a distinct landscape and a monotonic slope response", () => {
  for (const id of Object.keys(meta)) {
    const s = scene(id);
    const a = analyse(s, 10),
      b = analyse(s, 25);
    assert.equal(a.total, 160000);
    assert.equal(
      Object.values(a.counts).reduce((x, y) => x + y),
      a.total,
    );
    assert.equal(a.counts.water, b.counts.water);
    assert.equal(a.counts.built, b.counts.built);
    assert.ok(b.counts.steep < a.counts.steep);
    assert.ok(a.counts.water > 1000);
    assert.ok(s.z.every((v) => v > -100 && v < 1000));
    assert.ok(s.veg.every((v) => Math.abs(v) <= 100) && s.wet.every((v) => Math.abs(v) <= 100));
  }
  assert.equal(analyse(scene("paldang"), 18).counts.water, 18425);
  assert.equal(analyse(scene("jamsil"), 18).counts.built, 99718);
  assert.equal(analyse(scene("cheongpyeong"), 18).counts.water, 9821);
});

test("A drawn section carries the measured elevations, distance and locations into the CSV", () => {
  const s = scene("paldang");
  const points = section(s, [0.1, 0.6], [0.9, 0.6], 18);
  assert.equal(points.length, 321);
  assert.equal(points[0].distance, 0);
  assert.equal(points.at(-1).distance, 9600);
  assert.ok(points.some((p) => p.kind === "water") && points.some((p) => p.kind === "steep"));
  for (const p of points) assert.equal(p.elevation, s.z[p.index]);
  assert.equal(profileCSV(points).trim().split("\n").length, points.length + 1);
  assert.equal(section(s, [0.4, 0.5], [0.4, 0.5], 15).length, 1);
});

test("GeoJSON partitions the selected grid exactly once and contains reproducible settings", () => {
  const s = scene("paldang");
  const win = windowOf(s, [0.7, 0.667], [0.282, 0.467]);
  const result = analyse(s, 18, win);
  assert.ok(result.total < 160000 && result.total > 10000);
  const geo = geoJSON(s, result);
  const check = summary(s, result);
  assert.equal(geo.metadata.grid_sha256, meta.paldang.sha256);
  assert.equal(geo.metadata.slope_threshold_deg, 18);
  assert.equal(check.area_m2, result.total * 900);
  assert.equal(check.source, "ESA WorldCover 2021 v200 + Mapzen Terrain Tiles");
  const counts = Object.fromEntries(classNames.map((k) => [k, 0]));
  const covered = new Set();
  for (const f of geo.features) {
    const ring = f.geometry.coordinates[0];
    assert.deepEqual(ring[0], ring.at(-1));
    assert.ok(ring[1][0] > ring[0][0] && ring[2][1] > ring[1][1]);
    for (const [x, y] of ring)
      assert.ok(x >= geo.bbox[0] && x <= geo.bbox[2] && y >= geo.bbox[1] && y <= geo.bbox[3]);
    const [x0, y0, x1, y1] = f.properties.cells;
    for (let j = y0; j < y1; j++)
      for (let i = x0; i < x1; i++) {
        const k = i + j * s.grid;
        assert.ok(!covered.has(k));
        covered.add(k);
        assert.equal(f.properties.kind, classNames[result.mask[k]]);
        counts[f.properties.kind]++;
      }
  }
  assert.deepEqual(counts, result.counts);
  assert.equal(covered.size, result.total);
  assert.deepEqual(windowOf(s, [1, 1], [0, 0]), full(s));
});
import { mesh, projection } from "../src/atlas/relief.mjs";

test("Relief geometry uses the measured heights and a unit-consistent orthographic view", () => {
  const { vertices, indices } = mesh({ grid: 3, cell: 30, z: [0, 3, 0, 6, 9, 60, 0, 0, 0] });
  assert.equal(indices.length, 4 * 6 + 8 * 6);
  assert.ok(indices.every((i) => i < vertices.length / 4));
  assert.ok(Math.abs(vertices[4 * 4 + 2] - 0.1) < 1e-6);
  assert.ok(Math.abs(vertices[5 * 4 + 2] - 60 / 90) < 1e-6);
  assert.equal(vertices[4 * 4], 0.5);
  assert.equal(vertices[4 * 4 + 1], 0.5);
  const camera = projection(1200, 730, 0.5, 0.58, 1);
  assert.ok(Math.abs(1200 * camera.scale[0] - 730 * camera.scale[1]) < 1e-8);
});
