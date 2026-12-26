# Ridgeline · From a road profile to a body response

[Run the 24 km/h trial](https://vincentchoi33.github.io/neoterrain-map/?lang=en&course=washboard&trial=15&speed=24) · [See synthetic ground returns](https://vincentchoi33.github.io/neoterrain-map/?lang=en&camera=scan) · [Back to the guide](../README.md)

The same obstacle can give different answers depending on speed and damping. The **Speed test** button runs six pairs of controlled trials, each with and without the same 14 cm rounded strip. Select a row to replay that speed. The replay slows down as the wheels cross the strip and stops after the measurement window.

[![Cutaway of the suspension as the front axle crosses a 14 cm test strip on the washboard surface.](ride-suspension.jpg)](https://vincentchoi33.github.io/neoterrain-map/?lang=en&course=washboard&trial=15&speed=24)

## Reproduce the comparison

Use Node.js 22 or later from the repository root. The physics and sensor tests have no installation step.

```sh
node --test tests/ride.test.mjs
node tools/ride-comparison.mjs washboard
```

The [comparison script](../tools/ride-comparison.mjs) uses the [same trials](../src/drive/trial.mjs) as the browser. Substitute `ridge` or `ruts` for the other roads. The output includes peaks with and without the strip, plus the two RMS values with the strip. Here is the centre line at station 15 m on the washboard course. All four columns are **peak absolute vertical acceleration of the sprung body in m/s²**.

| Speed | Trail, original | Trail, strip | Firm, original | Firm, strip |
| ---: | ---: | ---: | ---: | ---: |
| 8 km/h | 1.04 | 1.84 | 0.91 | 1.62 |
| 16 km/h | 2.12 | 6.05 | 2.01 | 5.72 |
| 24 km/h | 2.43 | 6.47 | 3.34 | 8.28 |
| 32 km/h | 3.06 | 7.67 | 5.23 | 8.83 |
| 40 km/h | 3.94 | 8.97 | 5.95 | 9.76 |
| 48 km/h | 4.87 | 9.51 | 5.93 | 10.31 |

Peak response is measured from station 12 m to 20 m. The window includes the road already beneath the bump. The difference between the peaks can include a change in the instant at which the maximum occurs. It is specific to this model, line and surface.

## How to read the instruments

- **Trail** and **Firm** switch the displayed suspension. Both are integrated on the same wheel paths, even while the other one is visible. The solid curve tracks the selected damper. The graph shows four seconds of signed vertical acceleration. Its vertical scale adapts to the larger trace.
- **Body vibration** is the root mean square of vertical acceleration over the last three seconds of simulated time, or the available interval at the beginning. **Suspension travel** is signed displacement from the static length. Gold means compression, mint means extension and red means the tyre has no normal load. In **Rig**, the display rods extend above the mount plane for visibility.
- **Telemetry** exports a 20 Hz CSV for both settings. Signed loads are clipped at zero contact force. Unloaded time is accumulated in wheel-seconds, so two unloaded wheels for half a second contribute one wheel-second. Fast peaks use every 240 Hz step and may fall between CSV samples.
- **Speed test** fixes the selected line and reruns the same section from a fresh approach at each speed. A white mark on each bar gives the run without the strip. The selected line can differ from the instantaneous path of a vehicle still changing lanes. Live button presses place a strip ahead of the vehicle. The test defaults to station 15 m if no strip has been added.
- **Replay this strip** preserves the course, station, selected line, target speed and damper in a URL. The link opens a fresh constant-speed comparison. Changing speed or line during the replay returns control to the visitor.

## A guided seven-degree-of-freedom model

[The integrator](../src/drive/dynamics.mjs) advances chassis heave, pitch, roll and four wheel heights using semi-implicit Euler steps of 1/240 s. The four corners have independent tyre loads. For each suspension, the small-angle body mount height is the centre height plus the lateral arm times roll and the longitudinal arm times pitch. The spring and damper use the length and relative speed between that mount and its wheel. Progressive stops limit compression and extension. A left–right coupling acts on each axle.

| Parameter | Value |
| --- | ---: |
| Sprung mass | 1,740 kg |
| Unsprung mass per corner | 52 kg |
| Wheelbase / track | 2.74 / 1.72 m |
| Tyre stiffness / damping | 246,000 N/m / 660 N·s/m |
| Suspension stiffness | 34,200 N/m |
| Trail / Firm damping | 2,450 / 4,900 N·s/m |
| Stop engagement from static | ±118 mm |

The input is a guided line with a target speed. A bounded transition moves the line left or right. Speed changes and curvature contribute simplified pitch and roll moments. The model omits tyre slip, steering control, soil deformation, powertrain dynamics, chassis impacts and structural damage. The small-angle approximation loses accuracy on steep slopes. Parameters are illustrative. The simulator cannot establish safe speeds, comfort thresholds or real vehicle passability.

For a published example of the full-car model family, see [Applied Sciences 13, 10312 (2023)](https://www.mdpi.com/2076-3417/13/18/10312). This demo has its own parameters and implementation. It has no physical test-track calibration.

## Three surfaces and one sensor

[The terrain function](../src/drive/terrain.mjs) defines three 560 m station ranges with staggered rock steps, parallel ruts or 1.55 m corrugations. Station is the forward coordinate. The length along a curved path is slightly greater. The injected strip is a 2.4 m raised cosine, 14 cm high on its centre line. The wheels, rendered grid, test strip and [virtual sensor](../src/drive/scan.mjs) use the same height function. The satellite atlas is independent and its 30 m samples never supply wheel contacts.

[![Successive synthetic ground returns around the test vehicle.](ride-scan.jpg)](https://vincentchoi33.github.io/neoterrain-map/?lang=en&camera=scan)

The virtual roof sensor casts 104 × 28 rays over a 126° horizontal fan, from −54° to +3° vertically, out to 38 m. It includes the simulated pitch and roll. Each ray advances by 0.4 m, then refines the first detected sign change by nine bisections. Very narrow features between samples may be missed. The scan measures the ideal ground only. Trees and loose stones are scenery. The points are coloured by height relative to the road's broad longitudinal profile.

On software WebGL the viewer uses a lighter terrain mesh, directional light computed per vertex and, where available, a single-sample drawing buffer. Edges can look coarser. The numerical surface, integration frequency, ray count and export values stay the same. A settled, paused view redraws on camera, display or asset changes.

The display keeps up to fourteen fading sweeps sampled at intervals of at least 0.2 simulated seconds. **LiDAR → Telemetry → PLY** saves the latest individual sweep in metres, with x right, y up and z equal to negative station. There are no recorded sensor frames or inferred labels.

## Checks and assets

[Tests](../tests/ride.test.mjs) check static weight, decay, mirrored corner response, step refinement, deterministic full-course runs, sampled surface intersections and equality of the displayed speed-trial peaks with the replay. These are numerical and software checks.

Vehicle parts, road shapes, trees, rocks and point clouds are generated in code. The rendering assets use [Poly Haven's CC0 licence](https://polyhaven.com/license). The JPGs and HDR below are bundled locally for repeatable viewing.

- [Rocky Trail](https://polyhaven.com/a/rocky_trail) provides the road diffuse and OpenGL normal textures.
- [Rock Face](https://polyhaven.com/a/rock_face) and [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) provide verge textures.
- [Alps Field](https://polyhaven.com/a/alps_field) supplies the 1K environment map.
- [Three.js and RGBELoader](../assets/drive/three-LICENSE.txt) are from `three` 0.160.1 under MIT. The loader imports the bundled module by relative path.
- [Lucide](../assets/drive/lucide-LICENSE.txt) icons are from `lucide-static` 0.468.0. [Space Grotesk](../assets/drive/space-LICENSE.txt), [Barlow Condensed](../assets/drive/barlow-LICENSE.txt) and [IBM Plex Mono](../assets/explorer/plex-LICENSE.txt) are Latin files from Fontsource 6.0.0 under the SIL Open Font License.

The satellite scenes have [separate provenance and terms](data.md). No new repository-wide licence is granted here.
