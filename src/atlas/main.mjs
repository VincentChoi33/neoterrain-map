import {
  analyse,
  category,
  cellAt,
  classNames,
  clamp,
  full,
  geoJSON,
  profileCSV,
  section,
  summary,
  unpack,
  windowOf,
} from "./terrain.mjs";
import { relief } from "./relief.mjs";
import { frame, palette, plotBox, renderChart, renderMap, textures } from "./draw.mjs";

const $ = (id) => document.getElementById(id);
const raster = $("raster"),
  graph = $("graph"),
  divider = $("divider");
const places = {
  paldang: {
    name: ["Paldang Lake", "팔당호"],
    region: ["Gyeonggi, South Korea", "대한민국 · 경기도"],
    ends: [
      [0.22, 0.61],
      [0.77, 0.41],
    ],
  },
  cheongpyeong: {
    name: ["Cheongpyeong", "청평"],
    region: ["Gyeonggi, South Korea", "대한민국 · 경기도"],
    ends: [
      [0.2, 0.43],
      [0.8, 0.65],
    ],
  },
  jamsil: {
    name: ["Jamsil", "잠실"],
    region: ["Seoul, South Korea", "대한민국 · 서울"],
    ends: [
      [0.32, 0.35],
      [0.7, 0.65],
    ],
  },
};
const classes = {
  water: ["Water", "수면"],
  built: ["Built-up", "시가지"],
  steep: ["Steep ground", "급경사"],
  trees: ["Tree cover", "수목"],
  other: ["Other cover", "그 외 피복"],
};
const codes = {
  10: ["Tree cover", "수목"],
  20: ["Shrubland", "관목"],
  30: ["Grassland", "초지"],
  40: ["Cropland", "농경지"],
  50: ["Built-up", "시가지"],
  60: ["Bare ground", "나지"],
  70: ["Snow or ice", "눈·얼음"],
  80: ["Water", "수면"],
  90: ["Wetland", "습지"],
  95: ["Mangroves", "맹그로브"],
  100: ["Moss or lichen", "이끼·지의류"],
};
const params = new URL(location.href).searchParams;
const key = "neoterrain_language";
let saved;
try {
  saved = localStorage.getItem(key);
} catch {}
let lang =
  [params.get("lang"), saved].find((v) => ["en", "ko"].includes(v)) ||
  (navigator.language.startsWith("ko") ? "ko" : "en");
const t = (en, ko) => (lang === "ko" ? ko : en);
const text = (pair) => t(...pair);
const sceneId = Object.hasOwn(places, params.get("scene")) ? params.get("scene") : "paldang";
const state = {
  id: sceneId,
  limit: 18,
  highlight: null,
  mode: null,
  modeStart: null,
  pointInfo: false,
  position: 0.5,
};
const view = { cx: 0.5, cy: 0.5, zoom: 1, mode: "split", split: 0.46 };
let manifest,
  loadId = 0,
  drag = null;

const pointers = new Map();
const path = "assets/scenes/";
const action = (id, fn) => $(id).addEventListener("click", fn);
function setParam(name, value) {
  const u = new URL(location.href);
  u.searchParams.set(name, value);
  history.replaceState(null, "", u);
}
function distance(m) {
  return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(2) + " km";
}
function label(el, v) {
  el.setAttribute("aria-label", v);
  el.title = v;
}
function localize() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-ko]").forEach((el) => {
    el.dataset.en ??= el.textContent;
    el.textContent = t(el.dataset.en, el.dataset.ko);
  });
  document.querySelectorAll("[data-tip]").forEach((el) => label(el, t(el.dataset.tip, el.dataset.tipKo)));
  document.querySelectorAll("i[data-icon]").forEach((el) => {
    el.setAttribute("aria-hidden", "true");
    el.style.setProperty("--icon", `url("../../assets/explorer/${el.dataset.icon}.svg")`);
  });
  $("language").textContent = t("한국어", "English");
  $("workspace").href = "workspace.html?lang=" + lang;
  $("returnToDrive").href = "./?lang=" + lang;
  document.title = t("Ridgeline · Terrain atlas", "Ridgeline · 지형 지도");
  $("sources").innerHTML = t(
    `<h3>What changes when you move the slider?</h3><p>Each pixel represents a 30 m cell. Water and built-up cover are counted first. Other cells above your slope threshold turn orange. Below it, trees and remaining land are shown separately. Select a class to isolate it.</p>
    <h3>Where the numbers come from</h3><p>The satellite view is a display stretch of a 2021 Sentinel-2 annual composite. A majority vote over nine 10 m ESA WorldCover samples sets each cell’s cover. Elevation comes from a separate Mapzen terrain grid. The app estimates the slope angle from neighbouring elevations. Ridges, vegetation and buildings can affect it.</p>
    <h3>Inspect and compare</h3><p>Drag the divider or use its arrow keys. Select two endpoints for a section, or opposite corners for an area. A section samples the full A–B line, even outside a selection. Move the cursor across its chart to locate a point on the map. With the map focused, use the arrow keys and Enter.</p>
    <h3>Limits</h3><p>Land cover and slope are coarse observations from different dates. They cannot establish a safe route, a vehicle’s clearance or the condition of a bridge. No live SAM inference runs here. Use the SAM workspace for your own server.</p>`,
    `<h3>경사 기준을 바꾸면</h3><p>한 칸은 약 30 m입니다. 수면과 시가지를 먼저 분류한 뒤 나머지 중 경사가 기준을 넘으면 주황색으로 표시합니다. 그 외는 수목과 기타 피복으로 나뉩니다. 목록을 누르면 해당 분류만 강조됩니다.</p>
    <h3>자료와 계산</h3><p>위성 영상은 Sentinel-2의 2021년 연간 합성 자료를 화면에 맞게 조정했습니다. ESA WorldCover의 10 m 표본 9개에서 가장 흔한 분류를 사용합니다. 고도는 Mapzen 지형 자료이며 인접 고도의 차이로 경사각을 계산합니다. 능선·식생·건물에 영향을 받습니다.</p>
    <h3>지도와 단면 연결</h3><p>비교선을 끌거나 방향키로 옮기세요. 두 지점을 골라 단면을 그리고 사각형 양쪽 모서리를 골라 범위를 지정할 수 있습니다. 단면은 선택 범위 밖을 포함한 A–B 전체입니다. 그래프에서 지점을 고르면 지도에 표시됩니다. 지도에 초점을 두고 방향키와 Enter도 사용할 수 있습니다.</p>
    <h3>한계</h3><p>촬영 시기와 해상도가 다른 자료입니다. 안전한 경로, 차량별 통과 가능성, 교량 상태를 알 수 없습니다. 이 화면은 SAM을 실행하지 않습니다. 별도 서버는 SAM 분석 도구에서 연결합니다.</p>`,
  );
  $("locations").innerHTML = Object.entries(places)
    .map(
      ([id, p]) =>
        `<button class="choice" data-site="${id}" aria-pressed="${id === state.id}"><img src="${path + id}-sm.jpg" width="72" height="62" alt=""><span><strong>${text(p.name)}</strong><small>${text(p.region)}</small></span></button>`,
    )
    .join("");
  siteLabels();
  modeLabel();
  if (state.scene) {
    totals();
    paint();
  }
}
function siteLabels() {
  const p = places[state.id];
  $("title").textContent = text(p.name);
  $("location").textContent = text(p.region);
  $("thumb").src = path + state.id + "-sm.jpg";
  $("changeSite").title = t("Change study area", "지역 변경");
  $("locations")
    .querySelectorAll("button")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.site === state.id)));
  label(
    raster,
    t(
      "Terrain map. Arrows move the crosshair. Enter selects a point.",
      "지형 지도. 방향키로 이동하고 Enter로 지점을 선택하세요.",
    ),
  );
}
function modeLabel() {
  const { mode, modeStart } = state;
  for (const [id, title] of [
    ["draw", t("Draw section", "단면 그리기")],
    ["select", t("Select area", "범위 선택")],
  ]) {
    const active = mode === id;
    $(id).querySelector("span").textContent = active ? t("Cancel", "취소") : title;
    $(id).setAttribute("aria-pressed", active);
  }
  $("message").textContent =
    mode === "draw"
      ? modeStart
        ? t("Select the end point B", "끝점 B를 선택하세요")
        : t("Select the start point A", "시작점 A를 선택하세요")
      : mode === "select"
        ? modeStart
          ? t("Select the opposite corner", "맞은편 모서리를 선택하세요")
          : t("Drag a box or choose two corners", "드래그하거나 양쪽 모서리를 선택하세요")
        : "";
}
function setMode(m) {
  if (m && innerWidth <= 800) $("map").scrollIntoView({ block: "center" });
  state.mode = m;
  state.modeStart = null;
  state.dragBox = null;
  state.pointInfo = false;
  modeLabel();
  paint();
}
function totals() {
  const { scene: s, result: r } = state;
  const km = (r.total * s.cell ** 2) / 1e6;
  $("area").textContent = km < 0.1 ? Math.round(km * 1e6) + " m²" : km.toFixed(2) + " km²";
  $("areaTitle").textContent = state.partial
    ? t("Selected area", "선택 범위")
    : t("Area breakdown", "지역 구성");
  $("clear").hidden = !state.partial;
  const order = ["steep", "trees", "water", "built", "other"];
  $("bar").innerHTML = order
    .filter((k) => r.counts[k])
    .map((k) => `<span style="--sw:${palette[k]};--ratio:${r.counts[k]}"></span>`)
    .join("");
  const focus = document.activeElement?.dataset?.kind;
  $("classes").innerHTML = order
    .map((k) => {
      const f = r.counts[k] / r.total,
        v = km * f;
      return `<button class="class-row" aria-pressed="${k === state.highlight}" data-kind="${k}" title="${t("Isolate on the map", "지도에 강조")}"><span class="swatch" style="--sw:${palette[k]}"></span><span>${text(classes[k])}</span><small>${v < 0.1 ? Math.round(v * 1e6) + " m²" : v.toFixed(1) + " km²"}</small><b>${(100 * f).toFixed(1)}%</b></button>`;
    })
    .join("");
  if (focus) $("classes").querySelector(`[data-kind="${focus}"]`)?.focus({ preventScroll: true });
}
function setProfile(ends, pos = 0.5) {
  state.ends = ends;
  state.profile = section(state.scene, ...ends, state.limit);
  state.position = pos;
  state.pointInfo = pos === null;
  if (pos !== null) {
    const q = state.profile[Math.round(pos * (state.profile.length - 1))];
    state.probe = [q.x, q.y];
  }
  $("length").textContent = distance(state.profile.at(-1).distance);
}
function analyseNow(box) {
  const s = state.scene;
  state.result = analyse(s, state.limit, box);
  state.partial = state.result.total !== s.grid ** 2;
  state.layers.shade(state.result.mask, state.highlight);
  setProfile(state.ends, state.position);
  totals();
  paint();
}
function setProbe(p) {
  state.pointInfo = true;
  state.position = null;
  state.probe = p;
  paint();
}
function inspect() {
  const p = cellAt(state.scene, ...state.probe);
  const cover = text(codes[p.code]);
  const head = text(classes[category(p.code, p.slope, state.limit)]);
  $("sampleInfo").innerHTML =
    `<div class="sample-values"><div><b>${p.elevation} m</b><small>${t("Elevation", "고도")}</small></div><div><b>${p.slope.toFixed(1)}°</b><small>${t("Slope", "경사")}</small></div><div><b>${cover}</b><small>${t("Land cover", "토지피복")}</small></div></div><div class="coords mono">${p.lat.toFixed(4)}° N &nbsp; ${p.lon.toFixed(4)}° E</div><div class="coords mono">NDVI ${p.ndvi.toFixed(2)} &nbsp; NDWI ${p.ndwi.toFixed(2)}</div>`;
  const box = $("point"),
    f = frame(raster, view);
  const [x, y] = f.screen(state.probe);
  box.hidden = !state.pointInfo || !!state.mode || x < 0 || y < 0 || x > f.w || y > f.h;
  if (!box.hidden) {
    box.innerHTML = `<strong>${head}</strong>${p.elevation} m &nbsp; ${p.slope.toFixed(1)}°<br>${cover}`;
    box.style.left =
      clamp(x + (x > f.w * 0.55 ? -box.offsetWidth - 15 : 15), 6, f.w - box.offsetWidth - 8) + "px";
    box.style.top = clamp(y - 36, 56, f.h - box.offsetHeight - 30) + "px";
  }
  if (state.position !== null) {
    const q = state.profile[Math.round(state.position * (state.profile.length - 1))];
    $("traceInfo").textContent = distance(q.distance) + " · " + p.elevation + " m";
    graph.setAttribute("aria-valuenow", Math.round(state.position * 100));
    graph.setAttribute("aria-valuetext", $("traceInfo").textContent);
  } else $("traceInfo").textContent = head + " · " + p.elevation + " m";
}
function paint() {
  if (!state.scene) return;
  const scale = renderMap(raster, state, view, t);
  if (!scale) return;
  $("distance").textContent = scale.label;
  $("scale").style.width = scale.px + "px";
  renderChart(graph, state.profile, state.position);
  inspect();
}
function changeView(mode) {
  view.mode = mode;
  divider.hidden = mode !== "split";
  document
    .querySelectorAll("[data-view]")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.view === mode));
  paint();
}
function split(x) {
  view.split = clamp(x, 0.03, 0.97);
  divider.style.left = view.split * 100 + "%";
  divider.setAttribute("aria-valuenow", Math.round(100 * view.split));
  paint();
}
function centre() {
  view.zoom = 1;
  view.cx = view.cy = 0.5;
  paint();
}
async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Missing scene asset " + res.status);
  return res;
}
async function load(id) {
  const serial = ++loadId;
  state.id = id;
  state.scene = null;
  state.probe = null;
  drag = null;
  pointers.clear();
  $("point").hidden = true;
  siteLabels();
  setMode(null);
  $("loading").hidden = false;
  $("retry").hidden = true;
  $("loading").querySelector("span").textContent = t("Loading terrain", "지형을 불러오는 중");
  for (const el of [$("export"), $("threshold"), $("draw"), $("select"), $("clear"), $("relief")])
    el.disabled = true;
  try {
    manifest ??= await (await get(path + "scenes.json")).json();
    const img = new Image();
    img.src = path + id + ".jpg";
    const [data] = await Promise.all([get(path + id + ".bin").then((r) => r.arrayBuffer()), img.decode()]);
    if (serial !== loadId) return;
    const s = unpack(id, manifest[id], data);
    if (crypto.subtle) {
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      if (hash !== s.sha256) throw new Error("Raster verification failed");
    }
    if (serial !== loadId) return;
    if (img.naturalWidth !== 3 * s.grid || img.naturalHeight !== 3 * s.grid)
      throw new Error("Scene dimensions do not match");
    const layers = textures(s, img);
    Object.assign(state, { scene: s, layers, highlight: null, ends: places[id].ends, position: 0.5 });
    view.zoom = 1;
    view.cx = view.cy = 0.5;
    analyseNow();
    $("loading").hidden = true;
    for (const el of [$("export"), $("threshold"), $("draw"), $("select"), $("clear"), $("relief")])
      el.disabled = false;
    if (landform.open) startMesh();
  } catch (e) {
    if (serial !== loadId) return;
    state.scene = null;
    if (landform.open) landform.close();
    $("loading").querySelector("span").textContent = t(
      "Could not open this landscape.",
      "지형 자료를 불러오지 못했습니다.",
    );
    $("retry").hidden = false;
    $("classes").replaceChildren();
    $("bar").replaceChildren();
    $("area").textContent = "—";
    $("sampleInfo").replaceChildren();
    $("length").textContent = "";
    $("traceInfo").textContent = "";
    graph.width = graph.width;
    console.warn(e);
  }
}
function screenPoint(evt) {
  const b = raster.getBoundingClientRect();
  return [evt.clientX - b.x, evt.clientY - b.y];
}
function pan(x, y) {
  const f = frame(raster, view);
  [view.cx, view.cy] = f.world(f.w / 2 - x, f.h / 2 - y);
  const next = frame(raster, view);
  [view.cx, view.cy] = next.world(f.w / 2, f.h / 2);
  paint();
}
function zoom(factor, anchor) {
  if (!state.scene) return;
  const f = frame(raster, view);
  const [x, y] = anchor || [f.w / 2, f.h / 2];
  const orig = f.world(x, y);
  view.zoom = clamp(view.zoom * factor, 1, 8);
  const size = Math.max(f.w, f.h) * view.zoom;
  view.cx = orig[0] - (x - f.w / 2) / size;
  view.cy = orig[1] - (y - f.h / 2) / size;
  pan(0, 0);
}
function choose(p) {
  if (!state.mode) {
    setProbe(p);
    return;
  }
  if (!state.modeStart) {
    state.modeStart = p;
    modeLabel();
    paint();
    return;
  }
  const a = state.modeStart;
  if (state.mode === "draw") {
    if (Math.hypot(a[0] - p[0], a[1] - p[1]) < 2 / state.scene.grid) {
      $("message").textContent = t(
        "Move B at least two cells away from A",
        "B를 A에서 두 칸 이상 떨어뜨리세요",
      );
      return;
    }
    setProfile([a, p]);
  } else {
    analyseNow(windowOf(state.scene, a, p));
  }
  setMode(null);
}
raster.addEventListener("pointerdown", (e) => {
  if (!state.scene || e.button !== 0) return;
  const xy = screenPoint(e);
  raster.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, xy);
  if (pointers.size === 2) {
    drag = { pinch: true };
    state.dragBox = null;
    return;
  }
  drag = { start: xy, last: xy, world: frame(raster, view).world(...xy), moved: false };
});
raster.addEventListener("pointermove", (e) => {
  if (!drag || !pointers.has(e.pointerId) || !state.scene) return;
  const xy = screenPoint(e);
  pointers.set(e.pointerId, xy);
  if (drag.pinch) {
    if (pointers.size === 2) {
      const [[x, y], [u, v]] = pointers.values(),
        d = Math.hypot(x - u, y - v);
      if (drag.d && d > 0) zoom(d / drag.d, [(x + u) / 2, (y + v) / 2]);
      drag.d = d;
    }
    return;
  }
  if (Math.hypot(xy[0] - drag.start[0], xy[1] - drag.start[1]) > 4) drag.moved = true;
  if (!drag.moved) return;
  if (state.mode === "select") {
    state.dragBox = [state.modeStart || drag.world, frame(raster, view).world(...xy)];
    paint();
  } else if (!state.mode) {
    raster.classList.add("moving");
    pan(xy[0] - drag.last[0], xy[1] - drag.last[1]);
  }
  drag.last = xy;
});
function pointerEnd(e) {
  pointers.delete(e.pointerId);
  raster.classList.remove("moving");
  if (!drag) return;
  if (drag.pinch) {
    if (!pointers.size) drag = null;
    return;
  }
  const gesture = drag;
  drag = null;
  state.dragBox = null;
  if (e.type === "pointercancel" || !state.scene) {
    paint();
    return;
  }
  const p = frame(raster, view).world(...screenPoint(e));
  if (gesture.moved && state.mode && !state.modeStart) state.modeStart = gesture.world;
  if (!gesture.moved || state.mode) choose(p);
}
raster.addEventListener("pointerup", pointerEnd);
raster.addEventListener("pointercancel", pointerEnd);
raster.addEventListener(
  "wheel",
  (e) => {
    if (raster.clientWidth < 550 && !e.ctrlKey) return;
    e.preventDefault();
    zoom(Math.exp(-clamp(e.deltaY, -150, 150) * 0.0028), screenPoint(e));
  },
  { passive: false },
);
const arrows = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
raster.addEventListener("keydown", (e) => {
  if (!state.scene) return;
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    choose(state.probe);
    return;
  }
  if (e.key === "+" || e.key === "=" || e.key === "-") {
    e.preventDefault();
    zoom(e.key === "-" ? 0.75 : 1.33);
    return;
  }
  const d = arrows[e.key];
  if (!d) return;
  e.preventDefault();
  const p = state.probe.map((v, i) => clamp(v + (d[i] * (e.shiftKey ? 10 : 1)) / state.scene.grid, 0, 1));
  setProbe(p);
  const f = frame(raster, view),
    [x, y] = f.screen(p);
  pan(clamp(x, 20, f.w - 20) - x, clamp(y, 20, f.h - 20) - y);
});
divider.addEventListener("pointerdown", (e) => {
  divider.setPointerCapture(e.pointerId);
});
divider.addEventListener("pointermove", (e) => {
  if (divider.hasPointerCapture(e.pointerId)) split(screenPoint(e)[0] / raster.clientWidth);
});
divider.addEventListener("keydown", (e) => {
  if (!arrows[e.key] && !["Home", "End"].includes(e.key)) return;
  e.preventDefault();
  split(e.key === "Home" ? 0.03 : e.key === "End" ? 0.97 : view.split + arrows[e.key][0] * 0.02);
});
function scrub(pos) {
  if (!state.scene) return;
  state.position = clamp(pos, 0, 1);
  state.pointInfo = false;
  const q = state.profile[Math.round(state.position * (state.profile.length - 1))];
  state.probe = [q.x, q.y];
  paint();
}
function graphPointer(e) {
  const b = graph.getBoundingClientRect(),
    plot = plotBox(b.width, b.height);
  scrub((e.clientX - b.x - plot.x) / plot.width);
}
graph.addEventListener("pointermove", graphPointer);
graph.addEventListener("pointerdown", graphPointer);
graph.addEventListener("keydown", (e) => {
  if (!state.scene || (!arrows[e.key] && !["Home", "End"].includes(e.key))) return;
  e.preventDefault();
  const change = arrows[e.key] || [0, 0];
  scrub(
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? 1
        : (state.position ?? 0.5) + (change[0] - change[1]) / (state.profile.length - 1),
  );
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
    state.highlight = null;
    if (state.result) state.layers.shade(state.result.mask, null);
    if (state.scene) totals();
    setMode(null);
  }
});
document
  .querySelectorAll("[data-view]")
  .forEach((b) => b.addEventListener("click", () => changeView(b.dataset.view)));
$("threshold").addEventListener("input", (e) => {
  state.limit = Number(e.target.value);
  $("degrees").textContent = state.limit + "°";
  e.target.setAttribute("aria-valuetext", state.limit + "°");
  e.target.style.setProperty("--pct", ((state.limit - 5) / 35) * 100 + "%");
  state.highlight = null;
  if (view.mode === "photo") changeView("mask");
  analyseNow(state.result.window);
});
$("classes").addEventListener("click", (e) => {
  const k = e.target.closest("[data-kind]")?.dataset.kind;
  if (!k || !state.scene) return;
  state.highlight = state.highlight === k ? null : k;
  state.layers.shade(state.result.mask, state.highlight);
  totals();
  changeView(state.highlight ? "mask" : view.mode);
  if (innerWidth <= 800) $("map").scrollIntoView({ block: "center" });
});
action("select", () => setMode(state.mode === "select" ? null : "select"));
action("clear", () => {
  setMode(null);
  analyseNow(full(state.scene));
});
action("plus", () => zoom(1.4));
action("minus", () => zoom(1 / 1.4));
action("home", () => {
  setMode(null);
  centre();
  split(0.46);
});
action("draw", () => setMode(state.mode === "draw" ? null : "draw"));
action("reset", () => {
  if (state.scene) {
    setProfile(places[state.id].ends);
    setMode(null);
    centre();
  }
});
action("retry", () => load(state.id));
action("language", () => {
  lang = t("ko", "en");
  setParam("lang", lang);
  try {
    localStorage.setItem(key, lang);
  } catch {}
  localize();
});
for (const [id, target] of [
  ["learn", "method"],
  ["credits", "method"],
  ["changeSite", "places"],
]) {
  action(id, () => $(target).showModal());
}
document
  .querySelectorAll("[data-close]")
  .forEach((el) => el.addEventListener("click", () => el.closest("dialog").close()));
$("locations").addEventListener("click", (e) => {
  const site = e.target.closest("button")?.dataset.site;
  if (!site) return;
  $("places").close();
  setParam("scene", site);
  load(site);
});
action("export", () => {
  const r = state.result;
  $("exportDetails").textContent =
    `${text(places[state.id].name)} · ${$("area").textContent} · ${r.limit}° · ${r.total.toLocaleString()} ${t("cells", "칸")}`;
  $("downloadStatus").textContent = "";
  $("downloads").showModal();
});
$("downloads").addEventListener("click", (e) => {
  const fmt = e.target.closest("[data-format]")?.dataset.format;
  if (!fmt || !state.scene) return;
  const csv = fmt === "csv";
  const value = csv
    ? profileCSV(state.profile)
    : JSON.stringify((fmt === "geojson" ? geoJSON : summary)(state.scene, state.result));
  const url = URL.createObjectURL(
    new Blob([value], {
      type: csv ? "text/csv" : fmt === "geojson" ? "application/geo+json" : "application/json",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `neoterrain-${state.id}-${state.limit}deg.${fmt}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  $("downloadStatus").textContent = t("Prepared ", "파일 준비 완료 · ") + a.download;
});
const resize = new ResizeObserver(paint);
resize.observe(graph);
resize.observe(raster);

// Keep the main map and the selected A–B section intact while orbiting.
let model;
const landform = $("landform");
const setDrape = (mode) => {
  model?.setMode(mode);
  for (const b of document.querySelectorAll("[data-layer]"))
    b.setAttribute("aria-pressed", Number(b.dataset.layer) === mode);
  $("split3").hidden = mode !== 1;
};
let meshRequest = 0;
function busyMesh(busy) {
  landform.setAttribute("aria-busy", String(busy));
  $("meshProgress").hidden = !busy;
  $("gain").disabled = busy;
}
function unavailable() {
  busyMesh(false);
  $("no3d").hidden = false;
  landform.classList.add("flat");
  $("gain").disabled = true;
}
function showRelief() {
  setParam("view", "3d");
  $("landformTitle").textContent = text(places[state.id].name) + " · " + t("3D terrain", "3D 지형");
  $("no3d").hidden = true;
  landform.classList.remove("flat");
  $("gain").disabled = false;
  $("gain").value = "3";
  $("cut").value = "50";
  busyMesh(true);
  landform.showModal();
  if (state.scene) startMesh();
}
function startMesh() {
  const serial = ++meshRequest;
  // Present the place name and the close button before the driver compiles
  // shaders. A slow or closed scene must never reopen another dialog.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (!landform.open || serial !== meshRequest || !state.scene) return;
      try {
        model = relief($("mesh"), state.scene, state.layers, unavailable);
        setDrape(1);
        requestAnimationFrame(() => {
          if (landform.open && serial === meshRequest && !landform.classList.contains("flat"))
            busyMesh(false);
        });
      } catch {
        unavailable();
      }
    }),
  );
}
action("relief", showRelief);
landform.addEventListener("close", () => {
  meshRequest++;
  busyMesh(false);
  model?.dispose();
  model = null;
  const url = new URL(location.href);
  url.searchParams.delete("view");
  history.replaceState(null, "", url);
});
for (const button of document.querySelectorAll("[data-layer]"))
  button.onclick = () => setDrape(Number(button.dataset.layer));
$("gain").onchange = (e) => model?.setGain(Number(e.target.value));
$("cut").oninput = (e) => model?.setSplit(Number(e.target.value) / 100);
action("turnBack", () => model?.reset());
action("magnify", () => model?.magnify(1.23));
action("reduce", () => model?.magnify(1 / 1.23));

localize();
// Opening a deep link should be immediate, even if the raster is still in flight.
if (params.get("view") === "3d") showRelief();
load(state.id);
document.fonts.ready.then(paint);
