#!/usr/bin/env bash
set -eu -o pipefail
cd "$(dirname "$0")"
# OpenSkiData builds of 2026-12-20: one JSON feature per line.
# Official download files (not vector tiles) are limited to once/day.
for input in runs lifts spots; do
  if [[ ! -s ".$input.download" ]]; then
    curl -fsSL --compressed -o ".$input.download" "https://tiles.openskimap.org/geojson/$input.geojson"
  fi
done
for layer in runs areas lifts stations extra-runs extra-areas hikes; do
  case "$layer" in
    runs) input=runs; geom=LineString ;;
    areas) input=runs; geom=Polygon ;;
    lifts) input=lifts; geom=LineString ;;
    stations) input=spots; geom=Point ;;
    extra-runs|hikes) input=runs; geom=LineString ;;
    extra-areas) input=runs; geom=Polygon ;;
  esac
  rg 'Breckenridge Ski Resort|^\{"geometry":\{"coordinates":\[\[\[?-106\.[01][0-9]*,39\.[45]' ".$input.download" |
  jq -cs --arg geom "$geom" --arg input "$input" --arg layer "$layer" '{
    type:"FeatureCollection",
    source:("https://tiles.openskimap.org/geojson/"+$input+".geojson"),
    license:"https://opendatacommons.org/licenses/odbl/1-0/",
    attribution:"Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who\u0027s On First, © Mapterhorn",
    features:[.[] | select(.geometry.type==$geom) |
      if ($layer|startswith("extra-")) or $layer=="hikes" then
        (if $geom=="Polygon" then .geometry.coordinates[0][0] else .geometry.coordinates[0] end) as $xy |
        select(($xy[0]>=-106.12 and $xy[0]<=-106.04 and $xy[1]>=39.44 and $xy[1]<=39.51) and
          (.properties.skiAreas|length)==0 and
          (if $layer=="hikes" then (.properties.uses[0]=="hike" and $xy[2]>=3400)
           else .properties.uses[0]=="downhill" end)) |
        .properties.spatialMatchOnly=true
      else
        select(any(.properties.skiAreas[]; .properties.name=="Breckenridge Ski Resort"))
      end |
      select((.properties.status=="operating") or .properties.spotType=="lift_station") |
      .properties |= (
        del(.places,.skiAreas,.viewportHint,.stations,.elevationProfile,.websites,.building) |
        with_entries(select(.value!=null)) |
        .difficulty //= null | .name //= null |
        if .name=="Chair" and .ref then .rawName=.name | .name=(.ref+"-Chair") else . end
      ) | .id=.properties.id
    ]}' > "$layer.geojson"
done
jq -c --slurpfile lifts lifts.geojson '
  ($lifts[0].features | map({key:.id,value:.properties.name}) | from_entries) as $liftNames |
  .features |= [ .[] | .properties.liftName=$liftNames[.properties.liftId // ""] |
    select(.properties.liftName!=null) ]
' stations.geojson > .matched.geojson
mv .matched.geojson stations.geojson
jq -c '.features |= [.[] | select((.properties.sources[0].id|startswith("node/")) or
  .properties.liftName=="Peak 8 kids Carpet 1")]' stations.geojson > station-points.geojson
