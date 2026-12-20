# Peak 9 buildings, lifts and site model

The 700 × 700 m window intersects 213 polygons from [Summit County Government, Colorado — Building Footprints 2026](https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/Building_Footprints_2026/FeatureServer/0), retrieved 2026-12-19 Mountain time. These are mapped plan outlines, not construction drawings, architectural parts, measured wall locations or a survey of current conditions.

## From outlines to the 3D scene

The local scene contains **208 building features**, comprising 329 roof groups and 17,597 roof triangles. Features are keyed by county ID; one hotel complex can span several IDs. The five remaining outlines are the Quicksilver terminal and operator cabin (15616 and 3238, modeled separately) and three that did not yield a usable roof after clipping and filtering (3249, 6626 and 10525).

- `rebuild.py` registers each outline to [2016 USGS 3DEP LiDAR](https://planetarycomputer.microsoft.com/dataset/3dep-lidar-copc), clips it to the plot and estimates ground elevation. The height in the inspector is the 96th percentile of non-noise first returns more than 1.9 m above ground and below 46 m. It is not the maximum ridge height. The fitting code uses the underlying returns, not the smaller sample of 977,544 points shipped for visualization.
- For 22 features the model uses site-specific fitted volumes, including the Village, The Maggie and Main Street Station. The remaining roofs use flat planes, fitted ridges, height breaks or triangulated surfaces. The browser builds textured walls from matching perimeter rings, grounds their bases in the terrain and adds physical balcony decks, railings, parapets and other detailing. The separate clock tower, dormers and stepped volumes are interpretations of the returns and photographs.
- `roof-rgb.webp` samples [NAIP, August 31, 2023](https://planetarycomputer.microsoft.com/dataset/naip). A height-dependent offset compensates for apparent roof displacement. The process rejects vegetation, fills uncertain edges and reduces deep cast shadows. Some roof materials use explicit tints. The four `ground-*.webp` layers suppress displaced roof pixels and add contact shading **only for display** with buildings and a seasonal fusion. Swipe compare, single-pass imagery and the season matrix retain the original processed rasters.
- `facades.py` generates an original 16-row texture atlas in sRGB. Wall palettes, glazing, trim, awnings and balcony patterns use [exterior photo references](REFERENCES.md) where available and regional material families elsewhere. They are estimates, not photogrammetry. The winter shader adds roof snow independently of the wall finish. No reference photographs are packaged as wall textures.
- The 0.5 m canopy model produced 3,978 candidate crowns. A 1.15 m buffer around modeled roofs and the two separate lift outlines, plus two pool masks, rejects 469 detections; 3,509 remain at the default 3 m minimum. `trees.json` retains the candidates and `blocks.json` stores excluded IDs. A related 0.5 m building mask in `cover.bin` filters plant-density voxels and refines displayed point classes, without rewriting the raw returns.

## Lift and landscape detail

The seven local lift features are Quicksilver SuperChair, Camelback Platter and five learning carpets. [Mapped lift paths](../raw/README.md) are clipped to the plot. The lower terminal, support towers, cable clearances and attendant booth use aerial and LiDAR evidence, with [Quicksilver photographs](https://liftblog.com/quicksilver-super6-breckenridge-co/) and [views of the base](https://mtntownmagazine.com/peak-9-breckenridge-apres-ski-trail/) for appearance. Chairs, handles, rollers, covers and cables are illustrative; the models do not report operating status.

The parking rows, plaza paving, pools and Maggie Pond shoreline follow the aerial image. Vehicles, benches, lighting, winter ice and snow are representative, not independent observations or occupancy estimates. Use a seasonal fusion and enable draped terrain for these details.

Outside the plot, `horizon.py` stitches the local boundary to [3DEP terrain](https://planetarycomputer.microsoft.com/api/stac/v1/collections/3dep-seamless) and uses NAIP and [Sentinel-2](https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a) for distant color. `neighbors.py` clips a larger county extract to the surrounding band, infers building heights and pitches, and distributes illustrative conifers over vegetated aerial pixels. This background is excluded from picking, measurements and inventory; it fades out for Overview and Top-down.

## Geometry and attributes

`footprints.geojson` uses **absolute WGS 84 / UTM zone 13N metres (EPSG:32613)**, not longitude/latitude. This projected GeoJSON dialect is for local processing, not direct use in an RFC 7946 reader. Subtract (409554, 4369686) for offsets from the southwest corner; north is positive. The northeast corner is (410254, 4370386).

- The [county spatial query](https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/Building_Footprints_2026/FeatureServer/0/query?geometry=409554%2C4369686%2C410254%2C4370386&geometryType=esriGeometryEnvelope&inSR=32613&outFields=OBJECTID&outSR=32613&f=geojson) requests geometry and OBJECTID only. No parcels, owner records, street addresses, or occupancy details are included. Only coordinate rounding to 0.001 m and sorting by ID are applied to the source geometry. The rounding is storage precision, not ground accuracy.
- All 213 Polygons are valid, distinct and free of overlapping area. There are 175 entirely within the window and 38 crossing it. Full-geometry bounds are (409412.340, 4369637.290) to (410275.278, 4370404.522). Unshifted area within the window totals 101,964 m². Preserve interior rings in six polygons and shared edges between attached structures. Clip to the window after any registration; a clipped Polygon can yield multiple parts.
- Feature `id` and `properties.OBJECTID` are the source integer identifier for this vintage. `area_m2` is plan area before clipping, `edge` identifies boundary crossings. `name`, `kind`, and `label_source` are optional annotations, not fields in the county footprint service. 57 features have a public label. Null means unassigned; a complex name may cover multiple polygons. IDs may change across county releases.

## Location labels

The `county` labels are manually selected public facility and complex aliases from [Summit County’s Address Points](https://services6.arcgis.com/dmNYNuTJZDtkcRJq/arcgis/rest/services/Address_Points/FeatureServer/0) listed in its [open data catalogue](https://data-summitcountyco.opendata.arcgis.com/api/feed/dcat-us/1.1.json). Generic business tenants and unit labels were not imported. Where multiple uses coexist, the label refers to a recognizable place, not the use of every floor or wing. The `kind` field is interpretive, not a zoning or occupancy classification.

The `resort` association for the lower QuickSilver terminal (15616) uses the [official trail map](https://www.breckenridge.com/the-mountain/about-the-mountain/trail-map.aspx), the [lift directory](https://www.breckenridge.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx), the visible terminal in [NAIP](https://planetarycomputer.microsoft.com/dataset/naip) and its position near [The Maggie Kitchen & Tap House](https://www.breckenridge.com/explore-the-resort/during-your-stay/dining/the-maggie.aspx) (1362). The adjacent small structure 3238 is separate, as is Maggie Pumphouse (15747). No resort artwork or third-party basemap imagery is included.

`venue` indicates a manually checked public venue association. Confirmations by feature ID:

- 21253 [Hotel Alpenrock](https://www.hotelalpenrock.com/), 2995 [Valdoro Mountain Lodge](https://www.hilton.com/en/hotels/qkbvagv-hilton-grand-vacations-club-valdoro-mountain-lodge-breckenridge/), 3520 [Gravity Haus Breckenridge](https://gravityhaus.com/locations/gravity-haus-breck/).
- 20607 [Marriott’s Mountain Valley Lodge](https://www.marriott.com/en-us/hotels/qkbvi-marriotts-mountain-valley-lodge-at-breckenridge/overview/), 21473 [The Residences at Main Street Station](https://www.hyatt.com/hyatt-vacation-club/en-US/bresh-the-residences-at-main-street-station), 18741 [Der Steiermark](https://www.vacasa.com/usa/Der-Steiermark-Condos-CO/).
- 922 and 5014 [Village at Breckenridge](https://www.thevillageatbreckenridge.org/), 16108 and 5147 [Water House on Main Street](https://www.vacasa.com/usa/Water-House-On-Main-Street-CO/).

## Rebuilding the scene

All client assets are checked into `web/data/site/`. To serve the site, follow the [root README](../../README.md); no Python or upstream data downloads are needed for viewing. To regenerate the site model, run the following from the repository root, retaining the checked-in forest and imagery products under `web/data/`.

The local cache under `data/` is intentionally ignored. Use Python 3 with NumPy, SciPy, Pillow, OpenCV, Shapely 2.1+, Matplotlib, scikit-image, PyProj, Rasterio, laspy with COPC/LAZ support, pystac-client and planetary-computer. The input download steps and surrounding county query require network access, and `neighbors.py` uses curl.

~~~sh
# Only if the local processing cache is missing:
mkdir -p data/img
python lidar.py
python lidar_proc.py
python imagery.py naip
python imagery.py s2
python geo/terrain.py

# Use the checked-in footprints.geojson, trees.json, terrain.bin and four
# fused_*.jpg textures. The first two commands rebuild the core model.
python geo/structures/rebuild.py
python geo/structures/facades.py
python geo/structures/horizon.py
python geo/structures/neighbors.py
~~~

`rebuild.py` needs `data/points_raw.npy`, `dtm1m.npy`, `hag.npy` and `img/naip_20230831.npy`. Its local coordinates run east and south from the northwest corner. For the viewer, local X is easting minus 409904, Z is 4370036 minus northing, and Y is elevation minus 2922 m. Roof vertices in `roofs.bin` are little-endian unsigned 16-bit triples from the northwest corner (scales 90, 400, 90); each part’s `n` is a vertex count, not a triangle count. Wall loops in `blocks.json` use centimetres relative to the scene center and vertical datum.

`horizon.py` reads the three terrain and imagery arrays in `data/atlas/` and caches a 1 m town mosaic. Run `neighbors.py` last: it needs this mosaic, `blocks.json` and the local terrain grid. Upstream catalogues and the live county service can change; a fresh download is not guaranteed to be byte-identical. The stored assets pin the displayed version.

## Checking registration

From the repository root, run `python geo/structures/footprints.py` with Python 3, curl and Shapely 2. Alternatively pass a saved county response as the first argument. The script checks the sorted source checksum before attaching reviewed labels. Changed source data must be reviewed before updating the checksum. The included file is sufficient for downstream processing without a network request.

Run `python geo/structures/alignment.py` with NumPy, OpenCV and Shapely 2 after generating local `data/points_raw.npy` and `data/hag.npy`. Outputs are `data/buildings/footprints/overlay.jpg` (unshifted county contours on the NAIP image) and `shifts.json` (per-feature and aggregate diagnostics). The input rasters and point cloud are independent of the county layer:

- [USGS 3DEP](https://planetarycomputer.microsoft.com/dataset/3dep-lidar-copc), CO Central Western 2016, LD28441599 and LD28441596. Score candidate polygon translations by signed first-return density (positive at least 2 m above ground, negative below, class 7 and extreme heights excluded).
- [USDA NAIP](https://planetarycomputer.microsoft.com/dataset/naip), 2023-08-31, co_m_3910640_ne_13_030_20230831_20240104. Score translated boundaries against smoothed Canny edges of the 2048² local crop.

Sum candidate scores over 124 fully contained polygons above 100 m², on a 0.2 m grid within ±4 m per axis. The best aggregate offsets **from the raw polygons** are (+0.6, −0.6) m for LiDAR and (+2.8, −1.0) m for NAIP, east/north respectively. These are separate optima, not cumulative shifts. For roof texture lookup from LiDAR-aligned positions the difference is approximately (+2.2, −0.4) m. No translation is baked into the GeoJSON.

These are registration estimates, not absolute error bounds. LiDAR may include trees, while roof parallax, eaves, shadow, adjoining walls, canopy, historical changes and seasonal structures can bias an individual match. Do not apply all local best fits blindly or treat them as independent accuracy measurements. The county layer does not resolve cladding, floors, current chair positions, internal roof facets or every minor lift component.

## Attribution and conditions

Credit **Summit County Government, Colorado — Building Footprints 2026 and Address Points**. The [county open-data policy](https://summitcountyco.gov/services/information_systems_gis/gis/open_data.php) links [Resolution 2017-03, sections 1–3 and Exhibit A](https://summitcountyco.gov/Documents/Services/Information%20Systems%20and%20GIS/GIS/Open%20Data/2017-03%20GIS%20Data%20and%20DATA%20License%20Fee%20Schedule%20%20%281%29.pdf?t=202405230930540), which authorizes website distribution subject to the disclaimer and separately lists fees for county aerial imagery and map products. No county aerial imagery or purchased map product is used here. The [open-data portal](https://data-summitcountyco.opendata.arcgis.com/) describes no use restrictions for its catalogue. Address Points is in that catalogue; the public [footprint service metadata](https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/Building_Footprints_2026/FeatureServer/info/iteminfo) does not specify a distinct license, and the footprint layer is not separately listed in the portal feed. Do not represent the outlines as CC0, federal public domain or covered by the separate ski-route dataset license.

Summit County GIS disclaimer, reproduced from the [county policy](https://summitcountyco.gov/services/information_systems_gis/gis/open_data.php):

> All data and information ("Products") contained herein are for informational purposes only. Although such Products are believed to be accurate at the time they were published, Summit County does not warrant that such Products are error free. Summit County provides these Products on an "as is" basis without warranties of any kind, either express or implied, including, but not limited to, warranties of title or implied warranties of merchantability or fitness for a particular purpose. Summit County shall not be liable for any direct, indirect, incidental, special or consequential damages arising out of the use of such Products, or the inability to use such Products or out of any breach of any warranty. The user acknowledges and agrees that the use of such Products is at the sole risk of the user.
