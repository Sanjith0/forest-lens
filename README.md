# Forest Lens · Breckenridge

Explore Breckenridge, Colorado, in one continuous 3D scene. Follow ski runs, lifts and the town gondola across Peaks 6–10, or zoom in to inspect buildings and compare four seasons of forest imagery around 500 South Park Avenue.

## Run locally

From the repository root, serve the static app with Node.js and npm:

```sh
npx --yes serve@14 web --listen 3000 --no-clipboard
```

Open [localhost:3000](http://localhost:3000) in a WebGL-capable browser. The app loads Three.js and fonts from the web, so keep an internet connection available. No build step, API keys or Python preprocessing are required to view it.

## Explore the scene

- Start on **Peak 9** in winter. Choose **All peaks** to see the resort, a number to frame one peak’s ski terrain, or **Top-down** for an overhead view. Drag to orbit, right-drag to pan and scroll to zoom. The reset button returns to the selected view.
- Click a line or its name, or search **Find a trail or lift** (shortcut `/`). The camera frames the whole mapped feature. Try **Quicksilver** for both terminals, **Silverthorne** for its four mapped lines, or **Gondola** for the ride from town. Use **Ski map** for details and the elevation profile. Close the highlight with the × button or Escape.
- In **Ski routes**, open the Silverthorne example from the Village. **Preview** traces the profile, and **View route in 3D** highlights the run and lift together. Individual trails, lifts, hikes and areas also open in 3D. The `#ski` URL fragment opens the five-peak map directly.
- Choose **Village**, **Clock tower** or **Village plaza** to see the stepped roofs, balconies and storefronts. Select a building for its county outline number, LiDAR return count, estimated roof height and footprint. Choose **Focus on building** to move closer. In **Lift station**, select the Quicksilver terminal for **See on ski map**.
- Compare **Summer** and **Winter** at Maggie Pond or in the Peak 9 lot. Switch **Buildings**, **Lift facilities** and **Plaza, pond & parking** independently. Ground details appear on seasonal fusions with draped terrain enabled. For a view of the source pixels without those details, use **Swipe compare**.
- Inspect a tree at **Forest edge**, or turn on the LiDAR samples and change the point colors. **Base overview** frames the local survey without hiding the mountains. **Best view ranking** scores 490 imagery passes; select a pass to drape it over the survey.

## What is measured

The 3D terrain covers a 16.4 × 16.4 km region. Beyond the detailed survey, the model uses [USGS 3DEP elevations](https://planetarycomputer.microsoft.com/api/stac/v1/collections/3dep-seamless) at roughly 20 m mesh spacing across the ski terrain. Snow-free views use [2023 NAIP aerial imagery](https://planetarycomputer.microsoft.com/dataset/naip); winter combines that detail with six [Sentinel-2 passes](https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a). Mountain forest stands are illustrative, not part of the measured tree inventory.

The [route extract](web/resort/routes.json) includes 229 mapped entries: 191 trails, parks and areas, 34 lifts including learning carpets, and four hikes. All 34 mapped lifts have 3D models. Area outlines are not descent lines, and separate segments are never joined across gaps. The remaining 36 directory entries have no verified geometry and are searchable only in **Ski routes**.

The 700 × 700 m survey at Peak 9 retains the four seasonal fusions, single-source imagery, point cloud and forest measurements. [Summit County building footprints](https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/Building_Footprints_2026/FeatureServer/0) and [USGS 3DEP LiDAR](https://planetarycomputer.microsoft.com/dataset/3dep-lidar-copc) supply the outlines and roof estimates for 208 building features, some belonging to the same complex. The forest inventory retains 3,509 of 3,978 candidate crowns after screening out 469 detections at structures, overhangs and pools.

Roof textures use [2023 NAIP aerial photography](https://planetarycomputer.microsoft.com/dataset/naip) with corrections for building height and shadows. Window patterns, wall finishes and trim are original approximations based on [exterior references](geo/structures/REFERENCES.md), not measured paint colors. The chair hardware, parking, plaza furniture, seasonal ice and snow, and distant town are illustrative. The scene combines different years and is not a live view or an architectural survey.

## Repository layout

- `web/` is the complete deployable site. Serve this directory, not the repository root.
- `web/data/` contains the processed Peak 9 terrain, point cloud, canopy and satellite imagery.
- `web/data/site/` contains the roof meshes, wall and roof textures, screened crown IDs, corrected seasonal ground layers, stitched mountain surface and illustrative forest. See the [reconstruction and rebuild notes](geo/structures/README.md).
- `web/resort/` contains the five-peak terrain layers, reference maps, routes and resort guide.
- `geo/` contains the route extracts and terrain preparation scripts. The root Python scripts process the local forest data. The large intermediate cache at `/data/` is not included.
- [Browser checks](web.FLOWS.md) cover the map, 3D scene, comparison and ranking views.

## Map use and credits

Imagery is historical and the mapped lines are for planning, not navigation. Check [Breckenridge trail and lift status](https://www.breckenridge.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx) and follow signs on the mountain.

The app pairs [Breck’s base and progression guide](https://www.breckenridge.com/the-mountain/about-the-mountain/base-areas-and-progression.aspx) with [OpenSkiData](https://www.openskidata.org/) geometry. See the [data credits and license notes](geo/raw/README.md) and the app’s **Map credits** for source details. The derived ski database and the [route-cleared forest positions](web/data/site/alpine.bin) are available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); this does not grant rights to the separate illustrations or imagery.
