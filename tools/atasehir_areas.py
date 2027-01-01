#!/usr/bin/env python3
"""Ataşehir'in toplanma alanları: tools/alan_listesi_atasehir.txt -> tools/resmi_alanlar_atasehir.json

  python3 tools/atasehir_areas.py veri/osm.pkl

Ad ve nokta belediyenin sayfasından (13.08.2026), sınırlar OpenStreetMap'ten gelir. Belediye sınır yayımlamadığı için
sınırı güvenle bulunamayan alan yalnızca nokta olarak yazılır; uygulama onu "?" ile gösterir ve önermez.
"""
import json, pathlib, pickle, sys
from shapely import STRtree
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union
from regions import degree

HERE = pathlib.Path(__file__).parent
LAT0, LON0 = 40.985, 29.135
KX, KY = degree(LAT0)
xy = lambda lat, lon: ((lon - LON0) * KX, (lat - LAT0) * KY)

def main(osm):
    nodes, ways, _, _, latest = pickle.load(open(osm, "rb"))
    def way(i):
        nd = ways[i][0]
        assert nd[0] == nd[-1] and all(k in nodes for k in nd), f"w{i} kapalı değil"
        return Polygon([xy(*nodes[k]) for k in nd]).buffer(0)
    works = [way(i) for i, (nd, t) in ways.items() if t.get("landuse") == "construction" and nd[0] == nd[-1] and len(nd) > 3 and all(k in nodes for k in nd)]
    tree = STRtree(works)
    rows, lost, seen = [], [], set()
    for line in (HERE / "alan_listesi_atasehir.txt").read_text().splitlines():
        if line.startswith("#"): continue
        no, _, quarter, name, kind, pin, spec, basis, note = [w.strip() for w in (line + " |" * (8 - line.count("|"))).split("|")]
        assert int(no) > 1000 and no not in seen, no
        seen.add(no)
        if not pin: lost.append({"no": int(no), "ad": name, "mahalle": quarter}); continue
        lat, lon = map(float, pin.split(","))
        assert bool(spec) == (basis in ("ad", "nokta")) and (spec or note), (no, "sınırı olmayan alanın uyarısı olmalı")
        g = unary_union([way(w[5:]) for w in spec.split()]) if spec else None
        if g is not None:
            far = g.distance(Point(xy(lat, lon)))
            assert far < 20, (no, name, far)
            busy = sum(works[j].intersection(g).area for j in tree.query(g)) / g.area
            if busy > .1 and not note: note = "Haritada buranın bir bölümü şantiye görünüyor. Açık olup olmadığını önceden gidip gör."
            g = g.simplify(.3)
        lat_lon = lambda c: [[round(LAT0 + y / KY, 6), round(LON0 + x / KX, 6)] for x, y in list(c.coords)[:-1]]
        rows.append({"no": int(no), "ad": name, "mahalle": quarter, "tur": kind, "dayanak": basis, **({"uyari": note} if note else {}), "igne": [lat, lon],
                     "sinir": [[lat_lon(r) for r in (p.exterior, *p.interiors)] for p in getattr(g, "geoms", [g])] if g is not None else []})
    head = {"kaynak": "Ataşehir Belediyesi, atasehir.bel.tr, Afet ve Acil Durum Toplanma Alanları, 13.08.2026", "tarih": "13.08.2026",
            "adres": "https://www.atasehir.bel.tr/icerik/atasehir/afet-ve-acil-durum-toplanma-alanlari",
            "sinir_kaynagi": f"OpenStreetMap katkıcıları (ODbL), {latest[:10]}",
            "not": "Bu dosyayı tools/atasehir_areas.py üretir. igne: belediyenin verdiği nokta. sinir: [enlem, boylam] çizgileri; boşsa alanın sınırı bilinmiyor."}
    dump = lambda v: json.dumps(v, ensure_ascii=False)
    (HERE / "resmi_alanlar_atasehir.json").write_text("{\n" + "".join(f" {dump(k)}: {dump(v)},\n" for k, v in head.items())
        + ' "alanlar": [\n' + ",\n".join("  " + dump(r) for r in rows) + f'\n ],\n "yeri_bulunamayan": {dump(lost)}\n}}\n')
    print(len(rows), "alan;", sum(not r["sinir"] for r in rows), "tanesi yalnızca nokta; uyarılı", sum("uyari" in r for r in rows), "; yeri bulunamayan", lost)
    for r in rows:
        if "şantiye görünüyor" in r.get("uyari", ""): print("  şantiye:", r["no"], r["ad"])

if __name__ == "__main__": main(sys.argv[1])
