const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Drive the same UI event handlers as the map, with no CDN, imagery or API.
function loadMap(saved = null, locale = "ko-KR", search = "", previous = null) {
  const storage = new Map([["neoterrain_sam_api", saved], ["neoterrain_language", previous]]);
  const controls = new Map();
  const polygons = [];
  let download;
  function control(id) {
    if (!controls.has(id)) controls.set(id, {
      checked: true, value: "", dataset: {}, classList: { toggle() {} }, setAttribute() {},
      addEventListener(type, fn) { this[type] = fn; }
    });
    return controls.get(id);
  }
  const map = {
    setView() { return this; }, getZoom: () => 16, getCenter: () => ({lat: 0, lng: 0}),
    on(type, fn) { this[type] = fn; }
  };
  const L = {
    map: () => map,
    control: { zoom: () => ({ addTo() {} }) },
    tileLayer: () => ({ addTo() {} }),
    layerGroup: () => ({ addTo() { return this; }, clearLayers() { polygons.length = 0; } }),
    rectangle: () => ({ addTo() {} }),
    latLngBounds: ([south, west], [north, east]) => ({
      getSouth: () => south, getNorth: () => north, getEast: () => east, getWest: () => west,
      getCenter: () => ({ lat: (north + south) / 2, lng: (east + west) / 2 })
    }),
    polygon: (_, options) => ({
      addTo() { polygons.push(this); return this; },
      on(type, fn) { this[type] = fn; },
      getBounds: () => ({ getCenter: () => ({}) }),
      options
    }),
    DomEvent: { stopPropagation() {} },
    marker: () => ({ addTo() {} }), divIcon() {}
  };
  const document = {
    documentElement: {},
    getElementById: control, querySelectorAll: () => [], addEventListener() {},
    createElement: () => ({ click() {} })
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/app.js"), "utf8"), {
    L, document, navigator: {language: locale},
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    window: { setTimeout() {}, clearTimeout() {}, location: { href: "https://example.invalid/" + search },
              history: {replaceState() {}} },
    Blob, Headers, URL: class extends URL {
      static createObjectURL(blob) { download = blob; }
      static revokeObjectURL() {}
    },
    // Simulate the server response format. No request leaves the process.
    fetch: async (url, opts) => ({
      ok: true, url, json: async () => ({
        meta: { bbox: JSON.parse(opts.body).bbox, grid: { n: 2 } },
        cells: [{ i: 0, j: 0, water: true, confidence: 0.8 }]
      })
    })
  });
  return { control, map, polygons, document, storage, read: async () => JSON.parse(await download.text()) };
}

test("inspection keeps the demo exportable and a new area clears it", () => {
  const { control, map, polygons } = loadMap();
  map.click({ latlng: { lat: 0, lng: 0 } });
  control("demoAnalysisBtn").click();
  const count = polygons.length;
  assert.ok(count > 0);
  assert.equal(polygons[0].options.bubblingMouseEvents, false);
  let reachedDocument = true;
  const originalEvent = {stopPropagation() { reachedDocument = false; }};
  polygons[0].click({originalEvent});
  assert.equal(reachedDocument, false, "the document click listener would close Details");
  assert.equal(polygons.length, count);
  assert.match(control("featureDetail").innerHTML, /합성 데모/);
  assert.equal(control("exportGeoJsonBtn").disabled, false);
  map.click({ latlng: { lat: 0.5, lng: 0.5 } });
  assert.equal(control("exportGeoJsonBtn").disabled, true);
});

test("both downloads identify every example as synthetic", async () => {
  const { control, map, read } = loadMap();
  map.click({ latlng: { lat: 0, lng: 0 } });
  control("demoAnalysisBtn").click();
  control("exportGeoJsonBtn").click();
  const geo = await read();
  control("exportJsonBtn").click();
  const analysis = await read();
  assert.equal(geo.metadata.source, "synthetic_demo");
  assert.ok(geo.features.length > 0);
  assert.deepEqual(analysis.geojson.features, geo.features);
  for (const f of geo.features) {
    assert.deepEqual(f.properties.source, ["synthetic_demo"]);
    const ring = f.geometry.coordinates[0];
    assert.deepEqual(ring[0], ring.at(-1));
  }
  for (const f of analysis.features) assert.deepEqual(f.source, ["synthetic_demo"]);
});

test("a fresh browser has no inference endpoint", async () => {
  const { control, map } = loadMap();
  assert.equal(control("samApiUrl").value, "");
  map.click({ latlng: { lat: 0, lng: 0 } });
  await control("runAnalysisBtn").click();
  assert.match(control("toast").textContent, /서버 주소/);
});

test("a saved retired tunnel is ignored without removing an explicit endpoint", () => {
  assert.equal(loadMap("https://arg-founder-production-attended.trycloudflare.com/sam/roi").control("samApiUrl").value, "");
  const chosen = "http://127.0.0.1:8787/sam/roi";
  assert.equal(loadMap(chosen).control("samApiUrl").value, chosen);
});

test("a server-shaped fixture keeps its source until the user switches to the demo", async () => {
  const { control, map, read } = loadMap("https://example.invalid/sam/roi");
  map.click({ latlng: { lat: 0, lng: 0 } });
  await control("runAnalysisBtn").click();
  control("exportGeoJsonBtn").click();
  const server = await read();
  assert.equal(server.metadata.source, "sam3_1_segmentation");
  assert.equal(server.features.length, 1);
  assert.deepEqual(server.features[0].properties.source, ["sam3_1_segmentation"]);
  control("demoAnalysisBtn").click();
  control("exportGeoJsonBtn").click();
  assert.equal((await read()).metadata.source, "synthetic_demo");
});

test("the English quick demo needs no selected area and survives a language switch", async () => {
  const { control, polygons, document, storage, read } = loadMap(null, "en-AU");
  assert.equal(document.documentElement.lang, "en");
  control("quickDemo").click();
  assert.ok(polygons.length > 0);
  const count = polygons.length;
  assert.match(control("featureDetail").innerHTML, /Synthetic demo/);
  control("exportGeoJsonBtn").click();
  const before = await read();
  assert.deepEqual(before.features[0].properties.source, ["synthetic_demo"]);
  assert.equal(before.features[0].properties.label, "Water");
  control("languageToggle").click();
  assert.equal(document.documentElement.lang, "ko");
  assert.equal(storage.get("neoterrain_language"), "ko");
  assert.equal(polygons.length, count);
  assert.match(control("featureDetail").innerHTML, /합성 데모/);
  control("exportGeoJsonBtn").click();
  const after = await read();
  assert.deepEqual(after.features.map(f => f.geometry), before.features.map(f => f.geometry));
  assert.equal(after.features[0].properties.label, "수계/물");
});

test("URL, stored preference and browser language have a stable priority", async () => {
  assert.equal(loadMap(null, "ko-KR", "?lang=en", "ko").document.documentElement.lang, "en");
  assert.equal(loadMap(null, "en-US", "?lang=unknown", "ko").document.documentElement.lang, "ko");
  const {control, map} = loadMap(null, "fr-FR");
  map.click({latlng:{lat:0, lng:0}});
  await control("runAnalysisBtn").click();
  assert.match(control("toast").textContent, /server address/i);
});
