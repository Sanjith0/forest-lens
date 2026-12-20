import pystac_client, planetary_computer as pc, laspy
cat=pystac_client.Client.open("https://planetarycomputer.microsoft.com/api/stac/v1",modifier=pc.sign_inplace)
pt={"type":"Point","coordinates":[-106.0495,39.4778]}
for it in cat.search(collections=["3dep-lidar-copc"],intersects=pt).items():
    print(it.id, it.bbox, it.properties.get("proj:epsg"), {k:v for k,v in it.properties.items() if 'pc:' in k or 'proj' in k and 'wkt' not in k and 'projjson' not in k})
    url=it.assets["data"].href
    with laspy.CopcReader.open(url) as r:
        h=r.header; print(h.mins,h.maxs,h.point_count, h.parse_crs())
