import * as T from "../../assets/drive/three.module.min.js";
import { SPEC, corners } from "./dynamics.mjs";
const TAU = 2 * Math.PI;
const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const dark = 0x202526,
  black = 0x121616,
  paint = 0xe77824,
  accent = 0xffa535;
const steel = 0x737a78,
  glass = 0x223539,
  white = 0xfff3d3;

// Build a light utility vehicle from rigid subassemblies. Parts with a
// common transform share a single instanced draw for each geometry.
function builder(parent) {
  const batches = new Map();
  const shapes = {
    box: new T.BoxGeometry(1, 1, 1),
    tire: new T.CylinderGeometry(0.5, 0.5, 1, 36),
    tube: new T.CylinderGeometry(0.5, 0.5, 1, 10),
  };
  const solid = new T.MeshStandardMaterial({ roughness: 0.48, metalness: 0.28, envMapIntensity: 0.25 });
  const glazing = new T.MeshStandardMaterial({ roughness: 0.15, metalness: 0.52, envMapIntensity: 0.65 });
  const lamps = new T.MeshBasicMaterial();
  const q = new T.Quaternion(),
    pos = new T.Vector3(),
    sc = new T.Vector3();
  function piece(kind, x, y, z, w, h, d, c, rx = 0, ry = 0, rz = 0, lit = false) {
    const key = kind + (lit ? "-lamp" : c === glass ? "-glass" : "");
    if (!batches.has(key))
      batches.set(key, { geo: shapes[kind], mat: lit ? lamps : c === glass ? glazing : solid, list: [] });
    q.setFromEuler(new T.Euler(rx, ry, rz, "YXZ"));
    pos.set(x, y, z);
    sc.set(w, h, d);
    batches.get(key).list.push([new T.Matrix4().compose(pos, q, sc), new T.Color(c)]);
  }
  function cuboid(...a) {
    piece("box", ...a);
  }
  function tube(a, b, width, c) {
    const mid = a.clone().lerp(b, 0.5),
      delta = b.clone().sub(a);
    const rot = new T.Quaternion().setFromUnitVectors(vec(0, 1, 0), delta.clone().normalize());
    const ang = new T.Euler().setFromQuaternion(rot, "YXZ");
    piece("tube", mid.x, mid.y, mid.z, width, delta.length(), width, c, ang.x, ang.y, ang.z);
  }
  function finish() {
    for (const { geo, mat, list } of batches.values()) {
      const mesh = new T.InstancedMesh(geo, mat, list.length);
      list.forEach(([m, c], i) => {
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, c);
      });
      mesh.castShadow = mat === solid;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
  return { piece, cuboid, tube, finish };
}

function wheel(group, spare = false) {
  const b = builder(group),
    r = SPEC.tireRadius;
  function cyl(x, d, w, c) {
    b.piece("tire", x, 0, 0, d, w, d, c, 0, 0, Math.PI / 2);
  }
  cyl(0, r * 2 - 0.044, 0.293, 0x16191a);
  for (let i = 0; i < 40; i++) {
    const t = (TAU * i) / 40,
      y = Math.cos(t),
      z = Math.sin(t);
    for (const side of [-1, 1]) {
      b.cuboid(
        side * 0.076,
        (r - 0.018) * y,
        (r - 0.018) * z,
        0.147,
        0.042,
        0.037,
        0x292a29,
        t,
        0.17 * side,
        0,
      );
      if (!spare || side === 1)
        b.cuboid(0.148 * side, (r - 0.054) * y, (r - 0.054) * z, 0.036, 0.083, 0.043, 0x242624, t, 0, 0);
    }
  }
  for (const side of [-1, 1]) {
    cyl(0.149 * side, 0.721, 0.015, 0x191c1f);
    cyl(0.163 * side, 0.507, 0.043, 0x777e7c);
    cyl(0.183 * side, 0.463, 0.034, dark);
    cyl(0.205 * side, 0.161, 0.052, black);
    for (let i = 0; i < 6; i++) {
      const t = (i * TAU) / 6;
      b.cuboid(0.202 * side, 0.144 * Math.cos(t), 0.144 * Math.sin(t), 0.037, 0.153, 0.05, 0x50595c, t, 0, 0);
      b.piece(
        "tube",
        0.231 * side,
        0.076 * Math.cos(t),
        0.076 * Math.sin(t),
        0.022,
        0.021,
        0.022,
        0xe2dcbe,
        0,
        0,
        Math.PI / 2,
      );
    }
  }
  b.finish();
}

function plate(root, text, pos, scale, bg, fg, rot = 0) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const q = c.getContext("2d");
  q.fillStyle = bg;
  q.fillRect(0, 0, 512, 128);
  q.fillStyle = fg;
  q.font = "bold 83px monospace";
  q.textAlign = "center";
  q.textBaseline = "middle";
  q.fillText(text, 256, 69, 468);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  const m = new T.Mesh(new T.PlaneGeometry(scale, scale * 0.25), new T.MeshBasicMaterial({ map: t }));
  m.rotation.y = rot;
  m.position.copy(pos);
  root.add(m);
}

function coachwork(body) {
  const { cuboid: b, tube: t, piece, finish } = builder(body);
  // The body origin is the centre of the four suspension mount planes.
  b(0, -0.343, 0.02, 1.52, 0.21, 3.85, black);
  b(0, -0.133, 0.045, 1.91, 0.394, 4.11, paint);
  b(0, 0.039, 0.083, 1.935, 0.114, 4.16, accent);
  b(0, 0.137, -1.52, 1.84, 0.15, 1.18, paint, 0.055);
  b(0, 0.224, -1.67, 1.09, 0.037, 0.55, dark);
  for (let k = 0; k < 8; k++) b(0, 0.244, -1.82 + k * 0.055, 0.8, 0.018, 0.016, steel);
  // Tapered cabin and front/rear glazing.
  b(0, 0.467, 0.571, 1.815, 0.847, 2.956, paint);
  b(0, 0.572, 0.585, 1.821, 0.61, 2.944, glass);
  b(0, 0.584, -0.985, 1.771, 0.693, 0.085, glass, 0.292);
  b(0, 0.565, 2.083, 1.715, 0.627, 0.066, black, -0.055);
  b(0, 0.565, 2.123, 1.622, 0.514, 0.023, glass, -0.055);
  b(0, 0.925, 0.546, 1.95, 0.105, 3.14, paint);
  b(0, 0.995, 0.54, 1.96, 0.047, 3.19, black);
  b(0, 1.036, 0.54, 1.864, 0.05, 3.08, 0xf2ead2);
  for (const s of [-1, 1]) {
    b(s * 0.95, -0.037, 0.502, 0.087, 0.55, 3.065, paint);
    b(s * 0.944, 0.576, 0.55, 0.07, 0.67, 2.97, black);
    for (const [z, depth] of [
      [-0.426, 0.906],
      [0.593, 0.946],
      [1.586, 0.855],
    ]) {
      b(s * 0.986, 0.585, z, 0.029, 0.525, depth, glass);
      b(s * 1.003, 0.778, z, 0.009, 0.038, depth - 0.04, 0x65767b);
      b(s * 0.992, 0.238, z, 0.051, 0.043, depth + 0.03, 0x303535);
      b(s * 0.996, 0.02, z + 0.313, 0.06, 0.054, 0.18, dark);
      b(s * 0.996, -0.054, z + depth / 2, 0.014, 0.398, 0.017, 0x904515);
    }
    for (const z of [-0.925, 0.067, 1.097, 2.057]) b(s * 0.956, 0.59, z, 0.108, 0.76, 0.069, paint);
    b(s * 0.925, 0.573, -0.997, 0.118, 0.737, 0.087, paint, 0.29);
    b(s * 0.939, 0.576, 2.09, 0.12, 0.748, 0.097, paint, -0.055);
    b(s * 0.935, 0.096, -1.5, 0.047, 0.224, 0.986, paint);
    // Side mirrors, steel running boards, lower cladding and tie downs.
    t(vec(s * 0.92, 0.4, -0.795), vec(s * 1.171, 0.475, -0.732), 0.04, black);
    b(s * 1.154, 0.552, -0.704, 0.26, 0.228, 0.12, black);
    b(s * 1.154, 0.552, -0.632, 0.223, 0.192, 0.028, 0x8b9da0);
    b(s * 0.991, -0.22, 0, 0.075, 0.11, 1.69, dark);
    b(s * 1.025, -0.385, 0, 0.192, 0.071, 1.65, 0x333836);
    for (let i = 0; i < 9; i++) b(s * 1.082, -0.343, -0.69 + i * 0.17, 0.043, 0.018, 0.121, steel);
    for (const axle of [-1, 1]) {
      const z = (axle * SPEC.wheelbase) / 2;
      b(s * 0.947, -0.024, z, 0.207, 0.167, 0.895, black);
      for (const end of [-1, 1]) {
        b(s * 0.947, -0.151, z + 0.473 * end, 0.213, 0.383, 0.117, black, -end * 0.61);
        b(s * 0.931, -0.313, z + 0.58 * end, 0.158, 0.139, 0.085, black);
      }
      b(s * 0.907, -0.51, z + 0.5, 0.31, 0.4, 0.062, dark);
    }
    b(s * 0.92, 0.075, 2.149, 0.228, 0.46, 0.125, dark);
    for (let j = 0; j < 3; j++) {
      b(
        s * 0.916,
        0.235 - j * 0.142,
        2.222,
        0.18,
        0.075,
        0.04,
        j === 0 ? 0xff561d : j === 1 ? 0xff2f0a : 0xffeea9,
        0,
        0,
        0,
        true,
      );
    }
    b(s * 0.603, -0.351, 2.187, 0.245, 0.078, 0.042, 0xe94116, 0, 0, 0, true);
    b(s * 0.706, 0.028, -2.075, 0.421, 0.195, 0.106, dark);
    b(s * 0.708, 0.06, -2.138, 0.333, 0.092, 0.032, 0xffefce, 0, 0, 0, true);
    t(vec(s * 0.849, 1.23, -0.84), vec(s * 0.849, 1.23, 1.942), 0.055, black);
    for (const z of [-0.81, 0.02, 1.05, 1.91])
      t(vec(s * 0.849, 1.02, z), vec(s * 0.849, 1.23, z), 0.041, dark);
    // Rear hinges and two tow eyes.
    b(s * 0.55, -0.4, 2.16, 0.072, 0.151, 0.142, 0xbf4413);
    for (const y of [-0.14, 0.154]) b(s * 0.754, y, 2.14, 0.125, 0.086, 0.071, dark);
  }
  b(0, -0.277, 2.144, 2.1, 0.21, 0.234, 0x202728);
  b(0, -0.3, -2.117, 2.105, 0.196, 0.275, 0x292e2f);
  b(0, -0.019, -2.106, 0.901, 0.36, 0.06, black);
  for (let j = 0; j < 7; j++) b((j - 3) * 0.12, -0.004, -2.14, 0.037, 0.289, 0.024, steel);
  for (let j = 0; j < 12; j++) b(0, 1.105, -0.82 + j * 0.246, 1.78, 0.054, 0.053, black);
  b(0, 1.195, -0.923, 1.46, 0.133, 0.108, black);
  for (let i = 0; i < 15; i++) b((i - 7) * 0.09, 1.206, -0.988, 0.071, 0.066, 0.033, white, 0, 0, 0, true);
  b(0, 0.893, 2.147, 0.45, 0.046, 0.058, 0xff4a1b, 0, 0, 0, true);
  // Low-profile ranging unit and roof equipment.
  b(-0.42, 1.251, 1.26, 0.642, 0.28, 0.815, 0x364340);
  for (const z of [1.01, 1.51]) b(-0.42, 1.25, z, 0.67, 0.32, 0.062, 0x141818);
  b(0.493, 1.188, 0.98, 0.48, 0.149, 1.21, 0x44443d);
  for (let j = 0; j < 7; j++) b(0.493, 1.29, 0.474 + j * 0.16, 0.442, 0.08, 0.092, 0x8a5131);
  t(vec(0.734, 1.14, 1.7), vec(0.744, 1.845, 1.728), 0.018, black);
  piece("tire", 0, 1.188, -0.38, 0.41, 0.137, 0.41, 0xb6bcc2);
  piece("tire", 0, 1.345, -0.38, 0.318, 0.19, 0.318, 0x1f3034);
  piece("tire", 0, 1.458, -0.38, 0.327, 0.042, 0.327, 0xe7e7d7);
  piece("tire", 0, 1.336, -0.38, 0.326, 0.033, 0.326, 0x66efe0, 0, 0, 0, true);
  // Compact steel ladder on the tailgate.
  for (const x of [0.489, 0.755]) t(vec(x, -0.21, 2.237), vec(x, 1.13, 2.237), 0.037, black);
  for (let j = 0; j < 6; j++)
    t(vec(0.489, -0.14 + j * 0.245, 2.23), vec(0.755, -0.14 + j * 0.245, 2.23), 0.034, steel);
  finish();
  const spare = new T.Group();
  spare.rotation.y = -Math.PI / 2;
  spare.position.set(-0.132, 0.317, 2.308);
  wheel(spare, true);
  body.add(spare);
  plate(body, "RIDGE 01", vec(-0.604, -0.08, 2.163), 0.388, "#eee9d1", "#232625");
  for (const s of [-1, 1])
    plate(body, "R  /  01", vec(s * 1.018, -0.035, -0.283), 0.56, "#e77824", "#222b29", (s * Math.PI) / 2);
}

export function makeVehicle(scene) {
  const root = new T.Group(),
    body = new T.Group();
  scene.add(root);
  root.add(body);
  coachwork(body);
  const wheels = [],
    links = [],
    springs = [];
  const rig = new T.Group();
  root.add(rig);
  // The diagnostic view shows the actual body mount plane and live coil lengths.
  const frame = new T.Group();
  body.add(frame);
  const mounts = builder(frame);
  for (const x of [-0.56, 0.56]) mounts.cuboid(x, 0, 0, 0.095, 0.13, 3.7, 0x9bb7bd);
  for (const s of [-1.37, 0, 1.37]) mounts.cuboid(0, 0, s, 1.76, 0.14, 0.088, 0xb0c7c7);
  mounts.cuboid(0, 0.04, -0.56, 0.83, 0.27, 0.77, 0x576466);
  mounts.finish();
  const dim = [];
  body.traverse((n) => {
    if (!n.material || n.parent === frame) return;
    dim.push(n.material);
  });
  frame.visible = false;
  let previous = false;
  const springPath = [];
  for (let i = 0; i <= 90; i++) {
    const theta = (7 * TAU * i) / 90;
    springPath.push(vec(0.101 * Math.cos(theta), i / 90 - 0.5, 0.101 * Math.sin(theta)));
  }
  const coil = new T.TubeGeometry(new T.CatmullRomCurve3(springPath), 92, 0.021, 6, false);
  const suspensionMaterial = new T.MeshBasicMaterial({ color: 0xffb654 });
  const shafts = [];

  const metal = new T.MeshStandardMaterial({ color: 0x333b3a, metalness: 0.58, roughness: 0.48 });
  const brass = new T.MeshStandardMaterial({ color: 0xeaaa34, roughness: 0.57 });
  for (const [x, s] of corners) {
    const g = new T.Group();
    wheel(g);
    root.add(g);
    wheels.push(g);
    const rods = [];
    for (let j = 0; j < 3; j++) {
      const rod = new T.Mesh(
        new T.CylinderGeometry(j === 2 ? 0.054 : 0.044, j === 2 ? 0.054 : 0.044, 1, 9),
        j === 2 ? brass : metal,
      );
      rods.push(rod);
      root.add(rod);
    }
    links.push(rods);
    const spring = new T.Mesh(coil, suspensionMaterial.clone());
    rig.add(spring);
    springs.push(spring);
    const shaft = new T.Mesh(new T.CylinderGeometry(0.033, 0.045, 1, 14), metal);
    rig.add(shaft);
    shafts.push(shaft);
  }
  const up = vec(0, 1, 0),
    a = vec(),
    b = vec(),
    axis = vec();
  return {
    root,
    body,
    update(run, key, cutaway = false) {
      if (previous !== cutaway) {
        previous = cutaway;
        for (const m of dim) {
          m.transparent = cutaway;
          m.opacity = cutaway ? 0.13 : 1;
          m.depthWrite = !cutaway;
          m.needsUpdate = true;
        }
      }
      frame.visible = rig.visible = cutaway;
      const ch = run[key];
      root.position.set(run.x, 0, -run.s);
      root.rotation.y = -run.yaw;
      body.position.y = ch.y;
      body.rotation.set(ch.pitch, 0, ch.roll, "ZXY");
      for (let i = 0; i < 4; i++) {
        const [x, s] = corners[i],
          w = ch.wheels[i];
        wheels[i].position.set(x, w.y, -s);
        wheels[i].rotation.set(-run.distance / SPEC.tireRadius, i < 2 ? -run.steer : 0, 0, "YXZ");
        if (cutaway) {
          a.set(x, 0.36, -s);
          a.applyQuaternion(body.quaternion);
          a.y += ch.y;
          b.set(x, w.y, -s);
          // Extend the display rods above the mount plane to keep all four
          // suspension traces visible behind the tyres.
          axis.subVectors(a, b);
          const length = axis.length();
          axis.normalize();
          for (const part of [springs[i], shafts[i]]) {
            part.position.copy(a).lerp(b, 0.5);
            part.scale.y = length;
            part.quaternion.setFromUnitVectors(up, axis);
          }
          springs[i].material.color.set(w.load === 0 ? 0xf65332 : w.compression > 0 ? 0xffb052 : 0x75ffd9);
        }
        for (let j = 0; j < 3; j++) {
          a.set(
            x * (j === 2 ? 0.84 : 0.36),
            j === 2 ? 0.065 : -0.26,
            -s + (j === 0 ? -0.175 : j === 1 ? 0.175 : 0),
          );
          a.applyQuaternion(body.quaternion);
          a.y += ch.y;
          b.set(x * 0.91, w.y - 0.035, -s);
          const link = links[i][j];
          link.position.copy(a).lerp(b, 0.5);
          axis.subVectors(b, a);
          link.scale.y = axis.length();
          link.quaternion.setFromUnitVectors(up, axis.normalize());
        }
      }
    },
  };
}
