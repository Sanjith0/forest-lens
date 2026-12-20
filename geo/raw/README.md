# Breckenridge ski geometry

This is an extract of [OpenSkiData](https://www.openskidata.org/) for Peaks 6–10 and the BreckConnect corridor. The [build manifest](https://tiles.openskimap.org/metadata.json) at extraction reported OSM data as of 2026-12-19 01:00 UTC, processing completed 2026-12-20 00:27 UTC and format 16.1.0. The upstream URLs are rolling, not versioned.

## Attribution and use

Data from [OpenSkiData](https://www.openskidata.org/) / [OpenSkiMap.org](https://openskimap.org), [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) ([ODbL](https://opendatacommons.org/licenses/odbl/1-0/)), [Skimap.org](https://skimap.org), [Who's On First](https://whosonfirst.org/docs/licenses/), [© Mapterhorn](https://mapterhorn.com/attribution). These extracted datasets are offered under the same [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); retain credit on maps and share derivative databases alike. Follow [OpenSkiData's terms](https://www.openskidata.org/): use the downloads, not their hosted vector tiles, and automate at most one download per day.

## Layers

All geometry is unmodified GeoJSON using WGS84 longitude, latitude and source elevation in metres. Features have a source hash as both `id` and `properties.id`, with underlying OpenStreetMap references in `properties.sources`; hashes can change with daily builds. Names and difficulty can be null. Status “operating” is a mapped lifecycle tag, not real-time operating or safety information.

| File | Features | Description |
| --- | ---: | --- |
| runs.geojson | 188 | Resort-assigned [run lines](https://tiles.openskimap.org/geojson/runs.geojson). Includes 186 downhill and 2 snow park segments, 121 distinct non-null names and 36 unnamed segments. Difficulty counts: 59 easy, 70 intermediate, 56 advanced, 1 expert, 2 extreme. |
| areas.geojson | 6 | Resort-assigned [run polygons](https://tiles.openskimap.org/geojson/runs.geojson), including Imperial Bowl; no centerlines inferred. |
| lifts.geojson | 35 | Resort-assigned operating [lift lines](https://tiles.openskimap.org/geojson/lifts.geojson): 20 chair segments, 10 carpets, 3 platters, 1 T-bar and 1 gondola. Peak 8 SuperConnect is split. Proposed lifts excluded. Three generic Chair names use the source reference to display 6-Chair, E-Chair and C-Chair; rawName retained. |
| stations.geojson | 60 | [Station points](https://tiles.openskimap.org/geojson/spots.geojson) assigned to the 35 lift lines via liftId, with liftName copied from the line. Some stops have both node and building records. |
| station-points.geojson | 49 | Display subset of [station points](https://tiles.openskimap.org/geojson/spots.geojson): node preferred over duplicate building, preserving one building-only carpet stop. Not all carpets and platter lifts have station features. The BreckConnect stops are Breckenridge Station, Shock Hill, Peak 7 and Peak 8. |
| extra-runs.geojson | 75 | Additional spatially selected [downhill lines](https://tiles.openskimap.org/geojson/runs.geojson): 2 easy, 1 intermediate, 1 advanced, 48 expert and 23 extreme. |
| extra-areas.geojson | 16 | Additional spatially selected [run polygons](https://tiles.openskimap.org/geojson/runs.geojson), including Horseshoe Bowl and Six Senses. Beyond Bowl also has line geometry. |
| hikes.geojson | 4 | Separate [hikes](https://tiles.openskimap.org/geojson/runs.geojson) for Peak 6, Peak 8, Peak 9 and Breathless Bootpack; not ski lines. |

The supplemental layers have `spatialMatchOnly:true`, no upstream ski-area association and `grooming:backcountry`. They were selected by the first coordinate within longitude −106.12 to −106.04 and latitude 39.44 to 39.51, filtering to downhill or high-elevation hike features. Do not infer boundaries, patrol, difficulty equivalence, connectivity, open status, or route safety from this data. Counts represent mapped objects, not official trail counts.

## Verification

All features were checked for unique IDs within their layers, non-empty geometry and planar validity. Each polygon had a counterclockwise exterior. Run directions vary on short connectors; lines that cross need not connect. Elevations are derived from terrain, not surveyed cable heights. The reproducible extraction script uses Bash, curl, ripgrep and jq with the December 2026 upstream line-oriented file layout.
