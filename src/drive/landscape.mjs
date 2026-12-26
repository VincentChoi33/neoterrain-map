// The track mesh, tyre model, and range sensor sample the very same surface.
import * as T from "../../assets/drive/three.module.min.js";
import { RGBELoader } from "../../assets/drive/RGBELoader.js";
import { centre, hillside, smooth, clamp } from "./terrain.mjs";

export function noiseSeed(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const PI = Math.PI,
  V = (x, y, z) => new T.Vector3(x, y, z);
const asset = (name) => new URL(`../../assets/drive/${name}`, import.meta.url).href;

function texture(manager, name, color = true) {
  const t = new T.TextureLoader(manager).load(asset(name));
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  if (color) t.colorSpace = T.SRGBColorSpace;
  return t;
}
function groundMaterial(manager, light) {
  // The software tier bakes the directional light once per terrain
  // vertex. It never loads the normal map or applies it per fragment.
  const base = texture(manager, "rocky_trail-diff.jpg"),
    rock = texture(manager, "rock_face-diff.jpg");
  const grass = texture(manager, "aerial_grass_rock-diff.jpg");

  const mat = light
    ? new T.MeshBasicMaterial({ map: base })
    : new T.MeshStandardMaterial({
        map: base,
        roughness: 1,
        normalMap: texture(manager, "rocky_trail-nor_gl.jpg", false),
        normalScale: new T.Vector2(0.62, 0.62),
      });
  if (light) {
    for (const map of [rock, grass, base]) map.anisotropy = 1;
  } else mat.envMapIntensity = 0.09;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rock = { value: rock };
    shader.uniforms.grass = { value: grass };
    shader.vertexShader =
      "attribute vec3 soil;varying vec3 strata;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n strata=soil;");
    shader.fragmentShader =
      "varying vec3 strata;uniform sampler2D rock;uniform sampler2D grass;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
      vec3 gravel=texture2D(map,vMapUv).rgb;
      float edge=smoothstep(.02,.92,strata.x+(.28-gravel.r)*.17);
      vec3 lichen=texture2D(grass,vMapUv*.38).rgb*vec3(.79,1.10,1.08);
      vec3 granite=texture2D(rock, vMapUv.yx*.44).rgb*vec3(.95,.99,1.02);
      vec3 verge=mix(lichen,granite,strata.y);
      diffuseColor.rgb*=mix(gravel*vec3(1.10,1.00,.95),verge,edge)*strata.z;
    `,
      );
  };
  mat.addEventListener("dispose", () => {
    rock.dispose();
    grass.dispose();
  });
  return mat;
}
function fieldTile(run, origin, material, light) {
  const p = [],
    uv = [],
    attrs = [],
    faces = [],
    xs = [];
  for (let i = 0; i < 39; i += light ? 5 : 1) xs.push(-3.8 - 0.22 * i - 0.051 * i * i);
  xs.reverse();
  for (let j = -24; j <= 24; j += light ? 3 : 1) xs.push(j * 0.15);
  for (let j = 0; j < 39; j += light ? 5 : 1) xs.push(3.8 + 0.22 * j + 0.051 * j * j);
  const n = xs.length;
  // Drawing resolution is independent of the continuous contact function.
  const rows = light ? 112 : 192;
  for (let row = 0; row <= rows; row++) {
    const s = origin + (32 * row) / rows,
      mid = centre(s);
    for (let col = 0; col < n; col++) {
      const u = xs[col],
        x = mid + u,
        r = Math.abs(u);
      p.push(x, run.road(x, s), -s);
      uv.push(x * 0.27, -s * 0.27);
      const wheelLine = Math.exp(-((r - 0.91) ** 2) / 0.13);
      const edge = smooth((r - 2.0 + 0.23 * Math.sin(s * 0.65 + 0.6 * u) + 0.08 * Math.sin(2.7 * s)) / 1.3);
      const stone = smooth((r - 5) * 0.09 + 0.28 * Math.sin(s * 0.38 + u * 0.14) - 0.06);
      attrs.push(
        edge,
        stone,
        (1 - 0.4 * wheelLine - 0.2 * Math.exp(-r * r * 2)) *
          (0.94 + 0.065 * Math.sin(s * 0.58 + x * 1.7) + 0.05 * Math.cos(x * 0.96 - s * 0.367)),
      );
      if (col === n - 1 || row === rows) continue;
      const i = n * row + col;
      faces.push(i, i + 1, i + n, i + n, i + 1, i + n + 1);
    }
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  shape.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  shape.setAttribute("soil", new T.Float32BufferAttribute(attrs, 3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  if (light) {
    const n = shape.attributes.normal,
      soil = shape.attributes.soil;
    for (let i = 0; i < n.count; i++) {
      const d = Math.max(0, n.getX(i) * 0.56 + n.getY(i) * 0.8 - n.getZ(i) * 0.2);
      soil.setZ(i, soil.getZ(i) * (0.59 + d * 0.89));
    }
  }
  const m = new T.Mesh(shape, material);
  m.receiveShadow = true;
  return m;
}
function pineGeometry(detailed, software) {
  const p = [],
    rgb = [],
    rnd = noiseSeed(332);
  const branchColor = new T.Color(0x365a40);
  function branch(a, b, c, f) {
    p.push(...a, ...b, ...c);
    for (const tone of [f * 0.65, f, f * 1.08])
      rgb.push(branchColor.r * tone, branchColor.g * tone, branchColor.b * tone);
  }
  // Drooping layers of branches with independently varied branch tips.
  const layers = detailed ? 13 : software ? 6 : 8;
  for (let k = 0; k < layers; k++) {
    const t = k / layers;
    const rad = (1 - t) * (0.137 + 0.049 * rnd()) + 0.007;
    const y = 0.17 + t * 0.805,
      m = detailed ? 13 : software ? 5 : 7;
    for (let j = 0; j < m; j++) {
      const angle = 2 * PI * (j / m + 0.11 * k);
      const len = rad * (0.76 + 0.34 * rnd());
      const point = (a, r, h) => [Math.cos(a) * r, h, Math.sin(a) * r];
      const a = point(angle, 0.004, y + 0.165 - 0.13 * t);
      const b = point(angle - 0.41, len * 0.72, y + 0.038 * rnd());
      const c = point(angle + 0.39, len * 0.7, y + 0.04 * rnd());
      const tip = point(angle, len, y - 0.033 * rnd());
      const value = 0.66 + 0.8 * rnd() + t * 0.43;
      branch(a, b, tip, value);
      branch(a, tip, c, value * 0.83);
      if (detailed) branch(b, point(angle - 0.24, len * 1.04, y - 0.064), a, value * 0.98);
    }
  }
  const geom = new T.BufferGeometry();
  geom.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  geom.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
  geom.computeVertexNormals();
  return geom;
}
function rockGeometry(light) {
  const g = new T.IcosahedronGeometry(1, light ? 0 : 1),
    v = g.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const x = v.getX(i),
      y = v.getY(i),
      z = v.getZ(i),
      scale = 0.97 + 0.17 * Math.sin(5 * x + 3 * z + 6 * y);
    v.setXYZ(i, scale * x + 0.13 * clamp(y, -0.5, 0.85), Math.min(0.75, y * scale), scale * z);
  }
  g.computeVertexNormals();
  return g;
}
function grassGeometry(light) {
  const p = [],
    c = [],
    rand = noiseSeed(147);
  for (let j = 0; j < (light ? 5 : 11); j++) {
    const a = rand() * 2 * PI,
      r = rand() * 0.4,
      x = Math.sin(a) * r,
      z = Math.cos(a) * r,
      w = 0.034 + 0.028 * rand();
    p.push(x + w, 0, z - w * 0.4, x - w, 0, z + w * 0.4, x * 1.7, 0.48 + rand() * 0.51, z * 1.6);
    c.push(0.21, 0.19, 0.044, 0.21, 0.19, 0.044, 0.94, 0.76, 0.34);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}
function instance(geo, mat, items, shadow) {
  const m = new T.InstancedMesh(geo, mat, items.length),
    dummy = new T.Object3D();
  for (let i = 0; i < items.length; i++) {
    const [x, y, z, w, h, d, rot, color] = items[i];
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
    m.setColorAt(i, new T.Color(color));
  }
  m.receiveShadow = true;
  m.castShadow = shadow;
  return m;
}
function forestTile(run, origin, resources, light) {
  const group = new T.Group(),
    random = noiseSeed(128535 + origin * 127);
  const pine = [],
    far = [],
    trunks = [],
    stones = [],
    grass = [],
    stakes = [],
    markings = [];
  const { trees, smallTrees, foliage, bark, cylinder, rock, rockMat, herbs, grassMat, marker, metal } =
    resources;
  for (let i = 0; i < (light ? 42 : 102); i++) {
    const sign = random() < 0.63 ? -1 : 1;
    const s = origin + random() * 32;
    const distance = 6.2 + random() ** 1.15 * 52;
    const x = centre(s) + sign * distance;
    if (sign > 0 && distance < 16) continue;
    const y = run.height(x, s),
      height = 4.2 + random() * 8 + (distance > 20 ? 4 : 0);
    const radius = height * (0.78 + 0.64 * random());
    const item = [
      x,
      y - 0.42,
      -s,
      radius,
      height,
      radius,
      2 * random() * PI,
      random() < 0.5 ? 0xf7f4d2 : 0xabc7be,
    ];
    (distance < 16 ? pine : far).push(item);
    trunks.push([x, y + height * 0.35 - 1, -s, 0.04 * height, height * 0.75 + 1, 0.04 * height, 0, 0x48392f]);
  }
  for (let j = 0; j < (light ? 80 : 385); j++) {
    const s = origin + random() * 32;
    const u = (random() < 0.5 ? -1 : 1) * (2.59 + random() ** 2 * 17);
    const x = centre(s) + u;
    const y = run.height(x, s);
    const r = (0.068 + Math.pow(random(), 4) * 0.33) * clamp((Math.abs(u) - 2.24) * 0.4, 0.17, 4);
    stones.push([
      x,
      y - 0.29 * r,
      -s,
      r * (0.9 + random()),
      r * (0.68 + random()),
      r * 1.15,
      random() * PI,
      [0xe3e6ee, 0xe9edf8, 0xdadee1, 0xd8dfe5][j % 4],
    ]);
  }
  for (let j = 0; j < (light ? 250 : 1160); j++) {
    const s = origin + random() * 32;
    const u = (random() < 0.45 ? -1 : 1) * (2.55 + random() ** 2 * 9.5);
    const x = centre(s) + u;
    const y = run.height(x, s);
    const height = 0.08 + Math.pow(random(), 2) * 0.59;
    grass.push([
      x,
      y - 0.06,
      -s,
      height * 1.25,
      height,
      height * 1.25,
      4 * random(),
      random() < 0.3 ? 0xc0b06c : 0xa4ab63,
    ]);
  }
  for (let i = 0; i < 2; i++) {
    const s = origin + 9 + 16 * i;
    const x = centre(s) + 3.12,
      h = run.height(x, s);
    stakes.push([x, h + 0.46, -s, 0.083, 0.99, 0.11, 0, 0xe2ddd1]);
    markings.push([x, h + 0.79, -s, 0.093, 0.18, 0.118, 0, 0xea6b29]);
  }
  group.add(
    instance(trees, foliage, pine, true),
    instance(smallTrees, foliage, far, false),
    instance(cylinder, bark, trunks, true),
    instance(rock, rockMat, stones, true),
    instance(herbs, grassMat, grass, false),
    instance(marker, metal, stakes, true),
    instance(marker, metal, markings, false),
  );
  return group;
}

export function landscape(scene, run, light = false, invalidate = () => {}) {
  const group = new T.Group();
  scene.add(group);
  const manager = new T.LoadingManager();
  manager.onProgress = invalidate;
  const terrainMat = groundMaterial(manager, light);

  const resources = {
    trees: pineGeometry(!light, light),
    smallTrees: pineGeometry(false, light),
    foliage: new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, flatShading: true }),
    bark: new T.MeshLambertMaterial(),
    cylinder: new T.CylinderGeometry(0.25, 0.55, 1, 6),
    rock: rockGeometry(light),
    rockMat: new T.MeshStandardMaterial({
      map: texture(manager, "rock_face-diff.jpg"),
      roughness: 0.9,
      flatShading: true,
      color: new T.Color(2.6, 3.8, 4.6),
      envMapIntensity: 0.17,
    }),
    herbs: grassGeometry(light),
    grassMat: new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
    marker: new T.BoxGeometry(),
    metal: new T.MeshStandardMaterial(),
  };
  const chunks = new Map();
  function clear(i) {
    const { floor, props } = chunks.get(i);
    group.remove(floor, props);
    floor.geometry.dispose();
    props.children.forEach((v) => v.dispose());
    chunks.delete(i);
  }
  const skyMat = new T.MeshBasicMaterial({ side: T.BackSide, fog: false, depthWrite: false });
  const sky = new T.Mesh(new T.SphereGeometry(635, light ? 32 : 80, light ? 16 : 40), skyMat);
  sky.rotation.y = -0.46;
  sky.visible = false;
  sky.renderOrder = light ? 10 : -10;
  group.add(sky);
  let stopped = false;
  const env = new RGBELoader(manager).load(asset("alps_field_1k.hdr"), (hdr) => {
    if (stopped) {
      hdr.dispose();
      return;
    }
    hdr.mapping = T.EquirectangularReflectionMapping;
    skyMat.map = hdr;
    skyMat.needsUpdate = true;
    sky.visible = true;
    if (!light) scene.environment = hdr;
  });
  let last = null,
    builtFor = null;
  function update(r) {
    const chunk = Math.floor(r.s / 32);
    sky.position.set(r.x, hillside(r.s) - 9, -r.s);
    if (builtFor !== r.kind) {
      for (const i of [...chunks.keys()]) clear(i);
      last = null;
      builtFor = r.kind;
    }
    if (last === chunk) return;
    for (const i of [...chunks.keys()]) if (i < chunk - 1 || i > chunk + (light ? 1 : 3)) clear(i);
    for (let i = chunk - 1; i <= chunk + (light ? 1 : 3); i++)
      if (!chunks.has(i)) {
        const floor = fieldTile(r, i * 32, terrainMat, light),
          props = forestTile(r, i * 32, resources, light);
        group.add(floor, props);
        chunks.set(i, { floor, props });
      }
    last = chunk;
  }
  update(run);
  return {
    group,
    update,
    dispose() {
      stopped = true;
      scene.environment = null;
      for (const i of [...chunks.keys()]) clear(i);
      scene.remove(group);
      env.dispose();
      skyMat.dispose();
      sky.geometry.dispose();

      resources.rockMat.map.dispose();
      for (const v of Object.values(resources)) v.dispose();
      terrainMat.map?.dispose();
      terrainMat.normalMap?.dispose();
      terrainMat.dispose();
    },
  };
}
