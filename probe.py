import pystac_client, planetary_computer as pc
cat=pystac_client.Client.open("https://planetarycomputer.microsoft.com/api/stac/v1",modifier=pc.sign_inplace)
pt={"type":"Point","coordinates":[-106.0495,39.4778]}
for c,dt in [("3dep-lidar-copc",None),("naip",None),("sentinel-2-l2a","2024-01-01/2025-12-31"),("landsat-c2-l2","2024-01-01/2025-12-31"),("3dep-seamless",None),("esa-worldcover",None)]:
    items=list(cat.search(collections=[c],intersects=pt,datetime=dt,max_items=400).items())
    print(c,len(items))
    for it in items[:6]: print("  ",it.id,it.datetime, list(it.assets)[:6])
