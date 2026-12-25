#!/usr/bin/env python3
"""OpenStreetMap verisini resmî API'den indirir, ayrıştırır ve özetler.

Kullanım:
  python3 tools/fetch_osm.py GUNEY BATI KUZEY DOGU CIKIS_KLASORU [bolme]

Örnek (Kadıköy merkezi):
  python3 tools/fetch_osm.py 40.9735 29.018 40.9985 29.0505 veri 4

- api.openstreetmap.org tek istekte en çok 50.000 düğüm verir; alan `bolme x bolme`
  parçaya ayrılır, sınırı aşan parça kendiliğinden dörde bölünür.
- Ham .osm dosyaları CIKIS_KLASORU/ham içine, ayrıştırılmış veri CIKIS_KLASORU/osm.pkl
  içine yazılır: (nodes, ways, rels, ntags, latest)
    nodes: {id: (lat, lon)}          ways: {id: ([node id...], {tag: değer})}
    rels:  {id: ([(tür, ref, rol)], {tag})}   ntags: {node id: {tag}}   latest: son düzenleme zamanı
"""
import sys, os, glob, pickle, collections, xml.etree.ElementTree as ET
import requests

def indir(s, w, n, e, ham, bolme):
    """Alanı parça parça indirir; bir parça sınırı aşarsa (HTTP 400) dörde böler."""
    os.makedirs(ham, exist_ok=True)
    sira = [(s + (n - s) * j / bolme, w + (e - w) * i / bolme, s + (n - s) * (j + 1) / bolme, w + (e - w) * (i + 1) / bolme)
            for i in range(bolme) for j in range(bolme)]
    while sira:
        bs, bw, bn, be = sira.pop()
        ad = os.path.join(ham, f"map_{bw:.5f}_{bs:.5f}_{be:.5f}_{bn:.5f}.osm")
        if os.path.exists(ad): continue  # yarım kalan indirme kaldığı yerden sürer
        url = f"https://api.openstreetmap.org/api/0.6/map?bbox={bw:.5f},{bs:.5f},{be:.5f},{bn:.5f}"
        r = requests.get(url, headers={"User-Agent": "map-fetch-script/1.0"}, timeout=180)
        if r.status_code == 400:
            ms, mw = (bs + bn) / 2, (bw + be) / 2
            sira += [(bs, bw, ms, mw), (bs, mw, ms, be), (ms, bw, bn, mw), (ms, mw, bn, be)]
            continue
        if r.status_code != 200: sys.exit(f"{url} -> HTTP {r.status_code}: {r.text[:200]}")
        with open(ad + ".yarim", "wb") as f: f.write(r.content)
        os.rename(ad + ".yarim", ad)
        print(f"{len(r.content)/1e6:.1f} MB, kalan parça {len(sira)}", flush=True)

def ayristir(ham):
    nodes, ways, rels, ntags, latest = {}, {}, {}, {}, ""
    for f in sorted(glob.glob(os.path.join(ham, "map_*.osm"))):
        for _, el in ET.iterparse(f):
            if el.tag == "node":
                i = el.get("id"); nodes[i] = (float(el.get("lat")), float(el.get("lon")))
                t = {c.get("k"): c.get("v") for c in el if c.tag == "tag"}
                if t: ntags[i] = t
                latest = max(latest, el.get("timestamp", "")); el.clear()
            elif el.tag == "way":
                ways[el.get("id")] = ([c.get("ref") for c in el if c.tag == "nd"],
                                      {c.get("k"): c.get("v") for c in el if c.tag == "tag"})
                latest = max(latest, el.get("timestamp", "")); el.clear()
            elif el.tag == "relation":
                rels[el.get("id")] = ([(c.get("type"), c.get("ref"), c.get("role")) for c in el if c.tag == "member"],
                                      {c.get("k"): c.get("v") for c in el if c.tag == "tag"}); el.clear()
    return nodes, ways, rels, ntags, latest

def ozet(nodes, ways, rels, ntags, latest):
    C = collections.Counter
    print(f"\ndüğüm {len(nodes)}, yol/çizgi {len(ways)}, ilişki {len(rels)}, son düzenleme {latest}")
    print("highway:", C(t.get("highway") for _, t in ways.values() if "highway" in t).most_common())
    b = [t for _, t in ways.values() if "building" in t]
    print(f"bina {len(b)}, kat/yükseklik etiketi olan {sum(1 for t in b if 'building:levels' in t or 'height' in t)}")
    for k in ("waterway", "leisure", "landuse", "natural", "historic", "tourism", "amenity"):
        print(k + ":", C(t.get(k) for _, t in ways.values() if k in t).most_common(10))
    print("adlı yol sayısı:", len({t["name"] for _, t in ways.values() if "highway" in t and "name" in t}))
    print("\nadlı yapılar ve alanlar (enlem, boylam | ad | tür):")
    for nd, t in ways.values():
        if "name" in t and "highway" not in t:
            p = [nodes[x] for x in nd if x in nodes]
            if not p: continue
            tur = t.get("historic") or t.get("tourism") or t.get("amenity") or t.get("leisure") or t.get("building") or ""
            print(f"  {sum(a for a, _ in p)/len(p):.5f},{sum(b for _, b in p)/len(p):.5f} | {t['name']} | {tur}")

if __name__ == "__main__":
    if len(sys.argv) < 6: sys.exit(__doc__)
    s, w, n, e = map(float, sys.argv[1:5]); out = sys.argv[5]; bolme = int(sys.argv[6]) if len(sys.argv) > 6 else 2
    indir(s, w, n, e, os.path.join(out, "ham"), bolme)
    veri = ayristir(os.path.join(out, "ham"))
    pickle.dump(veri, open(os.path.join(out, "osm.pkl"), "wb"))
    ozet(*veri)
