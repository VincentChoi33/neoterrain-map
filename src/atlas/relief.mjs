// Positions are (east, south, height) in units of one scene width.
// Elevation is the same measured array as the inspector and section.
// The optional vertical gain is a display transform only.
const vertex = `#version 300 es
in vec3 aPos;
in float aWall;
uniform vec2 rot;
uniform vec2 tilt;
uniform vec2 scale;
uniform float gain;
out vec2 uv;
out float wall;
out float h;
void main() {
  vec2 q=aPos.xy-0.5;
  vec2 plane=vec2(dot(q,vec2(rot.x,-rot.y)),dot(q,rot.yx));
  float up=aPos.z*gain;
  float y=plane.y*tilt.y-up*tilt.x;
  float towards=plane.y*tilt.x+up*tilt.y;
  gl_Position=vec4(plane.x*scale.x,(-y-0.030)*scale.y,-towards,1.);
  uv=aPos.xy; h=aPos.z; wall=aWall;
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D base;
uniform sampler2D mask;
uniform float split;
uniform int display;
in vec2 uv;
in float wall;
in float h;
out vec4 pixel;
void main() {
  if(wall>.5){
    float layers=smoothstep(.1,.4,fract(h*380.));
    pixel=vec4(mix(vec3(.13,.21,.20),vec3(.26,.34,.28),layers*.48+.18),1.);
    return;
  }
  vec3 color=(display==0 || (display==1 && gl_FragCoord.x<split))
    ? texture(base,uv).rgb : texture(mask,uv).rgb;
  pixel=vec4(color,1.);
}`;

export function mesh(scene) {
  const { grid: n, z, cell } = scene,
    vertices = [],
    indices = [];
  const position = (index, wall, low = false) => {
    const x = index % n,
      y = Math.floor(index / n);
    return [(x + 0.5) / n, (y + 0.5) / n, low ? -0.008 : z[index] / (n * cell), wall];
  };
  for (let i = 0; i < z.length; i++) {
    vertices.push(...position(i, 0));
    if ((i % n) + 1 < n && i + n < z.length) indices.push(i, i + 1, i + n, i + 1, i + n + 1, i + n);
  }
  function side(a, b) {
    const k = vertices.length / 4;
    vertices.push(...position(a, 1), ...position(b, 1), ...position(a, 1, true), ...position(b, 1, true));
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  for (let i = 0; i < n - 1; i++) {
    side(i, i + 1);
    side(n * (n - 1) + i, n * (n - 1) + i + 1);
    side(i * n, i * n + n);
    side(i * n + n - 1, i * n + 2 * n - 1);
  }
  return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

export function projection(w, h, yaw, pitch, zoom) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const bound = Math.abs(c) + Math.abs(s);
  const size = Math.min((w * 0.94) / bound, (h * 0.9) / (bound * Math.sin(pitch) + 0.18)) * zoom;
  return { rot: [c, s], tilt: [Math.cos(pitch), Math.sin(pitch)], scale: [(2 * size) / w, (2 * size) / h] };
}

export function relief(canvas, scene, layers, onFailure) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, powerPreference: "low-power" });
  if (!gl) throw new Error("WebGL2 unavailable");
  const objects = [];
  function shader(type, code) {
    const item = gl.createShader(type);
    gl.shaderSource(item, code);
    gl.compileShader(item);
    if (!gl.getShaderParameter(item, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(item));
    return item;
  }
  const program = gl.createProgram();
  const vert = shader(gl.VERTEX_SHADER, vertex),
    frag = shader(gl.FRAGMENT_SHADER, fragment);
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const uniform = (name) => gl.getUniformLocation(program, name);
  const { vertices, indices } = mesh(scene);
  const vb = gl.createBuffer(),
    ib = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  for (const [name, size, offset] of [
    ["aPos", 3, 0],
    ["aWall", 1, 12],
  ]) {
    const loc = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 16, offset);
  }
  for (const [i, key] of ["base", "mask"].entries()) {
    const tex = gl.createTexture();
    objects.push(tex);
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layers[key]);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniform1i(uniform(key), i);
  }
  let yaw = -0.44,
    pitch = 0.61,
    zoom = 1,
    gain = 3,
    mode = 1,
    split = 0.5,
    next = 0,
    drag;
  const draw = () => {
    next = 0;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const camera = projection(w, h, yaw, pitch, zoom);
    for (const key of ["rot", "tilt", "scale"]) gl.uniform2fv(uniform(key), camera[key]);
    gl.uniform1f(uniform("gain"), gain);
    gl.uniform1i(uniform("display"), mode);
    gl.uniform1f(uniform("split"), canvas.width * split);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);
  };
  function invalidate() {
    if (!next) next = requestAnimationFrame(draw);
  }
  function rotate(dx, dy) {
    yaw += dx;
    pitch = Math.max(0.22, Math.min(1.46, pitch + dy));
    invalidate();
  }
  function magnify(amount) {
    zoom = Math.max(0.65, Math.min(3, zoom * amount));
    invalidate();
  }
  const events = new AbortController();
  function listen(type, fn) {
    canvas.addEventListener(type, fn, { signal: events.signal });
  }
  listen("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = [e.clientX, e.clientY];
  });
  listen("pointermove", (e) => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    rotate((e.clientX - drag[0]) * 0.008, (e.clientY - drag[1]) * 0.006);
    drag = [e.clientX, e.clientY];
  });
  listen("wheel", (e) => {
    e.preventDefault();
    magnify(e.deltaY < 0 ? 1.12 : 0.9);
  });
  listen("keydown", (e) => {
    const motion = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[
      e.key
    ];
    if (motion) {
      e.preventDefault();
      rotate(...motion);
    }
    if (["+", "=", "-"].includes(e.key)) {
      e.preventDefault();
      magnify(e.key === "-" ? 0.9 : 1.1);
    }
  });
  listen("webglcontextlost", (e) => {
    e.preventDefault();
    onFailure();
  });
  const size = new ResizeObserver(invalidate);
  size.observe(canvas);
  draw();
  return {
    setGain(value) {
      gain = value;
      invalidate();
    },
    setSplit(value) {
      split = value;
      invalidate();
    },
    setMode(value) {
      mode = value;
      invalidate();
    },
    reset() {
      yaw = -0.44;
      pitch = 0.61;
      zoom = 1;
      invalidate();
    },
    magnify,
    dispose() {
      cancelAnimationFrame(next);
      events.abort();
      size.disconnect();
      objects.forEach((tex) => gl.deleteTexture(tex));
      gl.deleteBuffer(ib);
      gl.deleteBuffer(vb);
      gl.deleteProgram(program);
    },
  };
}
