(function () {
  const DEFAULT_CENTER = [37.6865, 127.408];
  const METERS_PER_LAT = 111320;
  const SAM_API_STORAGE = "neoterrain_sam_api";
  const DEMO_SOURCE = "synthetic_demo";
  const MAX_SAM_GRID_N = 500;
  const TARGET_CELL_M = 10;
  const ESRI_IMAGERY =
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
  const ESRI_ATTRIBUTION =
    "Tiles &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community";

  function samEndpoint(input) {
    const value = (input || "").trim();
    if (!value) return "";
    try {
      const url = new URL(value);
      // An older build offered this temporary address as a default.
      if (url.hostname === "arg-founder-production-attended.trycloudflare.com") return "";
      return ["http:", "https:"].includes(url.protocol) ? value : "";
    } catch {
      return "";
    }
  }

  const LANGUAGE_KEY = "neoterrain_language";
  function preference(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function initialLanguage() {
    const requested = new URL(window.location.href).searchParams.get("lang");
    const saved = preference(LANGUAGE_KEY);
    return [requested, saved].find(v => v === "ko" || v === "en")
      || (navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en");
  }

  let language = initialLanguage();
  const t = (ko, en) => language === "ko" ? ko : en;

  const state = {
    mode: "inspect",
    aoi: null,
    features: [],
    selectedFeatureId: null,
    opacity: 0.62,
    useReasonColors: true,
    samApiUrl: samEndpoint(preference(SAM_API_STORAGE)),
    samStatus: "idle",
    analysisBusy: false,
    lastSamGrid: null
  };

  const el = {
    languageToggle: document.getElementById("languageToggle"),
    quickDemo: document.getElementById("quickDemo"),
    startHint: document.getElementById("startHint"),
    aoiStatus: document.getElementById("aoiStatus"),
    analysisStatus: document.getElementById("analysisStatus"),
    featureCount: document.getElementById("featureCount"),
    featureDetail: document.getElementById("featureDetail"),
    drawAoiBtn: document.getElementById("drawAoiBtn"),
    screenAoiBtn: document.getElementById("screenAoiBtn"),
    runAnalysisBtn: document.getElementById("runAnalysisBtn"),
    demoAnalysisBtn: document.getElementById("demoAnalysisBtn"),
    exportGeoJsonBtn: document.getElementById("exportGeoJsonBtn"),
    exportJsonBtn: document.getElementById("exportJsonBtn"),
    samApiUrl: document.getElementById("samApiUrl"),
    saveSamApiBtn: document.getElementById("saveSamApiBtn"),
    checkSamApiBtn: document.getElementById("checkSamApiBtn"),
    samStatus: document.getElementById("samStatus"),
    noGoToggle: document.getElementById("noGoToggle"),
    uncertainToggle: document.getElementById("uncertainToggle"),
    reasonToggle: document.getElementById("reasonToggle"),
    opacityRange: document.getElementById("opacityRange"),
    opacityValue: document.getElementById("opacityValue"),
    aoiSize: document.getElementById("aoiSize"),
    toast: document.getElementById("toast")
  };

  const map = L.map("map", {
    zoomControl: false,
    minZoom: 6,
    maxZoom: 21
  }).setView(DEFAULT_CENTER, 15);

  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.tileLayer(ESRI_IMAGERY, {
    maxZoom: 21,
    attribution: ESRI_ATTRIBUTION
  }).addTo(map);

  const aoiLayer = L.layerGroup().addTo(map);
  const maskLayer = L.layerGroup().addTo(map);

  let dragStart = null;
  let previewRect = null;
  let suppressNextClick = false;
  const menuTriggers = Array.from(document.querySelectorAll(".menu-trigger"));
  const menuPanels = Array.from(document.querySelectorAll(".menu-panel"));

  function metersPerLng(lat) {
    return METERS_PER_LAT * Math.cos((lat * Math.PI) / 180);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function sleep(ms) {
    return new Promise(resolve => window.setTimeout(resolve, ms));
  }

  function distanceMeters(a, b) {
    const radius = 6371008.8;
    const lat1 = (a.lat * Math.PI) / 180;
    const lat2 = (b.lat * Math.PI) / 180;
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLng = ((b.lng - a.lng) * Math.PI) / 180;
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 2 * radius * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }

  function boundsFromCenter(center, sizeKm) {
    const halfM = (sizeKm * 1000) / 2;
    const latPad = halfM / METERS_PER_LAT;
    const lngPad = halfM / metersPerLng(center.lat);
    return L.latLngBounds(
      [center.lat - latPad, center.lng - lngPad],
      [center.lat + latPad, center.lng + lngPad]
    );
  }

  function setAoi(bounds, source) {
    state.aoi = {
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
      source
    };
    state.features = [];
    state.selectedFeatureId = null;
    state.lastSamGrid = null;
    drawAoi();
    renderMasks();
    updateUi();
  }

  function aoiBounds() {
    if (!state.aoi) return null;
    return L.latLngBounds([state.aoi.south, state.aoi.west], [state.aoi.north, state.aoi.east]);
  }

  function drawAoi() {
    aoiLayer.clearLayers();
    const bounds = aoiBounds();
    if (!bounds) return;
    L.rectangle(bounds, {
      className: "aoi-rectangle",
      color: "#ffffff",
      weight: 2,
      opacity: 0.86,
      fill: false,
      interactive: false
    }).addTo(aoiLayer);
  }

  function setDrawMode(active) {
    state.mode = active ? "draw-aoi" : "inspect";
    map.getContainer().style.cursor = active ? "crosshair" : "";
    el.drawAoiBtn.textContent = active ? t("AOI 지정 중", "Drawing…") : t("AOI 지정", "Draw area");
    el.drawAoiBtn.classList.toggle("active", active);
  }

  function toast(message) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => {
      el.toast.hidden = true;
    }, 2600);
  }

  function setSamStatus(status, message) {
    state.samStatus = status;
    const labels = {
      idle: t("대기", "Idle"),
      saved: t("저장됨", "Saved"),
      checking: t("확인중", "Checking"),
      ready: t("연결됨", "Connected"),
      queued: "0%",
      running: "12%",
      polling: t("진행중", "Running"),
      completed: "100%",
      failed: t("실패", "Failed")
    };
    el.samStatus.textContent = message || labels[status] || status;
  }

  function setAnalysisProgress(percent) {
    const pct = clamp(Math.round(percent), 0, 100);
    setSamStatus("polling", `${pct}%`);
    el.analysisStatus.textContent = `${pct}%`;
  }

  function setBusy(active, message) {
    state.analysisBusy = active;
    el.runAnalysisBtn.disabled = active;
    el.demoAnalysisBtn.disabled = active;
    el.quickDemo.disabled = active;
    el.checkSamApiBtn.disabled = active;
    el.analysisStatus.textContent = message || (active ? t("분석중", "Running") : state.features.length ? t("완료", "Ready") : t("대기", "Idle"));
    el.runAnalysisBtn.textContent = active ? t("분석 중...", "Running…") : t("SAM 분석", "Run SAM");
  }

  function hash(seed) {
    const x = Math.sin(seed * 999.17) * 43758.5453123;
    return x - Math.floor(x);
  }

  function colorForReason(reason, severity) {
    if (severity === "uncertain") return "#76818d";
    if (!state.useReasonColors) return "#d93f3f";
    return {
      water: "#2f7fbb",
      steep_slope: "#d93f3f",
      structure: "#9b72d9",
      wet_ground: "#d88738",
      dense_vegetation: "#2f8f5a",
      shadow_unknown: "#77808c"
    }[reason] || "#d93f3f";
  }

  function reasonLabel(reason) {
    return {
      water: t("수계/물", "Water"),
      steep_slope: t("급경사", "Steep slope"),
      structure: t("구조물", "Structure"),
      wet_ground: t("습지/연약지반", "Wet or soft ground"),
      dense_vegetation: t("고밀도 식생", "Dense vegetation"),
      shadow_unknown: t("그림자/불확실", "Shadow or unknown")
    }[reason] || reason;
  }

  function polygonAround(bounds, cx, cy, rx, ry, wobble, points = 26) {
    const south = bounds.getSouth();
    const west = bounds.getWest();
    const latSpan = bounds.getNorth() - south;
    const lngSpan = bounds.getEast() - west;
    const out = [];
    for (let i = 0; i < points; i++) {
      const a = (Math.PI * 2 * i) / points;
      const n = 1 + Math.sin(i * 1.7 + cx * 9.1) * wobble + Math.cos(i * 2.3 + cy * 7.4) * wobble * 0.55;
      const x = cx + Math.cos(a) * rx * n;
      const y = cy + Math.sin(a) * ry * n;
      out.push([
        south + Math.max(0.01, Math.min(0.99, y)) * latSpan,
        west + Math.max(0.01, Math.min(0.99, x)) * lngSpan
      ]);
    }
    return out;
  }

  function bandPolygon(bounds, offset, width, angle, phase) {
    const south = bounds.getSouth();
    const west = bounds.getWest();
    const latSpan = bounds.getNorth() - south;
    const lngSpan = bounds.getEast() - west;
    const normal = [Math.cos(angle + Math.PI / 2), Math.sin(angle + Math.PI / 2)];
    const dir = [Math.cos(angle), Math.sin(angle)];
    const center = [0.5 + normal[0] * offset, 0.5 + normal[1] * offset];
    const left = [];
    const right = [];
    for (let i = -4; i <= 14; i++) {
      const t = i / 10;
      const bend = Math.sin(t * Math.PI * 2 + phase) * 0.035;
      const x = center[0] + dir[0] * (t - 0.5) + normal[0] * bend;
      const y = center[1] + dir[1] * (t - 0.5) + normal[1] * bend;
      left.push([y + normal[1] * width, x + normal[0] * width]);
      right.unshift([y - normal[1] * width, x - normal[0] * width]);
    }
    return left.concat(right).map(([y, x]) => [
      south + Math.max(0.01, Math.min(0.99, y)) * latSpan,
      west + Math.max(0.01, Math.min(0.99, x)) * lngSpan
    ]);
  }

  // Keep stable reason codes and geometry in exports when the UI language changes.
  function localizedNote(feature) {
    if (!feature.properties.note) return "";
    if (!feature.source.includes(DEMO_SOURCE)) {
      return feature.severity === "blocked"
        ? t("SAM3.1 no-go 후보", "Potential obstacle from SAM 3.1")
        : t("SAM3.1 판독 불확실 후보", "Uncertain region from SAM 3.1");
    }
    return {
      water: t("선형 수계 또는 저수면 후보", "Example channel or water surface"),
      wet_ground: t("저지대/습윤 지표 후보", "Example low or wet ground"),
      structure: t("건물/인공 구조물 후보", "Example building or structure"),
      shadow_unknown: t("그림자/구름/판독 불확실 영역", "Example shadow or cloud")
    }[feature.reason] || "";
  }

  function relabelFeatures() {
    for (const feature of state.features) {
      feature.reasonLabel = reasonLabel(feature.reason);
      if (feature.properties.note) feature.properties.note = localizedNote(feature);
    }
  }

  function featureMeta(id, reason, severity, confidence, geometry, extra = {}) {
    return {
      id,
      severity,
      reason,
      reasonLabel: reasonLabel(reason),
      confidence,
      source: extra.source || [DEMO_SOURCE],
      geometry,
      properties: extra.properties || {}
    };
  }

  function generateAnalysis() {
    const bounds = aoiBounds();
    if (!bounds) {
      toast(t("먼저 AOI를 지정하세요.", "Select an area first."));
      return;
    }

    const center = bounds.getCenter();
    const seed = Math.abs(center.lat * 91.7 + center.lng * 53.3 + bounds.getNorth() * 11.9);
    const features = [];
    let id = 1;

    const waterCount = 1 + Math.floor(hash(seed + 1) * 2);
    for (let i = 0; i < waterCount; i++) {
      const poly = bandPolygon(bounds, hash(seed + 10 + i) * 0.55 - 0.28, 0.025 + hash(seed + 13 + i) * 0.025, hash(seed + 20 + i) * Math.PI, seed + i);
      features.push(featureMeta(`ng-${id++}`, "water", "blocked", 0.82 + hash(seed + i) * 0.13, poly, {
        properties: { note: "선형 수계 또는 저수면 후보" }
      }));
    }

    const steepCount = 3 + Math.floor(hash(seed + 30) * 4);
    for (let i = 0; i < steepCount; i++) {
      const poly = polygonAround(
        bounds,
        0.12 + hash(seed + 40 + i) * 0.76,
        0.12 + hash(seed + 50 + i) * 0.76,
        0.06 + hash(seed + 60 + i) * 0.08,
        0.035 + hash(seed + 70 + i) * 0.06,
        0.18
      );
      features.push(featureMeta(`ng-${id++}`, "steep_slope", "blocked", 0.74 + hash(seed + 80 + i) * 0.18, poly, {
        properties: { slopeDeg: Math.round(28 + hash(seed + 90 + i) * 24) }
      }));
    }

    const wetCount = 2 + Math.floor(hash(seed + 100) * 3);
    for (let i = 0; i < wetCount; i++) {
      const poly = polygonAround(
        bounds,
        0.1 + hash(seed + 110 + i) * 0.8,
        0.1 + hash(seed + 120 + i) * 0.8,
        0.035 + hash(seed + 130 + i) * 0.05,
        0.035 + hash(seed + 140 + i) * 0.05,
        0.24
      );
      features.push(featureMeta(`ng-${id++}`, "wet_ground", "blocked", 0.62 + hash(seed + 150 + i) * 0.2, poly, {
        properties: { note: "저지대/습윤 지표 후보" }
      }));
    }

    const structureCount = 2 + Math.floor(hash(seed + 200) * 4);
    for (let i = 0; i < structureCount; i++) {
      const poly = polygonAround(
        bounds,
        0.1 + hash(seed + 210 + i) * 0.8,
        0.1 + hash(seed + 220 + i) * 0.8,
        0.018 + hash(seed + 230 + i) * 0.025,
        0.018 + hash(seed + 240 + i) * 0.025,
        0.06,
        8
      );
      features.push(featureMeta(`ng-${id++}`, "structure", "blocked", 0.7 + hash(seed + 250 + i) * 0.21, poly, {
        properties: { note: "건물/인공 구조물 후보" }
      }));
    }

    const uncertainCount = 3 + Math.floor(hash(seed + 300) * 3);
    for (let i = 0; i < uncertainCount; i++) {
      const poly = polygonAround(
        bounds,
        0.12 + hash(seed + 310 + i) * 0.76,
        0.12 + hash(seed + 320 + i) * 0.76,
        0.045 + hash(seed + 330 + i) * 0.055,
        0.03 + hash(seed + 340 + i) * 0.05,
        0.28
      );
      features.push(featureMeta(`ng-${id++}`, "shadow_unknown", "uncertain", 0.42 + hash(seed + 350 + i) * 0.18, poly, {
        properties: { note: "그림자/구름/판독 불확실 영역" }
      }));
    }

    state.lastSamGrid = null;
    state.features = features;
    relabelFeatures();
    state.selectedFeatureId = features[0]?.id || null;
    renderMasks();
    updateUi();
    if (features[0]) showFeatureDetail(features[0]);
    toast(t("합성 데모입니다. 수치와 도형은 예시입니다.", "Synthetic demo. Select a shape for details."));
  }

  function aoiMetrics(bounds) {
    const center = bounds.getCenter();
    const widthM = distanceMeters(
      { lat: center.lat, lng: bounds.getWest() },
      { lat: center.lat, lng: bounds.getEast() }
    );
    const heightM = distanceMeters(
      { lat: bounds.getSouth(), lng: center.lng },
      { lat: bounds.getNorth(), lng: center.lng }
    );
    const maxSideM = Math.max(widthM, heightM);
    const gridN = clamp(Math.round(maxSideM / TARGET_CELL_M), 64, MAX_SAM_GRID_N);
    const cellM = Math.max(TARGET_CELL_M, Math.round(maxSideM / gridN));
    return { center, widthM, heightM, maxSideM, gridN, cellM };
  }

  function currentSamRequestPayload() {
    const bounds = aoiBounds();
    const metrics = aoiMetrics(bounds);
    return {
      requestId: `neoterrain-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      product: "NeoTerrainMap",
      center: { lat: metrics.center.lat, lng: metrics.center.lng },
      bbox: {
        south: bounds.getSouth(),
        west: bounds.getWest(),
        north: bounds.getNorth(),
        east: bounds.getEast()
      },
      meters: {
        width: Math.round(metrics.widthM),
        height: Math.round(metrics.heightM)
      },
      grid: {
        n: metrics.gridN,
        cellM: metrics.cellM
      },
      image: {
        source: "Esri World Imagery",
        zoom: clamp(Math.round(map.getZoom()), 15, 17),
        size: 1536
      }
    };
  }

  function absoluteUrl(url, baseUrl) {
    try {
      return new URL(url, baseUrl || window.location.href).toString();
    } catch {
      return url;
    }
  }

  async function fetchSamJson(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (/ngrok/i.test(url)) headers.set("ngrok-skip-browser-warning", "true");
    const response = await fetch(url, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok && !data.statusUrl && !data.status_url) {
      throw new Error(data.message || data.error || `${t("SAM 서버", "SAM server")} ${response.status}`);
    }
    return { data, responseUrl: response.url || url };
  }

  function isSamGridPayload(data) {
    return Boolean(data?.meta?.bbox && data?.meta?.grid && Array.isArray(data?.cells));
  }

  async function resolveSamResponse(data, baseUrl) {
    if (isSamGridPayload(data)) return data;
    if (isSamGridPayload(data?.segmentation_grid)) return data.segmentation_grid;
    if (isSamGridPayload(data?.grid)) return data.grid;
    if (isSamGridPayload(data?.result?.segmentation_grid)) return data.result.segmentation_grid;

    const directResultUrl = data?.resultUrl || data?.result_url || data?.segmentationGridUrl || data?.segmentation_grid_url;
    if (directResultUrl) {
      const result = await fetchSamJson(absoluteUrl(directResultUrl, baseUrl), { cache: "no-store" });
      return resolveSamResponse(result.data, result.responseUrl);
    }

    const statusUrl = data?.statusUrl || data?.status_url || data?.pollUrl || data?.poll_url;
    if (!statusUrl) throw new Error(t("SAM 응답에 segmentation grid 또는 statusUrl이 없습니다.", "SAM returned no grid or status URL."));

    const pollUrl = absoluteUrl(statusUrl, baseUrl);
    for (let attempt = 0; attempt < 180; attempt++) {
      const pct = 18 + (1 - Math.exp(-(attempt + 1) / 18)) * 78;
      setAnalysisProgress(Math.min(96, pct));
      await sleep(2000);
      const poll = await fetchSamJson(pollUrl, { cache: "no-store" });
      const status = String(poll.data?.status || poll.data?.state || "").toLowerCase();
      if (["failed", "error", "cancelled"].includes(status)) {
        throw new Error(poll.data?.message || poll.data?.error || t("SAM 추론 실패", "SAM inference failed"));
      }
      if (["succeeded", "success", "complete", "completed", "done", "ready"].includes(status) || isSamGridPayload(poll.data)) {
        return resolveSamResponse(poll.data, poll.responseUrl);
      }
      const resultUrl = poll.data?.resultUrl || poll.data?.result_url || poll.data?.segmentationGridUrl || poll.data?.segmentation_grid_url;
      if (resultUrl) {
        const result = await fetchSamJson(absoluteUrl(resultUrl, poll.responseUrl), { cache: "no-store" });
        return resolveSamResponse(result.data, result.responseUrl);
      }
    }
    throw new Error(t("SAM 응답 대기 시간 초과", "SAM polling timed out."));
  }

  function classifySamRecord(record) {
    const cls = record.visionClass;
    if (record.water || record.stream || cls === "water" || cls === "stream") {
      return { severity: "blocked", reason: "water" };
    }
    if (record.building || record.built || cls === "built") {
      return { severity: "blocked", reason: "structure" };
    }
    if (record.forest || cls === "trees") {
      return { severity: "uncertain", reason: "dense_vegetation" };
    }
    if ((record.visionUnknownPct || 0) >= 75) {
      return { severity: "uncertain", reason: "shadow_unknown" };
    }
    return null;
  }

  function rectanglesForRecords(records, gridN) {
    const groups = new Map();
    for (const record of records) {
      const cls = classifySamRecord(record);
      if (!cls) continue;
      const key = `${cls.severity}|${cls.reason}`;
      if (!groups.has(key)) groups.set(key, new Map());
      const rows = groups.get(key);
      if (!rows.has(record.j)) rows.set(record.j, []);
      rows.get(record.j).push(record);
    }

    const rectangles = [];
    for (const [key, rows] of groups) {
      const [severity, reason] = key.split("|");
      const active = new Map();
      const orderedRows = Array.from(rows.keys()).sort((a, b) => a - b);
      for (const j of orderedRows) {
        const row = rows.get(j).sort((a, b) => a.i - b.i);
        const nextActive = new Map();
        let runStart = null;
        let previousI = null;
        let sumConfidence = 0;
        let count = 0;

        function closeRun() {
          if (runStart === null) return;
          const runEnd = previousI;
          const runKey = `${runStart}:${runEnd}`;
          const existing = active.get(runKey);
          if (existing && existing.j1 === j - 1) {
            existing.j1 = j;
            existing.confidenceSum += sumConfidence;
            existing.count += count;
            nextActive.set(runKey, existing);
          } else {
            nextActive.set(runKey, {
              severity,
              reason,
              i0: runStart,
              i1: runEnd,
              j0: j,
              j1: j,
              confidenceSum: sumConfidence,
              count
            });
          }
          runStart = null;
          previousI = null;
          sumConfidence = 0;
          count = 0;
        }

        for (const record of row) {
          if (runStart === null) runStart = record.i;
          if (previousI !== null && record.i !== previousI + 1) closeRun();
          if (runStart === null) runStart = record.i;
          previousI = record.i;
          sumConfidence += Number(record.visionConfidence || record.confidence || 0.55);
          count += 1;
        }
        closeRun();

        for (const [runKey, rect] of active) {
          if (!nextActive.has(runKey)) rectangles.push(rect);
        }
        active.clear();
        for (const [runKey, rect] of nextActive) active.set(runKey, rect);
      }
      for (const rect of active.values()) rectangles.push(rect);
    }
    return rectangles.filter(rect => rect.i0 >= 0 && rect.j0 >= 0 && rect.i1 < gridN && rect.j1 < gridN);
  }

  function rectangleToPolygon(rect, bbox, gridN) {
    const latSpan = bbox.north - bbox.south;
    const lngSpan = bbox.east - bbox.west;
    const west = bbox.west + (rect.i0 / gridN) * lngSpan;
    const east = bbox.west + ((rect.i1 + 1) / gridN) * lngSpan;
    const north = bbox.north - (rect.j0 / gridN) * latSpan;
    const south = bbox.north - ((rect.j1 + 1) / gridN) * latSpan;
    return [
      [north, west],
      [north, east],
      [south, east],
      [south, west]
    ];
  }

  function featuresFromSamGrid(grid) {
    const bbox = grid.meta.bbox;
    const gridN = Number(grid.meta.grid?.n || 500);
    const rectangles = rectanglesForRecords(grid.cells || [], gridN);
    return rectangles.map((rect, index) => featureMeta(
      `sam-${index + 1}`,
      rect.reason,
      rect.severity,
      clamp(rect.confidenceSum / Math.max(1, rect.count), 0.35, 0.96),
      rectangleToPolygon(rect, bbox, gridN),
      {
        source: ["sam3_1_segmentation"],
        properties: {
          cells: rect.count,
          note: rect.severity === "blocked" ? "SAM3.1 no-go 후보" : "SAM3.1 판독 불확실 후보"
        }
      }
    ));
  }

  async function runSamAnalysis() {
    const bounds = aoiBounds();
    if (!bounds) {
      toast(t("먼저 AOI를 지정하세요.", "Select an area first."));
      return;
    }
    const apiUrl = samEndpoint(el.samApiUrl.value);
    if (!apiUrl) {
      setSamStatus("failed", t("서버 없음", "No server"));
      toast(t("SAM 서버 주소를 입력하세요.", "Enter a SAM server address in the SAM3.1 menu."));
      return;
    }

    setBusy(true, "0%");
    setSamStatus("queued", "0%");
    try {
      const payload = currentSamRequestPayload();
      const { data, responseUrl } = await fetchSamJson(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      setSamStatus("running", "12%");
      el.analysisStatus.textContent = "12%";
      const grid = await resolveSamResponse(data, responseUrl);
      const features = featuresFromSamGrid(grid);
      state.lastSamGrid = grid;
      state.features = features;
      relabelFeatures();
      state.selectedFeatureId = features[0]?.id || null;
      renderMasks();
      updateUi();
      if (features[0]) showFeatureDetail(features[0]);
      setSamStatus("completed", "100%");
      el.analysisStatus.textContent = "100%";
      toast(t(`SAM3.1 마스크 ${features.length}개를 표시했습니다.`, `Showing ${features.length} SAM masks.`));
    } catch (err) {
      console.warn("SAM analysis failed:", err);
      state.features = [];
      state.selectedFeatureId = null;
      state.lastSamGrid = null;
      renderMasks();
      updateUi();
      setSamStatus("failed");
      el.featureDetail.textContent = `${t("SAM3.1 분석 실패", "SAM analysis failed")}: ${err.message || err}`;
      toast(t("SAM3.1 분석 실패", "SAM analysis failed"));
    } finally {
      setBusy(false);
    }
  }

  async function checkSamApi() {
    const apiUrl = samEndpoint(el.samApiUrl.value);
    if (!apiUrl) {
      toast(t("SAM 서버 주소를 입력하세요.", "Enter a SAM server address in the SAM3.1 menu."));
      return;
    }
    setSamStatus("checking");
    try {
      const healthUrl = absoluteUrl("/healthz", apiUrl);
      const result = await fetchSamJson(healthUrl, { cache: "no-store" });
      if (result.data?.status !== "ok") throw new Error("healthz status is not ok");
      setSamStatus("ready");
      toast(t("SAM 서버 연결 확인됨", "SAM server connected."));
    } catch (err) {
      setSamStatus("failed");
      toast(`${t("SAM 서버 연결 실패", "Server check failed")}: ${err.message || err}`);
    }
  }

  function polygonToGeoJsonCoordinates(latLngs) {
    return [latLngs.map(([lat, lng]) => [lng, lat]).concat([[latLngs[0][1], latLngs[0][0]]])];
  }

  function toGeoJson() {
    return {
      type: "FeatureCollection",
      name: "NeoTerrainMap no-go mask",
      metadata: {
        generatedAt: new Date().toISOString(),
        aoi: state.aoi,
        source: state.features[0]?.source[0],
        note: state.features[0]?.source.includes(DEMO_SOURCE)
          ? "Synthetic demo. All polygons, slopes and confidence values are illustrative."
          : "No-go/uncertain terrain layer. Routing and vehicle passability are intentionally excluded."
      },
      features: state.features.map(feature => ({
        type: "Feature",
        id: feature.id,
        properties: {
          severity: feature.severity,
          reason: feature.reason,
          label: feature.reasonLabel,
          confidence: Number(feature.confidence.toFixed(3)),
          source: feature.source,
          ...feature.properties
        },
        geometry: {
          type: "Polygon",
          coordinates: polygonToGeoJsonCoordinates(feature.geometry)
        }
      }))
    };
  }

  function downloadJson(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function shouldShow(feature) {
    if (feature.severity === "blocked" && !el.noGoToggle.checked) return false;
    if (feature.severity === "uncertain" && !el.uncertainToggle.checked) return false;
    return true;
  }

  function renderMasks() {
    maskLayer.clearLayers();
    const visible = state.features.filter(shouldShow);
    for (const feature of visible) {
      const color = colorForReason(feature.reason, feature.severity);
      const layer = L.polygon(feature.geometry, {
        color,
        weight: feature.id === state.selectedFeatureId ? 3 : 1.4,
        opacity: feature.id === state.selectedFeatureId ? 0.95 : 0.75,
        fillColor: color,
        fillOpacity: state.opacity,
        bubblingMouseEvents: false,
        interactive: true
      }).addTo(maskLayer);
      layer.on("click", event => {
        // Leaflet bubbling and the document's dismiss handler are independent.
        event.originalEvent?.stopPropagation();
        state.selectedFeatureId = feature.id;
        showFeatureDetail(feature);
        setOpenMenu("detailMenu");
        renderMasks();
      });
      if ((visible.length <= 40 && feature.confidence >= 0.78) || feature.id === state.selectedFeatureId) {
        const center = layer.getBounds().getCenter();
        L.marker(center, {
          icon: L.divIcon({
            className: "mask-label",
            iconSize: null,
            html: feature.source.includes(DEMO_SOURCE)
              ? `<span>${t("예시", "Demo")} · ${feature.reasonLabel}</span>`
              : `<span>${feature.severity === "blocked" ? t("장애물", "Obstacle") : t("불확실", "Uncertain")} ${Math.round(feature.confidence * 100)}%</span>`
          }),
          interactive: false
        }).addTo(maskLayer);
      }
    }
  }

  function showFeatureDetail(feature) {
    const props = feature.properties || {};
    const demo = feature.source.includes(DEMO_SOURCE);
    el.featureDetail.innerHTML = `
      <h3>${feature.severity === "blocked" ? t("못 가는 영역", "Potential obstacle") : t("불확실 영역", "Uncertain area")}</h3>
      <dl>
        <dt>${t("근거", "Reason")}</dt><dd>${feature.reasonLabel}</dd>
        <dt>${demo ? t("예시 점수", "Sample score") : t("신뢰도", "Confidence")}</dt><dd>${Math.round(feature.confidence * 100)}%</dd>
        <dt>${t("출처", "Source")}</dt><dd>${demo ? t("합성 데모", "Synthetic demo") : feature.source.join(", ")}</dd>
        ${props.slopeDeg ? `<dt>${demo ? t("예시 경사", "Sample slope") : t("추정 경사", "Est. slope")}</dt><dd>${props.slopeDeg}°</dd>` : ""}
        ${props.note ? `<dt>${t("메모", "Note")}</dt><dd>${props.note}</dd>` : ""}
      </dl>
    `;
  }

  function updateUi() {
    const bounds = aoiBounds();
    el.startHint.hidden = Boolean(bounds);
    el.aoiStatus.textContent = bounds ? t("지정됨", "Selected") : t("미지정", "Select area");
    if (!state.analysisBusy) {
      el.analysisStatus.textContent = state.features[0]?.source.includes(DEMO_SOURCE)
        ? t("합성 데모", "Synthetic demo") : state.features.length ? t("완료", "Ready") : t("대기", "Idle");
    }
    const count = state.features.length;
    el.featureCount.textContent = t(`${count}개`, `${count} ${count === 1 ? "shape" : "shapes"}`);
    el.exportGeoJsonBtn.disabled = state.features.length === 0;
    el.exportJsonBtn.disabled = state.features.length === 0;
    if (!state.features.length) {
      el.featureDetail.textContent = bounds
        ? t("분석 실행을 누르면 SAM3.1 no-go/uncertain 마스크가 생성됩니다.", "Choose Try demo for sample masks or run SAM with your own server.")
        : t("AOI를 지정하고 분석을 실행하세요. 마스크를 클릭하면 근거와 신뢰도가 표시됩니다.", "Choose Try demo or select an area. Select a shape for details.");
    }
  }

  function finishDragAoi(endLatLng) {
    if (!dragStart) return;
    const bounds = L.latLngBounds(dragStart, endLatLng);
    dragStart = null;
    if (previewRect) {
      previewRect.remove();
      previewRect = null;
    }
    setDrawMode(false);
    suppressNextClick = true;
    window.setTimeout(() => {
      suppressNextClick = false;
    }, 0);
    if (bounds.getNorth() === bounds.getSouth() || bounds.getEast() === bounds.getWest()) return;
    setAoi(bounds, "draw");
    toast(t("AOI가 지정됐습니다.", "Area selected."));
  }

  function setOpenMenu(panelId) {
    for (const panel of menuPanels) {
      panel.classList.toggle("open", panel.id === panelId);
    }
    for (const trigger of menuTriggers) {
      const active = trigger.dataset.menu === panelId;
      trigger.classList.toggle("active", active);
      trigger.setAttribute("aria-expanded", String(active));
    }
  }

  menuTriggers.forEach(trigger => {
    trigger.setAttribute("aria-expanded", "false");
    trigger.addEventListener("click", event => {
      event.stopPropagation();
      const panel = document.getElementById(trigger.dataset.menu);
      setOpenMenu(panel?.classList.contains("open") ? "" : trigger.dataset.menu);
    });
  });

  menuPanels.forEach(panel => {
    panel.addEventListener("click", event => event.stopPropagation());
  });

  document.addEventListener("click", () => setOpenMenu(""));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") setOpenMenu("");
  });

  map.on("mousedown", event => {
    if (state.mode !== "draw-aoi") return;
    dragStart = event.latlng;
    map.dragging.disable();
  });

  map.on("mousemove", event => {
    if (!dragStart) return;
    const bounds = L.latLngBounds(dragStart, event.latlng);
    if (!previewRect) {
      previewRect = L.rectangle(bounds, {
        color: "#ffffff",
        weight: 2,
        dashArray: "8 6",
        fillColor: "#ffffff",
        fillOpacity: 0.08
      }).addTo(map);
    } else {
      previewRect.setBounds(bounds);
    }
  });

  map.on("mouseup", event => {
    if (!dragStart) return;
    map.dragging.enable();
    finishDragAoi(event.latlng);
  });

  el.drawAoiBtn.addEventListener("click", () => {
    setDrawMode(state.mode !== "draw-aoi");
    if (state.mode === "draw-aoi") toast(t("지도에서 드래그해서 AOI를 지정하세요.", "Drag on the map to select your area."));
  });

  el.screenAoiBtn.addEventListener("click", () => {
    setAoi(map.getBounds(), "screen");
    toast(t("현재 화면을 AOI로 지정했습니다.", "Map view selected."));
  });

  map.on("click", event => {
    if (suppressNextClick) return;
    if (state.mode !== "draw-aoi") {
      const size = Number(el.aoiSize.value || 2);
      setAoi(boundsFromCenter(event.latlng, size), "click");
      toast(t(`${size}km AOI가 지정됐습니다.`, `Selected a ${size} km square.`));
    }
  });

  function renderLanguage() {
    document.documentElement.lang = language;
    for (const link of document.querySelectorAll(".brand a")) link.href = "./?lang=" + language;
    for (const [selector, label] of [
      [".leaflet-control-zoom-in", t("확대", "Zoom in")],
      [".leaflet-control-zoom-out", t("축소", "Zoom out")]
    ]) {
      for (const button of document.querySelectorAll(selector)) {
        button.title = label;
        button.setAttribute("aria-label", label);
      }
    }
    el.languageToggle.textContent = t("EN", "한국어");
    el.languageToggle.setAttribute("aria-label", t("Switch to English", "한국어로 전환"));
    for (const node of document.querySelectorAll("[data-en]")) {
      node.dataset.ko ??= node.textContent;
      node.textContent = t(node.dataset.ko, node.dataset.en);
    }
    for (const node of document.querySelectorAll("[data-aria-en]")) {
      node.dataset.ariaKo ??= node.getAttribute("aria-label");
      node.setAttribute("aria-label", t(node.dataset.ariaKo, node.dataset.ariaEn));
    }
    if (!state.analysisBusy) {
      setSamStatus(state.samStatus);
      setBusy(false);
    } else {
      el.runAnalysisBtn.textContent = t("분석 중...", "Running…");
    }
    el.drawAoiBtn.textContent = state.mode === "draw-aoi" ? t("AOI 지정 중", "Drawing…") : t("AOI 지정", "Draw area");
    relabelFeatures();
    renderMasks();
    updateUi();
    const current = state.features.find(f => f.id === state.selectedFeatureId);
    if (current) showFeatureDetail(current);
    el.toast.hidden = true;
  }

  el.languageToggle.addEventListener("click", event => {
    event?.stopPropagation();
    language = language === "ko" ? "en" : "ko";
    try { localStorage.setItem(LANGUAGE_KEY, language); } catch { /* session only */ }
    const address = new URL(window.location.href);
    address.searchParams.set("lang", language);
    if (address.protocol !== "file:") window.history.replaceState(null, "", address);
    renderLanguage();
  });
  el.quickDemo.addEventListener("click", () => {
    if (state.analysisBusy) return;
    if (state.mode === "draw-aoi") setDrawMode(false);
    // Show both types when starting a fresh example after filtering a prior run.
    el.noGoToggle.checked = true;
    el.uncertainToggle.checked = true;
    if (!state.aoi) {
      setAoi(boundsFromCenter(map.getCenter(), Number(el.aoiSize.value || 2)), "demo");
    }
    generateAnalysis();
    // Keep the full example on screen below the controls, also on phones.
    if (map.fitBounds) {
      const top = document.querySelector(".topbar").getBoundingClientRect().bottom;
      map.fitBounds(aoiBounds(), { paddingTopLeft: [18, top + 16], paddingBottomRight: [18, 44], animate: false });
    }
  });

  el.samApiUrl.value = state.samApiUrl;
  setSamStatus("idle");

  el.runAnalysisBtn.addEventListener("click", runSamAnalysis);
  el.demoAnalysisBtn.addEventListener("click", generateAnalysis);
  el.saveSamApiBtn.addEventListener("click", () => {
    const url = samEndpoint(el.samApiUrl.value);
    if (el.samApiUrl.value.trim() && !url) {
      toast(t("직접 관리하는 HTTP 또는 HTTPS 서버 주소를 입력하세요.", "Enter an HTTP or HTTPS address for a server you control."));
      return;
    }
    state.samApiUrl = url;
    try { localStorage.setItem(SAM_API_STORAGE, state.samApiUrl); }
    catch { toast(t("이 브라우저에서는 설정을 저장할 수 없습니다.", "This browser cannot save settings.")); return; }
    setSamStatus("saved");
    toast(t("SAM 서버 주소를 저장했습니다.", "Saved the server setting."));
  });
  el.checkSamApiBtn.addEventListener("click", checkSamApi);
  el.noGoToggle.addEventListener("change", renderMasks);
  el.uncertainToggle.addEventListener("change", renderMasks);
  el.reasonToggle.addEventListener("change", event => {
    state.useReasonColors = event.target.checked;
    renderMasks();
  });
  el.opacityRange.addEventListener("input", event => {
    state.opacity = Number(event.target.value) / 100;
    el.opacityValue.textContent = `${event.target.value}%`;
    renderMasks();
  });
  el.exportGeoJsonBtn.addEventListener("click", () => downloadJson("neoterrain-nogo.geojson", toGeoJson()));
  el.exportJsonBtn.addEventListener("click", () => downloadJson("neoterrain-analysis.json", {
    aoi: state.aoi,
    features: state.features,
    geojson: toGeoJson()
  }));

  renderLanguage();
})();
