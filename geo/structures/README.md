# Breckenridge 3D terrain, ski routes and Peak 9 survey

The scene spans Peaks 6–10, the BreckConnect corridor and the Village. The 700 × 700 m Peak 9 survey is the detailed center of a continuous landscape, not a boundary for trails or lifts. Only the local survey contributes to the building and tree inventories.

## Peak 9 survey

The 700 × 700 m window intersects 213 polygons from [Summit County Government, Colorado — Building Footprints 2026](https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/Building_Footprints_2026/FeatureServer/0), retrieved 2026-12-19 Mountain time. These are mapped plan outlines, not construction drawings, architectural parts, measured wall locations or a survey of current conditions.

## From outlines to the 3D scene

The local scene contains **208 building features**, comprising 329 roof groups and 17,597 roof triangles. Features are keyed by county ID; one hotel complex can span several IDs. The five remaining outlines are the Quicksilver terminal and operator cabin (15616 and 3238, modeled separately) and three that did not yield a usable roof after clipping and filtering (3249, 6626 and 10525).

- `rebuild.py` registers each outline to [2016 USGS 3DEP LiDAR](https://planetarycomputer.microsoft.com/dataset/3dep-lidar-copc), clips it to the plot and estimates ground elevation. The height in the inspector is the 96th percentile of non-noise first returns more than 1.9 m above ground and below 46 m. It is not the maximum ridge height. The fitting code uses the underlying returns, not the smaller sample of 977,544 points shipped for visualization.
- For 22 features the model uses site-specific fitted volumes, including the Village, The Maggie and Main Street Station. The remaining roofs use flat planes, fitted ridges, height breaks or triangulated surfaces. The browser builds textured walls from matching perimeter rings, grounds their bases in the terrain and adds physical balcony decks, railings, parapets and other detailing. The separate clock tower, dormers and stepped volumes are interpretations of the returns and photographs.
- `roof-rgb.webp` samples [NAIP, August 31, 2023](https://planetarycomputer.microsoft.com/dataset/naip). A height-dependent offset compensates for apparent roof displacement. The process rejects vegetation, fills uncertain edges and reduces deep cast shadows. Some roof materials use explicit tints. The four `ground-*.webp` layers suppress displaced roof pixels and add contact shading **only for display** with buildings and a seasonal fusion. Swipe compare, single-pass imagery and the season matrix retain the original processed rasters.
- `facades.py` generates an original 16-row texture atlas in sRGB. Wall palettes, glazing, trim, awnings and balcony patterns use [exterior photo references](REFERENCES.md) where available and regional material families elsewhere. They are estimates, not photogrammetry. The winter shader adds roof snow independently of the wall finish. No reference photographs are packaged as wall textures.
- The 0.5 m canopy model produced 3,978 candidate crowns. A 1.15 m buffer around modeled roofs and the two separate lift outlines, plus two pool masks, rejects 469 detections; 3,509 remain at the default 3 m minimum. `trees.json` retains the candidates and `blocks.json` stores excluded IDs. A related 0.5 m building mask in `cover.bin` filters plant-density voxels and refines displayed point classes, without rewriting the raw returns.

## Ski routes and lift models

`geo/routes.py` joins the saved [Breckenridge directory](https://www.breckenridge.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx) to the [mapped paths and areas](../raw/README.md) from [OpenSkiData](https://www.openskidata.org/). The directory supplies names, peak groups, ratings and lift types. The scene uses the same `web/resort/routes.json` as the ski map. It has **229 mapped entries**:

- 191 of 199 trails and parks: 171 with lines and 20 with only an area outline. Beyond Bowl has both a line and an outline and counts once.
- 34 of 35 lifts: 19 chairlifts, one gondola, three platters, one T-bar and 10 learning conveyors. The two connected sections of Peak 8 SuperConnect form one lift. Camelback Carpet has no matched path; it is distinct from the mapped Camelback Platter.
- Four named supplemental hikes. These are not ski runs. Eight trails or parks, Camelback Carpet and 27 gates remain directory entries without drawn geometry.

`web/mountain.js` samples each path against the same terrain used for rendering. `web/network.js` projects those samples, tests terrain occlusion and keeps disconnected branches separate. Polygons are not converted to invented centerlines. The `extra` flag identifies entries with geometry selected spatially outside the source's automatic resort grouping. Neither a name match nor a visible corridor establishes access, patrol coverage, connectivity or safety. This is historical context, not navigation or a live status feed. Consult the [official trail map](https://www.breckenridge.com/the-mountain/about-the-mountain/trail-map.aspx), current resort guidance and posted signs.

`web/lifts.js` models all 34 mapped facilities, including the full Quicksilver SuperChair line beyond the survey. It preserves mapped bends and intermediate sections, including the [BreckConnect Gondola](https://liftblog.com/breckconnect-gondola-breckenridge-co/) and [Peak 8 SuperConnect](https://liftblog.com/peak-8-superconnect-breckenridge-co/). The Quicksilver lower terminal, support towers, cable clearances and attendant booth use aerial and LiDAR evidence, with [Quicksilver photographs](https://liftblog.com/quicksilver-super6-breckenridge-co/) and [views of the base](https://mtntownmagazine.com/peak-9-breckenridge-apres-ski-trail/) for appearance. Elsewhere, tower spacing, cable heights and sag are estimated from the mapped alignment and terrain. Station shells, chairs, gondola cabins, handles, rollers and covers are illustrative, not an engineering survey. At wide zoom the renderer omits distant small carriers, not the lift line. Village Carpets A and B show low covers outside winter; this does not imply an operating schedule.

The parking rows, plaza paving, pools and Maggie Pond shoreline follow the aerial image. Vehicles, benches, lighting, winter ice and snow are representative, not independent observations or occupancy estimates. Use a seasonal fusion and enable draped terrain for these details.

## Continuous terrain and seasonal imagery

The local 351 × 351 terrain grid has 2 m spacing and comes from the LiDAR ground model. `geo/structures/range.py` and `web/horizon.js` connect every boundary vertex to rings of [USGS 3DEP seamless elevation data](https://planetarycomputer.microsoft.com/api/stac/v1/collections/3dep-seamless). The survey and outer terrain share one coordinate frame. Beyond the town, mesh spacing is about 19–20 m over the runs and increases toward the edges of the 16.38 km mosaic. The source DEM has 10 m ground sampling; resampling it onto the 4 m atlas grid does not add survey detail.

The browser uses the local `groundAt` inside the plot and interpolates the rendered triangles outside it. `heightAt(x,z)` returns metres above the 2922 m datum before vertical exaggeration. Routes, lift bases and the illustrative forest use this common surface, not the route file's source elevations as cable heights. With draped terrain enabled the mountain remains visible in wide and top-down views. Only the far mosaic perimeter blends into the sky.

- Summer uses [2023 USDA NAIP](https://planetarycomputer.microsoft.com/dataset/naip), with a 1 m town crop blended into the 4 m regional mosaic. The outer terrain uses this snow-free image in spring and fall, too. The local survey retains its four seasonal fusions.
- Winter combines NAIP detail with the cloud- and shadow-screened median of six [Copernicus Sentinel-2 L2A](https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a) scenes: February 10, 2023; February 5 and December 6, 2024; February 19, 2025; January 15 and February 4, 2026. The renderer adds relief lighting and distance shading. This composite is not a measurement of current snow cover or depth.

## Surrounding buildings and forest

`neighbors.py` uses [Summit County footprints, geometry and OBJECTID only](https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/Building_Footprints_2026/FeatureServer/0/query?geometry=409104%2C4369236%2C410704%2C4370836&geometryType=esriGeometryEnvelope&inSR=32613&outFields=OBJECTID&outSR=32613&f=geojson). It clips out the survey and models the square band from 350 to 800 m along the local axes. Heights, building wings and roof pitch are inferred, with roof color sampled from NAIP. Near-infrared and visible imagery guide the placement of representative conifers. These surroundings are not selectable survey objects.

`alpine.py` extends the forest beyond town. It uses red, green, blue and near-infrared values and neighborhood support from NAIP, winter brightness from Sentinel-2 and 3DEP elevation to find likely forest patches. It thins candidates near timberline, excludes mapped line corridors and lift endpoints, and checks overlap with the surrounding roofs and trees. It does not assume an entire bowl or glade polygon is treeless. A fixed random seed determines placement and illustrative heights. `web/alpine.js` grounds the stands on the mesh and reduces detail with distance. Neither forest layer adds detections to the 3,509 local crowns or changes plant-density measurements.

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

To view the site, follow the [root README](../../README.md). The static viewer uses the packaged assets under `web/data/` and `web/resort/`; no Python or new source-data downloads are required. For regeneration, run the following from the repository root. Retain the checked-in `geo/structures/footprints.geojson`, `geo/raw/*.geojson`, `geo/official/breckenridge.json`, `web/resort/projection.json`, `web/data/trees.json`, `web/data/terrain.bin` and four `web/data/tex/fused_*.jpg` images.

The intermediate `data/` cache is intentionally ignored. Use Python 3 with NumPy, SciPy, Pillow and OpenCV with WebP support, Shapely 2.1+, Matplotlib and pyproj. Rebuilding the upstream caches also requires scikit-image, Rasterio, laspy with COPC/LAZ and HTTP support, pystac-client and planetary-computer. Cache downloads and the live county query require network access. `neighbors.py` uses curl even when the imagery is cached.

~~~sh
# Only for missing source caches. The Sentinel-2 index precedes the atlas.
mkdir -p data/img
python lidar.py
python lidar_proc.py
python imagery.py naip
python imagery.py s2
python geo/terrain.py

# Rebuild the directory, local geometry and wall textures.
python geo/routes.py
python geo/structures/rebuild.py
python geo/structures/facades.py

# Build terrain and town imagery before the perimeter, then the forest.
python geo/structures/range.py
python geo/structures/neighbors.py
python geo/structures/alpine.py
~~~

`rebuild.py` needs `data/points_raw.npy`, `dtm1m.npy`, `hag.npy` and `img/naip_20230831.npy`. Its local coordinates run east and south from the northwest corner. For the viewer, local X is easting minus 409904, Z is 4370036 minus northing, and Y is elevation minus 2922 m. Roof vertices in `roofs.bin` are little-endian unsigned 16-bit triples from the northwest corner (scales 90, 400, 90); each part’s `n` is a vertex count, not a triangle count. Wall loops in `blocks.json` use centimetres relative to the scene center and vertical datum.

The resort assets have the following dependency order:

1. `geo/terrain.py` reads `data/s2.json` when building the winter composite. It prepares `data/atlas/dem.npy`, `naip.npy` and `snow.npy`. If all three already exist, the atlas download step is unnecessary. `geo/routes.py` rebuilds `web/resort/routes.json` from the saved directory and GeoJSON without network access.
2. `range.py` reads those three arrays, imports the relief code from `geo/render_atlas.py` and downloads `data/atlas/town_1m.npy` if absent. It writes `web/data/site/ranges.bin` and the two `distance-*.webp` textures. The original `python geo/structures/horizon.py` command is an equivalent compatibility entry point; run one or the other, not both.
3. `neighbors.py` needs the cached DEM and town mosaic, `web/data/terrain.bin` and the rebuilt `web/data/site/blocks.json`. It writes `web/data/site/outskirts.bin`.
4. Run `alpine.py` last. It reads the three atlas arrays, `web/resort/routes.json` and `web/data/site/outskirts.bin`, and writes `web/data/site/alpine.bin` without a network request. Rerun it after changing the route geometry or surrounding buildings and trees.

Upstream catalogues and the live county service can change. A fresh download is not guaranteed to be byte-identical; the stored assets pin the displayed version.

## Checking registration

From the repository root, run `python geo/structures/footprints.py` with Python 3, curl and Shapely 2. Alternatively pass a saved county response as the first argument. The script checks the sorted source checksum before attaching reviewed labels. Changed source data must be reviewed before updating the checksum. The included file is sufficient for downstream processing without a network request.

Run `python geo/structures/alignment.py` with NumPy, OpenCV and Shapely 2 after generating local `data/points_raw.npy` and `data/hag.npy`. Outputs are `data/buildings/footprints/overlay.jpg` (unshifted county contours on the NAIP image) and `shifts.json` (per-feature and aggregate diagnostics). The input rasters and point cloud are independent of the county layer:

- [USGS 3DEP](https://planetarycomputer.microsoft.com/dataset/3dep-lidar-copc), CO Central Western 2016, LD28441599 and LD28441596. Score candidate polygon translations by signed first-return density (positive at least 2 m above ground, negative below, class 7 and extreme heights excluded).
- [USDA NAIP](https://planetarycomputer.microsoft.com/dataset/naip), 2023-08-31, co_m_3910640_ne_13_030_20230831_20240104. Score translated boundaries against smoothed Canny edges of the 2048² local crop.

Sum candidate scores over 124 fully contained polygons above 100 m², on a 0.2 m grid within ±4 m per axis. The best aggregate offsets **from the raw polygons** are (+0.6, −0.6) m for LiDAR and (+2.8, −1.0) m for NAIP, east/north respectively. These are separate optima, not cumulative shifts. For roof texture lookup from LiDAR-aligned positions the difference is approximately (+2.2, −0.4) m. No translation is baked into the GeoJSON.

These are registration estimates, not absolute error bounds. LiDAR may include trees, while roof parallax, eaves, shadow, adjoining walls, canopy, historical changes and seasonal structures can bias an individual match. Do not apply all local best fits blindly or treat them as independent accuracy measurements. The county layer does not resolve cladding, floors, current chair positions, internal roof facets or every minor lift component.

## Attribution and conditions

Route data: [OpenSkiData](https://www.openskidata.org/) / [OpenSkiMap.org](https://openskimap.org), [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [Skimap.org](https://skimap.org), [Who's On First](https://whosonfirst.org/docs/licenses/) and [© Mapterhorn](https://mapterhorn.com/attribution). See the [ski data notes](../raw/README.md) for source layers and limitations. Share the derived route database and the route-cleared stand file `alpine.bin` under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). This does not relicense the underlying imagery or county data.

Credit **Summit County Government, Colorado — Building Footprints 2026 and Address Points**. The [county open-data policy](https://summitcountyco.gov/services/information_systems_gis/gis/open_data.php) links [Resolution 2017-03, sections 1–3 and Exhibit A](https://summitcountyco.gov/Documents/Services/Information%20Systems%20and%20GIS/GIS/Open%20Data/2017-03%20GIS%20Data%20and%20DATA%20License%20Fee%20Schedule%20%20%281%29.pdf?t=202405230930540), which authorizes website distribution subject to the disclaimer and separately lists fees for county aerial imagery and map products. No county aerial imagery or purchased map product is used here. The [open-data portal](https://data-summitcountyco.opendata.arcgis.com/) describes no use restrictions for its catalogue. Address Points is in that catalogue; the public [footprint service metadata](https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/Building_Footprints_2026/FeatureServer/info/iteminfo) does not specify a distinct license, and the footprint layer is not separately listed in the portal feed. Do not represent the outlines as CC0, federal public domain or covered by the separate ski-route dataset license.

Summit County GIS disclaimer, reproduced from the [county policy](https://summitcountyco.gov/services/information_systems_gis/gis/open_data.php):

> All data and information ("Products") contained herein are for informational purposes only. Although such Products are believed to be accurate at the time they were published, Summit County does not warrant that such Products are error free. Summit County provides these Products on an "as is" basis without warranties of any kind, either express or implied, including, but not limited to, warranties of title or implied warranties of merchantability or fitness for a particular purpose. Summit County shall not be liable for any direct, indirect, incidental, special or consequential damages arising out of the use of such Products, or the inability to use such Products or out of any breach of any warranty. The user acknowledges and agrees that the use of such Products is at the sole risk of the user.
