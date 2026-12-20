# Forest Lens · Breckenridge

Explore the Village, forest and lifts at the base of Peak 9 in Breckenridge, Colorado. Orbit a 700 × 700 m reconstruction around 500 South Park Avenue, compare the four seasons or follow a ski route across Peaks 6–10.

## Run locally

From the repository root, serve the static app with Node.js and npm:

```sh
npx --yes serve@14 web --listen 3000 --no-clipboard
```

Open [localhost:3000](http://localhost:3000) in a WebGL-capable browser. The app loads Three.js and fonts from the web, so keep an internet connection available. No build step, API keys or Python preprocessing are required to view it.

## Explore the scene

- Start in **Village**. Try **Clock tower** for Wetterhorn’s masonry and balconies, or **Village plaza** to see the stepped roofs and storefronts. Click a building to see its county outline number, LiDAR return count, estimated roof height and footprint. Choose **Focus on building** to move closer.
- Switch to **Lift station** and select the Quicksilver terminal. **See on ski map** opens the lift profile. Under **Ski routes**, select **Silverthorne** and press **Preview** to follow its elevation profile. **Explore the Peak 9 forest in 3D** returns to the local winter view with ski lines. The `#ski` URL fragment opens the five-peak map directly.
- Compare **Summer** and **Winter** at Maggie Pond or in the Peak 9 lot. Switch **Buildings**, **Lift facilities** and **Plaza, pond & parking** independently. Ground details appear on seasonal fusions with draped terrain enabled. For a view of the source pixels without those details, use **Swipe compare**.
- Inspect a tree at **Forest edge**, or turn on the LiDAR samples and change the point colors. **Overview** and **Top-down** show the plot boundary without the surrounding town. **Best view ranking** scores 490 imagery passes; select a pass to drape it over the terrain.

## What is measured

The 3D model uses [Summit County building footprints](https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/Building_Footprints_2026/FeatureServer/0) and [USGS 3DEP LiDAR](https://planetarycomputer.microsoft.com/dataset/3dep-lidar-copc) for the outlines and roof estimates. It represents 208 mapped building features, some belonging to the same complex, and seven separately selectable lift facilities. The forest inventory retains 3,509 of 3,978 candidate crowns after screening out 469 detections at structures, overhangs and pools.

Roof textures use [2023 NAIP aerial photography](https://planetarycomputer.microsoft.com/dataset/naip) with corrections for building height and shadows. Window patterns, wall finishes and trim are original approximations based on [exterior references](geo/structures/REFERENCES.md), not measured paint colors. The chair hardware, parking, plaza furniture, seasonal ice and snow, and distant town are illustrative. The scene combines different years and is not a live view or an architectural survey.

## Repository layout

- `web/` is the complete deployable site. Serve this directory, not the repository root.
- `web/data/` contains the processed Peak 9 terrain, point cloud, canopy and satellite imagery.
- `web/data/site/` contains the roof meshes, wall and roof textures, screened crown IDs, corrected seasonal ground layers and surrounding terrain. See the [reconstruction and rebuild notes](geo/structures/README.md).
- `web/resort/` contains the five-peak terrain layers, reference maps, routes and resort guide.
- `geo/` contains the route extracts and terrain preparation scripts. The root Python scripts process the local forest data. The large intermediate cache at `/data/` is not included.
- [Browser checks](web.FLOWS.md) cover the map, 3D scene, comparison and ranking views.

## Map use and credits

Imagery is historical and the mapped lines are for planning, not navigation. Check [Breckenridge trail and lift status](https://www.breckenridge.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx) and follow signs on the mountain.

The app pairs [Breck’s base and progression guide](https://www.breckenridge.com/the-mountain/about-the-mountain/base-areas-and-progression.aspx) with [OpenSkiData](https://www.openskidata.org/) geometry. See the [data credits and license notes](geo/raw/README.md) and the app’s **Map credits** for source details. The derived ski database is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); this does not grant rights to the separate illustrations or imagery.
