# Forest Lens · Breckenridge

Explore ski trails and lifts on Peaks 6–10, then inspect the forest at the base of Peak 9 in 3D. The app includes route profiles, seasonal satellite comparisons, a LiDAR point cloud and a ranking of individual imagery passes.

## Run locally

From the repository root, serve the static app with Node.js and npm:

```sh
npx --yes serve@14 web --listen 3000 --no-clipboard
```

Open [localhost:3000](http://localhost:3000) in a WebGL-capable browser. The app loads Three.js and fonts from the web, so keep an internet connection available. No build step, API keys or Python preprocessing are required to view it.

Select **Silverthorne** under **Ski routes**, then click **Preview** to follow the elevation profile. Choose **Explore the Peak 9 forest in 3D** to see the local ski lines over the forest model.

## Repository layout

- `web/` is the complete deployable site. Serve this directory, not the repository root.
- `web/data/` contains the processed Peak 9 terrain, point cloud, canopy and satellite imagery.
- `web/resort/` contains the five-peak terrain layers, reference maps, routes and resort guide.
- `geo/` contains the route extracts and terrain preparation scripts. The root Python scripts process the local forest data. The large intermediate cache at `/data/` is not included.
- [Browser checks](web.FLOWS.md) cover the map, 3D scene, comparison and ranking views.

## Map use and credits

Imagery is historical and the mapped lines are for planning, not navigation. Check [Breckenridge trail and lift status](https://www.breckenridge.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx) and follow signs on the mountain.

The app pairs [Breck’s base and progression guide](https://www.breckenridge.com/the-mountain/about-the-mountain/base-areas-and-progression.aspx) with [OpenSkiData](https://www.openskidata.org/) geometry. See the [data credits and license notes](geo/raw/README.md) and the app’s **Map credits** for source details. The derived ski database is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); this does not grant rights to the separate illustrations or imagery.
