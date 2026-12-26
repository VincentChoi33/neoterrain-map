# Ridgeline

**How does the same bump feel at two different speeds?** Ride a virtual test vehicle, change the speed or wheel path and watch all four corners respond.

[Start driving](https://vincentchoi33.github.io/neoterrain-map/?lang=en) · [Cross the bump in slow motion](https://vincentchoi33.github.io/neoterrain-map/?lang=en&course=washboard&trial=15&speed=24) · [Ground scan](https://vincentchoi33.github.io/neoterrain-map/?lang=en&camera=scan) · [한국어](https://vincentchoi33.github.io/neoterrain-map/?lang=ko)

[![An orange test vehicle approaches a striped bump on the washboard track. The live instruments show wheel travel, pitch, roll and body acceleration.](docs/ridgeline.jpg)](https://vincentchoi33.github.io/neoterrain-map/?lang=en&course=washboard&bump=1)

1. Choose **Washboard**, then **Speed test** before adding any bumps. Select **16 km/h** to see the suspension in slow motion. Repeat at **24 km/h**.
2. In the same 8 m window, the firmer damper changes peak vertical acceleration from **5.94 to 5.62 m/s²** at 16 km/h. At 24 km/h it changes the peak from **6.36 to 8.06 m/s²**. The white marks give each run without the added bump.
3. Switch to **LiDAR**. The roof sensor casts 2,912 rays against the same surface as the wheels. **Telemetry** exports the latest ground sweep as PLY and the two suspension histories as CSV.

[Model, measurements and asset credits](docs/ridgeline.md) · [Run locally](#run-and-test-locally) · [Open the satellite atlas](https://vincentchoi33.github.io/neoterrain-map/atlas.html?lang=en) · [SAM workspace](https://vincentchoi33.github.io/neoterrain-map/workspace.html?lang=en)

The 240 Hz ride model has seven degrees of freedom. The road, vehicle and scans are synthetic. The line is guided and the target speed is a user input. The experiment cannot certify a speed or a route. It runs locally in the browser, with a 2D suspension view if WebGL 2 is unavailable.

## Satellite atlas

[Explore Paldang Lake](https://vincentchoi33.github.io/neoterrain-map/atlas.html?lang=en) · [Open 3D relief](https://vincentchoi33.github.io/neoterrain-map/atlas.html?lang=en&view=3d) · [한국어](https://vincentchoi33.github.io/neoterrain-map/atlas.html?lang=ko) · [Data and methods](docs/data.md)

**How much of the landscape changes category when the slope threshold moves?**
At Paldang Lake, raising it from 18° to 30° changes the area marked as steep
from **62.73 to 8.38 km²**. The water and built-up areas stay fixed.

[![The satellite composite and the classified slope and land cover map of Paldang Lake, with an elevation section across the river.](docs/terrain-explorer.jpg)](https://vincentchoi33.github.io/neoterrain-map/atlas.html?lang=en)

### Compare two views

1. Drag the divider to compare satellite imagery with the classification.
   Move the orange slider, then select a class in **Area breakdown** to isolate it.
2. Choose **Draw section** and pick two points. Move along the elevation graph to
   locate each sample on the map. Try the same comparison in
   [Cheongpyeong](https://vincentchoi33.github.io/neoterrain-map/atlas.html?lang=en&scene=cheongpyeong)
   or [Jamsil](https://vincentchoi33.github.io/neoterrain-map/atlas.html?lang=en&scene=jamsil).
3. Choose **Select area** and drag a rectangle or pick opposite corners.
   **Export** saves the selected cells as GeoJSON or a JSON summary.
   The CSV always contains the complete A–B section.
4. Open **3D** to orbit the same elevations. Use **Height** to switch from
   the default 3× relief to true scale. The multiplier only affects the display.

[![A rotatable height mesh with the satellite image on one side and land cover and slope on the other.](docs/terrain-relief.jpg)](https://vincentchoi33.github.io/neoterrain-map/atlas.html?lang=en&view=3d)

Both screenshots use data from the ESA WorldCover project and Mapzen.
© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium.
SRTM and GMTED2010 data courtesy of the U.S. Geological Survey.
See [credits, modifications and licenses](docs/data.md).

### How the result is made

I aligned the optical, land cover and elevation sources on three 12 × 12 km
windows, then wrote the [browser calculations](src/atlas/terrain.mjs),
[linked section and map](src/atlas/draw.mjs) and [WebGL terrain renderer](src/atlas/relief.mjs).
The 2D view, the section and all exports also work without WebGL.

Each window has 160,000 cells at approximately 30 m spacing. The browser
computes the elevation gradient and applies the slope threshold. ESA WorldCover
supplies the underlying land cover classes. The app preserves each cell's
original class in the inspector. No model server, account or third-party tile
request is required for the three included sites.

| Scene at 18° | Water cells | Built-up cells | Steep cells after the first two classes |
| --- | ---: | ---: | ---: |
| Paldang Lake | 18,425 | 5,559 | 69,699 |
| Cheongpyeong | 9,821 | 5,471 | 87,736 |
| Jamsil | 14,149 | 99,718 | 6,060 |

These are counts in the supplied grids. They do not measure model accuracy
or establish where a vehicle can drive. Vegetation, buildings and the
different acquisition dates affect interpretation.

## Run and test locally

Serve the repository root with Python 3. No frontend installation is required.

```sh
python3 -m http.server 8140 --bind 127.0.0.1
```

Open [Ridgeline](http://127.0.0.1:8140/) or [the satellite atlas](http://127.0.0.1:8140/atlas.html) and leave the server running for
the browser checks. In a second terminal at the repository root, use Node.js
22+ and an isolated Python environment.

```sh
node --test tests/ride.test.mjs tests/atlas.test.mjs tests/demo.test.cjs
node tools/ride-comparison.mjs washboard
node tools/ride-response.mjs
python3 -m venv .venv
. .venv/bin/activate
python -m pip install playwright==1.58.0
python -m playwright install chromium --only-shell
python tests/browser_ride.py
python tests/browser_atlas.py
```

The ride checks include a comparison with a [closed-form vibration response](docs/ridgeline.md#frequency-response-check), spring behaviour, tyre loads, symmetry, time-step refinement, all three tracks, six replay speeds, exported CSV records and synthetic range samples. The atlas tests check cell locations, a known planar slope, all three
grid hashes, coverage of every selected cell in the exported rectangles and
the scale of the 3D mesh. Both checks above block external requests. They exercise English, Korean, touch controls, WebGL 2 and the two fallback renderers.
The [data guide](docs/data.md) describes the optional source rebuild.

## Original SAM workspace

[Open the map workspace](https://vincentchoi33.github.io/neoterrain-map/workspace.html?lang=en) · [한국어](https://vincentchoi33.github.io/neoterrain-map/workspace.html?lang=ko) · [Server setup](docs/inference.md)

The separate [Leaflet client](src/app.js) still accepts a drawn region and
connects to a [SAM server](server/sam_roi_server.py) that you configure.
Only **Run SAM** submits an analysis request. **Try demo** here generates
synthetic polygons for testing the interface. They carry the `synthetic_demo`
source in both exports. They are unrelated to the measured explorer grids.

For the workspace browser check, run `python tests/browser_demo.py` with the
same local server. This check additionally loads pinned Leaflet files from
the CDN. The normal workspace uses Esri World Imagery for display. Check
provider terms before processing or redistributing imagery.
