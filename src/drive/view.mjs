import * as T from "../../assets/drive/three.module.min.js";
import { landscape, noiseSeed } from "./landscape.mjs";
import { makeVehicle } from "./vehicle.mjs";
import { centre, clamp, hillside } from "./terrain.mjs";
import { sweep } from "./scan.mjs";

const V = (...v) => new T.Vector3(...v);
function lidar(scene) {
  const group = new T.Group();
  scene.add(group);
  const fogColor = new T.Color(0x071922);
  const samples = [];
  const cool = new T.Color(0x49ffda),
    warm = new T.Color(0xff9245),
    sea = new T.Color(0x32a5f0);
  const rings = new T.Group();
  group.add(rings);
  const curve = new T.LineBasicMaterial({ color: 0x296676, transparent: true, opacity: 0.48 });
  for (let i = 1; i <= 6; i++) {
    const r = i * 5,
      v = [];
    for (let j = 0; j <= 120; j++) {
      const a = (j * Math.PI) / 60;
      v.push(V(r * Math.sin(a), 0, r * Math.cos(a)));
    }
    rings.add(new T.Line(new T.BufferGeometry().setFromPoints(v), curve));
  }
  let last = -100,
    course = null,
    latest = null,
    previousKey = null,
    previousStrip = null;
  function clear() {
    for (const o of samples) {
      group.remove(o);
      o.geometry.dispose();
      o.material.dispose();
    }
    samples.length = 0;
    last = -100;
    latest = null;
  }
  function update(run, key) {
    if (course !== run.kind || run.elapsed < last || previousKey !== key || previousStrip !== run.bump) {
      clear();
      course = run.kind;
      previousKey = key;
      previousStrip = run.bump;
    }
    rings.position.set(run.x, run[key].y - 0.81, -run.s);
    if (run.elapsed - last < 0.2 && latest) return latest;
    last = run.elapsed;
    const scan = sweep(run, key);
    latest = scan;
    const n = scan.hits.length / 4;
    const pos = new Float32Array(n * 3),
      rgb = new Float32Array(n * 3);
    const color = new T.Color();
    for (let i = 0; i < n; i++) {
      const x = scan.hits[4 * i],
        y = scan.hits[4 * i + 1],
        s = scan.hits[4 * i + 2];
      pos.set([x, y, -s], i * 3);
      const rel = y - hillside(s);
      color.copy(cool);
      color.lerp(rel > 0.05 ? warm : sea, Math.min(1, Math.abs(rel) * 1.45));
      color.toArray(rgb, i * 3);
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.BufferAttribute(pos, 3));
    geometry.setAttribute("color", new T.BufferAttribute(rgb, 3));
    const point = new T.Points(
      geometry,
      new T.PointsMaterial({
        size: 0.069,
        transparent: true,
        vertexColors: true,
        opacity: 1,
        sizeAttenuation: true,
        depthWrite: false,
      }),
    );
    group.add(point);
    samples.unshift(point);
    if (samples.length > 14) {
      const old = samples.pop();
      group.remove(old);
      old.geometry.dispose();
      old.material.dispose();
    }
    samples.forEach((q, i) => (q.material.opacity = 1 - i / 15));
    return scan;
  }
  return { update, group, clear, fogColor };
}
function testStrip(scene) {
  let last = null,
    strip;
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.91, side: T.DoubleSide });
  return (run, visible) => {
    if (last !== run.bump) {
      if (strip) {
        strip.geometry.dispose();
        scene.remove(strip);
        strip = null;
      }
      last = run.bump;
      if (last) {
        const positions = [],
          colors = [],
          g = new T.BufferGeometry();
        for (let i = 0; i < 24; i++)
          for (let j = 0; j < 32; j++) {
            const paint = Math.floor((i + j * 0.35) / 4) % 2 ? [1, 0.56, 0.07] : [0.055, 0.06, 0.061];
            for (const [di, dj] of [
              [0, 0],
              [1, 0],
              [0, 1],
              [1, 0],
              [1, 1],
              [0, 1],
            ]) {
              const s = last.station - 1.2 + (2.4 * (j + dj)) / 32;
              const x = centre(s) - 2.85 + (5.7 * (i + di)) / 24;
              positions.push(x, run.height(x, s) + 0.006, -s);
              colors.push(...paint);
            }
          }
        g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
        g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
        g.computeVertexNormals();
        strip = new T.Mesh(g, mat);
        strip.receiveShadow = true;
        scene.add(strip);
      }
    }
    if (strip) strip.visible = visible;
  };
}

function dust(scene) {
  const rnd = noiseSeed(722),
    n = 155,
    pos = new Float32Array(n * 3),
    colors = new Float32Array(n * 3);
  const ids = Array.from({ length: n }, () => [rnd(), rnd() - 0.5, rnd() - 0.5]);
  for (let i = 0; i < n; i++) colors.set([1, 0.78 + ids[i][1] * 0.22, 0.57], i * 3);
  const g = new T.BufferGeometry();
  const a = new T.BufferAttribute(pos, 3);
  g.setAttribute("position", a);
  g.setAttribute("color", new T.BufferAttribute(colors, 3));
  const c = document.createElement("canvas");
  c.width = c.height = 48;
  const q = c.getContext("2d"),
    glow = q.createRadialGradient(24, 24, 0, 24, 24, 24);
  glow.addColorStop(0, "#ffffffff");
  glow.addColorStop(0.5, "#ffffff66");
  glow.addColorStop(1, "#ffffff00");
  q.fillStyle = glow;
  q.fillRect(0, 0, 48, 48);
  const m = new T.PointsMaterial({
    map: new T.CanvasTexture(c),
    vertexColors: true,
    transparent: true,
    opacity: 0.077,
    depthWrite: false,
    size: 1.03,
  });
  const pts = new T.Points(g, m);
  pts.frustumCulled = false;
  scene.add(pts);
  return (run, show) => {
    pts.visible = show && run.speed > 1;
    if (!pts.visible) return;
    for (let i = 0; i < n; i++) {
      const [v, x, z] = ids[i],
        t = (run.elapsed * 0.62 + v) % 1;
      const s = run.s - (1.5 + t * run.speed * 0.83);
      const xpos = centre(s) + run.offset + (i % 2 ? 1 : -1) * 0.9 + x * t * 3.42;
      a.setXYZ(i, xpos, run.height(xpos, s) + t * (0.9 + z) + 0.16, -s);
    }
    a.needsUpdate = true;
    m.opacity = 0.074 * Math.min(1, run.speed / 8);
  };
}

export function viewer(host, run, fail) {
  let canvas = document.createElement("canvas");
  let ctx = canvas.getContext("webgl2", {
    antialias: true,
    powerPreference: "high-performance",
    alpha: false,
  });
  if (!ctx) throw new Error("WebGL2 unavailable");
  // Only use the local backend category to trim scenery on software GPUs.
  // The solver step, road, tyre contacts and sensor never change with this tier.
  const ext = ctx.getExtension("WEBGL_debug_renderer_info");
  const light =
    !!ext && /swiftshader|llvmpipe|software rasterizer/i.test(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  // Context attributes cannot be changed once set. On a confirmed
  // software backend, try a single-sample surface before any renderer,
  // texture or event handler exists. Keep the original if unavailable.
  if (light) {
    host.classList.add("software");
    if (ctx.getContextAttributes()?.antialias) {
      const plain = document.createElement("canvas");
      const second = plain.getContext("webgl2", {
        antialias: false,
        alpha: false,
        powerPreference: "high-performance",
      });
      if (second) {
        ctx.getExtension("WEBGL_lose_context")?.loseContext();
        ctx = second;
        canvas = plain;
      }
    }
  }
  const gl = new T.WebGLRenderer({ canvas, context: ctx });
  gl.toneMapping = T.ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.12;
  gl.shadowMap.enabled = !light;
  gl.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(50, 1, 0.058, 860);
  const sky = new T.Color(0xaacde7),
    fog = new T.FogExp2(0xc7d5d2, 0.0106);
  const hemi = new T.HemisphereLight(0xbed9ff, 0xd6bda8, 1.7);
  const sun = new T.DirectionalLight(0xffdfb1, 3.15);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 0.5, far: 145 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.032;
  sun.shadow.bias = -0.00032;
  scene.add(hemi, sun, sun.target);
  const rim = new T.DirectionalLight(0xb7d7ff, 0.64);
  rim.position.set(12, 8, -35);
  scene.add(rim);
  let dirty = true;
  const invalidate = () => {
    dirty = true;
  };
  const path = landscape(scene, run, light, invalidate);
  const car = makeVehicle(scene),
    puffs = dust(scene),
    sensor = lidar(scene),
    strip = testStrip(scene);
  host.appendChild(canvas);
  let angle = 0,
    lift = 0,
    zoom = 1,
    kind = "chase",
    drag,
    scan = null,
    dpr = 1,
    lastWidth = 0;
  let slowFrames = 0;
  function resize() {
    invalidate();
    if (!host.clientWidth || !host.clientHeight) return;
    if (lastWidth !== host.clientWidth) {
      lastWidth = host.clientWidth;
      slowFrames = 0;
      dpr = light ? Math.min(1, 840 / lastWidth) : Math.min(devicePixelRatio, 1.45);
    }
    if (gl.getPixelRatio() !== dpr) gl.setPixelRatio(dpr);
    gl.setSize(host.clientWidth, host.clientHeight, false);
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  function setCamera(value) {
    invalidate();
    angle = 0;
    lift = 0;
    kind = value;
    zoom = 1;
    sensor.clear();
    scan = null;
  }
  const target = V(),
    smoothCentre = V(),
    eye = V();
  const shade = new T.PlaneGeometry(3.1, 5.7, 8, 18);
  shade.rotateX(-Math.PI / 2);
  const base = shade.attributes.position.array.slice();
  const shadowLayer = document.createElement("canvas");
  shadowLayer.width = shadowLayer.height = 96;
  const sc = shadowLayer.getContext("2d");
  const vignette = sc.createRadialGradient(48, 48, 13, 48, 48, 48);
  vignette.addColorStop(0, "#0c100df2");
  vignette.addColorStop(0.64, "#101411a0");
  vignette.addColorStop(1, "#16191400");
  sc.fillStyle = vignette;
  sc.fillRect(0, 0, 96, 96);
  const shadow = new T.Mesh(
    shade,
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(shadowLayer),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  shadow.frustumCulled = false;
  scene.add(shadow);
  let old = null,
    shownStep = -1,
    shownDamper = null,
    shownStrip = null;
  function render(run, key, dt) {
    // A paused frame needs no GPU work once the chase camera settles.
    // Changing the damper, orbit, zoom or strip must still repaint it.
    if (
      !dirty &&
      old === run &&
      shownStep === run.index &&
      shownDamper === key &&
      shownStrip === run.bump &&
      smoothCentre.distanceToSquared(target) < 1e-6
    )
      return scan;
    dirty = false;
    shownStep = run.index;
    shownDamper = key;
    shownStrip = run.bump;
    const mobile = camera.aspect < 0.94;
    const scanning = kind === "scan";
    const rig = kind === "rig";
    const side = kind === "side" || rig;
    path.group.visible = !scanning;
    sensor.group.visible = scanning;
    scene.fog = scanning ? null : fog;
    scene.background = scanning ? sensor.fogColor : sky;
    if (scanning) scan = sensor.update(run, key);
    else path.update(run);
    puffs(run, !scanning && !rig);
    car.update(run, key, rig);
    strip(run, !scanning);
    const y = hillside(run.s);
    sun.target.position.set(run.x, y, -run.s - 5);
    sun.position.copy(sun.target.position).add(V(32, 46, -11));
    // Follow the instrumented chassis gently. Do not force the camera to
    // absorb all of its high-frequency vertical acceleration.
    const heading = run.yaw;
    shadow.visible = !scanning;
    const co = Math.cos(heading),
      si = Math.sin(heading);
    for (let i = 0; i < base.length; i += 3) {
      const x = run.x + base[i] * co - base[i + 2] * si,
        s = run.s - base[i] * si - base[i + 2] * co;
      shade.attributes.position.setXYZ(i / 3, x, run.height(x, s) + 0.029, -s);
    }
    shade.attributes.position.needsUpdate = true;
    target.set(run.x, run[key].y + 0.31, -run.s);
    if (old !== run) {
      smoothCentre.copy(target);
      old = run;
    }
    smoothCentre.lerp(target, 1 - Math.exp(-Math.max(0.004, dt) * 10.5));
    const look = scanning ? 2.5 : side ? 0.04 : 0.65;
    let a = angle - heading + (scanning ? 0.46 : rig ? 1.06 : side ? 1.31 : 0.32);
    const radius =
      (scanning ? (mobile ? 17 : 14) : side ? (mobile ? 11.55 : 9.3) : mobile ? 10.2 : 11.3) * zoom;
    const rise = clamp((scanning ? 0.55 : rig ? 0.3 : side ? 0.18 : 0.2) + lift, 0.028, 1.28);
    eye
      .copy(smoothCentre)
      .add(
        V(
          Math.sin(a) * radius * Math.cos(rise),
          Math.sin(rise) * radius,
          Math.cos(a) * radius * Math.cos(rise),
        ),
      );
    if (!scanning) eye.y = Math.max(eye.y, run.height(eye.x, -eye.z) + 0.57);
    camera.position.copy(eye);
    camera.fov = mobile ? 61 : side ? 43 : 45;
    camera.updateProjectionMatrix();
    camera.lookAt(
      smoothCentre.x + look * Math.sin(heading),
      smoothCentre.y + (scanning ? 0.24 : side ? -0.23 : -0.2),
      smoothCentre.z - look * Math.cos(heading),
    );
    gl.render(scene, camera);
    if (dt > 0.072 && dt < 0.6) slowFrames++;
    else slowFrames = Math.max(0, slowFrames - 1);
    if (slowFrames > 9 && dpr > 0.73) {
      slowFrames = 0;
      dpr = Math.max(0.72, dpr * 0.77);
      resize();
    }
    return scan;
  }
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    invalidate();
    angle += (drag.x - e.clientX) * 0.008;
    lift = clamp(lift + (e.clientY - drag.y) * 0.005, -0.26, 0.88);
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  canvas.addEventListener("pointerup", () => (drag = null));
  canvas.addEventListener("pointercancel", () => (drag = null));
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      invalidate();
      zoom = clamp(zoom * Math.exp(e.deltaY * 0.0015), 0.72, 1.62);
    },
    { passive: false },
  );
  canvas.addEventListener("webglcontextlost", fail);
  return {
    render,
    setCamera,
    destroy() {
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", fail);
      path.dispose();
      sensor.clear();
      sun.shadow.dispose();
      scene.traverse((q) => {
        if (q.isInstancedMesh) q.dispose();
        q.geometry?.dispose();
        q.material?.map?.dispose();
        q.material?.dispose();
      });
      gl.dispose();
      canvas.remove();
    },
  };
}
