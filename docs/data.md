# Explorer data and methods

The explorer uses three small, overlapping-source windows in South Korea.
Each is a nominal 12 km square. Raw satellite tiles and model weights are not
needed to run the web page.

## Sources and attribution

**Land cover and optical bands.** © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium.

The [ESA WorldCover data page](https://esa-worldcover.org/en/data-access)
provides the [CC BY 4.0 license](https://creativecommons.org/licenses/by/4.0/),
class legend, accuracy assessment and annual composites. Source citation:
Zanaga, D. et al. (2022), [ESA WorldCover 10 m 2021 v200](https://doi.org/10.5281/zenodo.7254221).
The class labels are a remotely sensed product with classification errors.
The optical view is a 2021 annual composite, not one capture or a current feed.

**Elevation.** Mapzen Terrain Tiles, Skadi tile N37E127.
SRTM and GMTED2010 data courtesy of the U.S. Geological Survey.
See the [source inventory](https://github.com/tilezen/joerd/blob/master/docs/data-sources.md)
and [attribution and terms](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
This elevation source has a different acquisition history from WorldCover.

The redistributed scene layers are cropped and resampled. The RGB display
uses a per-channel black level, a fixed tone curve and JPEG encoding. The
two indices are computed from the unstretched source bands. The app adds
shaded relief, class colours and contour accents for display. These changes
are local to the project. Neither data provider has endorsed these results.

- [2021 RGB and near infrared](https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N37/ESA_WorldCover_10m_2021_v200_N37E127_S2RGBNIR.tif)
- [2021 land cover](https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N36E126_Map.tif)
- [Elevation grid](https://s3.amazonaws.com/elevation-tiles-prod/skadi/N37/N37E127.hgt.gz)

These original files can be large. The builder reads windows of the two
GeoTIFFs and one compressed elevation tile.

## Rebuild the samples

Run in a clean Python 3.12 environment at the repository root. The output
path must be empty. The explorer itself needs none of these packages.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install numpy==2.5.5 rasterio==1.5.2
out=$(mktemp -d)
python tools/prepare_scenes.py "$out"
diff -qr assets/scenes "$out"
```

Only the display JPEGs omit internal georeferencing. Rasterio may report
that fact when writing them. Use [scenes.json](../assets/scenes/scenes.json)
for the bounds and original hash of each packed numerical grid. A change
in a source object, GDAL or the JPEG codec may change output bytes. Local
copies can be supplied with `--rgb`, `--cover` and `--height`. Supply the
uncompressed `N37E127.hgt` for the last option.

## What the code computes

1. A local degree-to-metre approximation sets bounds around each centre.
   All output images use the same north-up rectangle in longitude and
   latitude. Widths and areas are approximate at this scale.
2. The builder samples the optical bands and elevation bilinearly, and the
   classes with nearest-neighbour sampling. Each of 400 × 400 cells keeps
   the most frequent of nine finer cover samples. A tie takes the lower code.
3. NDVI uses (near infrared − red) / (near infrared + red). NDWI uses
   (green − near infrared) / (green + near infrared). Each input is a mean
   over the nine samples. These indices are inspection aids, not label scores.
4. In the browser, the slope is the angle of the elevation gradient in
   degrees. Differences span 60 m in the interior and 30 m at the outer
   edges. The selectable threshold is strict. Water (80) and built cover
   (50) take precedence. The remaining cells are tested for slope, tree
   cover (10) and a final residual category, in that order.
5. The inspector keeps the original class, even when the slope rule wins.
   The A–B graph samples cell centres at intervals of at most 30 m along
   the line. A rectangle changes the area totals and GeoJSON bounds. It
   does not truncate the section. The export merges matching cell runs into
   non-overlapping rectangles and keeps the grid indices on each feature.
6. The optional 3D mesh uses one vertex per cell. The vertical multiplier
   affects only that mesh. Changing it never affects the original metre
   values, slope calculation, counts or exported section.

Each `.bin` contains 160,000 entries per band, ordered west to east then
north to south. The first 320,000 bytes are signed little-endian 16-bit
metres. The next 160,000 bytes are unsigned WorldCover codes. The last two
160,000-byte bands are signed 8-bit NDVI and NDWI multiplied by 100.

Neither a single pixel nor the absence of a flag establishes that a
particular vehicle can cross the ground. The explorer does not estimate
route safety, clearance, soil strength, bridge condition or trafficability.

## Interface assets

[Manrope](../assets/explorer/manrope-LICENSE.txt) and
[IBM Plex Mono](../assets/explorer/plex-LICENSE.txt) are unmodified Latin
font files from Fontsource 6.0.0, distributed under the SIL Open Font License.
[Lucide icons](../assets/explorer/lucide-LICENSE.txt) come from
`lucide-static` 0.468.0. The original Leaflet workspace still loads external
tiles and has separate [inference requirements](inference.md).
