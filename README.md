# NeoTerrainMap

[Open the map](https://vincentchoi33.github.io/neoterrain-map/) · [Map logic](src/app.js) · [Segmentation server](server/sam_roi_server.py)

NeoTerrainMap turns satellite imagery into polygons that flag potential obstacles and uncertain terrain. Select an area, inspect the reason and confidence for each polygon, then export the layer for use in another mapping or routing system.

## Try the demo

The interface is in Korean. You can explore the map and export sample polygons without running a model.

1. Click the map to select a square area of interest (AOI). The first menu also lets you draw a rectangle or use the visible map bounds.
2. Open **결과** (Results) and choose **데모 마스크** (Demo masks).
3. Click a polygon to open **판독 정보** (Details). The polygon count should stay the same. Use the second menu to filter the layer, change the colors or adjust opacity.
4. Return to **결과** and download **GeoJSON** for a GIS application or **JSON** for the selected area, the feature list and the GeoJSON collection.

Each demo feature carries `source: ["synthetic_demo"]` in both downloads. Shapes, slopes and confidence scores are examples generated in the browser. A click outside the polygons starts a new selection and clears the previous result. For model results, [connect a SAM 3.1 server](docs/inference.md).

## Reading model results

The browser groups neighboring grid cells by severity and reason, then converts each group into polygons. The first matching rule wins.

| Image evidence | Severity | Reason in the export |
| --- | --- | --- |
| Water or stream | Blocked | `water` |
| Building or built area | Blocked | `structure` |
| Trees or forest | Uncertain | `dense_vegetation` |
| At least 75% of the cell is unclassified | Uncertain | `shadow_unknown` |

An unmarked area has no matching rule. It may still contain hazards. The map does not calculate routes, vehicle clearance or travel times.

## Run the map locally

From the repository root, start a static server with Python 3.

```sh
python3 -m http.server 8140 --bind 127.0.0.1
```

Open [the local map](http://127.0.0.1:8140/). Leaflet and the Esri World Imagery basemap require internet access.

## Check the demo offline

With Node.js 22 or newer, run the following from the repository root.

```sh
node --test tests/demo.test.cjs
```

Five checks cover selection, downloads, stored server settings and a simulated server response. They require no package install, imagery or model. Use the browser steps above to check real Leaflet interactions.

## Scope and imagery

Planned extensions include slope and drainage estimates from elevation data, GeoTIFF, COG and PMTiles exports, and support for user-supplied orthophotos.

The basemap uses Esri World Imagery. Review the imagery provider's terms before storing, processing or redistributing imagery, especially for commercial use or large-scale model inference.
