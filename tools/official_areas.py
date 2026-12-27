#!/usr/bin/env python3
"""Resmî toplanma alanlarının sınırlarını çıkarır: tools/alan_listesi.txt -> tools/resmi_alanlar.json

  python3 tools/official_areas.py veri/dagilim.jpg veri/parklar.json veri/osm.pkl

Adlar Kadıköy Belediyesi'nin 24.04.2025 listesinden, sınırlar belediyenin açık verisinden gelir
(acikveri.kadikoy.bel.tr): "Mahalle Afet Toplanma Alanları" haritası (dagilim.jpg, CC BY 3.0) ve
"Kadıköy Yeşil Alan" park sınırları (parklar.json, CC BY 4.0). Resimdeki yeşil parçalar, aynı parkların
koordinatlı sınırlarına oturtularak haritaya çevrilir.
"""
import json, math, pathlib, pickle, re, sys
import numpy as np
from PIL import Image
from rasterio.features import shapes
from scipy.ndimage import distance_transform_edt, label
from shapely import STRtree
from shapely.affinity import affine_transform
from shapely.geometry import Point, Polygon, shape
from shapely.ops import unary_union

HERE = pathlib.Path(__file__).parent
LAT0, LON0 = 40.983, 29.066
KX, KY = 111320 * math.cos(math.radians(LAT0)), 111050
START = np.array([[2.95690, 0.03208], [0.03286, -2.96137], [-5476.4, 3395.0]])  # resim noktası -> metre

def xy(lon, lat): return ((lon - LON0) * KX, (lat - LAT0) * KY)

def ring_of(geometry):
    c = geometry["coordinates"]
    return Polygon([xy(*p[:2]) for p in (c[0] if geometry["type"] == "Polygon" else c[0][0])]).buffer(0)

def map_pieces(picture, parks):
    """Resimdeki yeşil parçalar, metre olarak; ayrıca oturma hatası (m) ve kullanılan park sayısı."""
    im = np.asarray(Image.open(picture).convert("RGB")).astype(int)
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    green = (g > 130) & (r < 110) & (b < 70) & (g - r > 60)
    green[1840:2060, :600] = False  # lejanttaki örnek
    lab, n = label(green, np.ones((3, 3)))
    size = np.bincount(lab.ravel()); size[0] = 0
    keep = size[lab] >= 12
    raw = [shape(s).buffer(0) for s, _ in shapes((lab * keep).astype("int32"), mask=keep, connectivity=8)]
    mid = np.array([[p.centroid.x, p.centroid.y, 1] for p in raw])
    goal = np.array([[q.centroid.x, q.centroid.y] for q in parks.values()]); area = [q.area for q in parks.values()]
    T = START
    for limit in (25, 15, 10, 8, 8):
        at, scale = mid @ T, abs(np.linalg.det(T[:2]))
        pairs = [(j, i) for i, c in enumerate(goal) for j in [int(np.argmin(np.hypot(*(at - c).T)))]
                 if math.hypot(*(at[j] - c)) < limit and .6 < raw[j].area * scale / area[i] < 1.6]
        a, b = np.array([mid[j] for j, _ in pairs]), np.array([goal[i] for _, i in pairs])
        T = np.linalg.lstsq(a, b, rcond=None)[0]
    error = float(np.median(np.hypot(*(a @ T - b).T)))
    m = [T[0, 0], T[1, 0], T[0, 1], T[1, 1], T[2, 0], T[2, 1]]
    # Bitişik parçalar birleştirilir; küçük kenar payıyla toplam alan resmî toplama (116,0 hektar) denk gelir.
    pieces = unary_union([affine_transform(p, m).buffer(2) for p in raw if p.area > 7])
    return [q for p in pieces.geoms if (q := p.buffer(-1.85, join_style="mitre")).area > 80], error, len(pairs)

def evacuation_roads(picture, region):
    """Belediyenin "Afet Tahliye Yolları" haritasındaki mavi çizgiler (CC BY 3.0, aynı çerçevede basılmış).
    Verilen fonksiyon, bölge koordinatındaki bir yol çizgisinin mavi çizgiyi izleyip izlemediğini söyler."""
    im = np.asarray(Image.open(picture).convert("RGB")).astype(int)
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    blue = (r < 70) & (g > 85) & (g < 150) & (b > 215)
    blue[1840:, :900] = False  # lejant
    away = distance_transform_edt(~blue)
    back = np.linalg.inv(START[:2])
    def follows(line, reach=6.0):
        n = max(3, round(line.length / 4))
        pts = [line.interpolate((k + .5) / n, normalized=True) for k in range(n)]
        lat, lon = zip(*(region.earth(p.x, p.y) for p in pts))
        q = (np.array([xy(o, a) for a, o in zip(lat, lon)]) - START[2]) @ back
        i, j = q[:, 1].round().astype(int), q[:, 0].round().astype(int)
        ok = (i >= 0) & (i < away.shape[0]) & (j >= 0) & (j < away.shape[1])
        return bool(ok.all() and (away[i, j] * 2.96 < reach).mean() > .85)
    return follows

def main(picture, parks_file, osm):
    parks = {f["properties"]["adi"]: ring_of(f["geometry"]) for f in json.load(open(parks_file))["features"]}
    pieces, error, used = map_pieces(picture, parks)
    print(f"harita {used} parkla oturdu, ortanca hata {error:.1f} m, {len(pieces)} parça, {sum(p.area for p in pieces) / 1e4:.1f} hektar")
    drawn = unary_union(pieces)
    nodes, ways, _, _, _ = pickle.load(open(osm, "rb"))
    way = lambda i: Polygon([xy(nodes[k][1], nodes[k][0]) for k in ways[i][0] if k in nodes]).buffer(0)
    works = [way(i) for i, (nd, t) in ways.items() if t.get("landuse") == "construction" and nd[0] == nd[-1] and sum(k in nodes for k in nd) > 3]
    work_tree = STRtree(works)

    def piece(point):
        d, best = min(((p.distance(point), k) for k, p in enumerate(pieces)))
        assert d < 3, (point, d)
        return pieces[best]
    def term(word):
        kind, _, rest = word.partition(":")
        if kind == "park": return parks[rest.replace("_", " ")]
        if kind == "osm": return way(rest[1:])
        lat, lon = map(float, word.split(",")); return piece(Point(xy(lon, lat)))
    def place(spec):
        """Yer tarifini sınıra çevirir."""
        words = [w.replace(" ", "_") for w in re.findall(r"[&-]?(?:park:[^&]+?(?= [&-]|$)|\S+)", spec)]
        g = unary_union([term(w) for w in words if w[0] not in "&-"])
        for w in words:
            if w[0] == "&": g = g.intersection(term(w[1:]).buffer(2))
            if w[0] == "-": g = g.difference(term(w[1:]).buffer(2))
        return g

    done, lost = {}, []
    for line in (HERE / "alan_listesi.txt").read_text().splitlines():
        if line.startswith("#"): continue
        no, _, quarter, name, kind, spec, basis, *note = [w.strip() for w in line.split("|")]
        if not spec: lost.append({"no": int(no), "ad": name, "mahalle": quarter}); continue
        note = note[0] if note else ""
        g = done[int(spec[1:])][0] if spec[0] == "=" else place(spec)
        # Park sınırı koordinatlı veride de varsa resimden okunan yerine o kullanılır.
        for q in parks.values():
            if q.area > 100 and g.intersection(q).area > .7 * g.union(q).area: g = q
        g = g.simplify(2.6)  # resmin noktalarından kalan basamakları düzeltir
        if hasattr(g, "geoms"): g = unary_union([p for p in g.geoms if p.area > 40])
        if not note:
            busy = sum(works[j].intersection(g).area for j in work_tree.query(g)) / g.area
            if busy > .3: note = "Haritada burası şantiye görünüyor. Açık olup olmadığını önceden gidip gör."
            elif g.intersection(drawn).area < .3 * g.area: note = "Resmî listede var ama belediyenin toplanma alanları haritasında çizili değil. Önceden gidip gör."
        done[int(no)] = (g, quarter, name, kind, basis, note)

    lat_lon = lambda c: [[round(LAT0 + y / KY, 6), round(LON0 + x / KX, 6)] for x, y in list(c.coords)[:-1]]
    rows = [{"no": no, "ad": name, "mahalle": quarter, "tur": kind, "dayanak": basis, **({"uyari": note} if note else {}),
             "sinir": [[lat_lon(r) for r in (p.exterior, *p.interiors)] for p in getattr(g, "geoms", [g])]}
            for no, (g, quarter, name, kind, basis, note) in done.items()]
    head = {"kaynak": "Kadıköy Belediyesi, afet.kadikoy.bel.tr, toplanma alanları listesi, 24.04.2025", "tarih": "24.04.2025",
            "adres": "https://afet.kadikoy.bel.tr/Uploads/afet.kadikoy.bel.tr/202504241313281.pdf",
            "sinir_kaynagi": "Kadıköy Belediyesi Açık Veri Portalı (CC BY): Mahalle Afet Toplanma Alanları haritası, Kadıköy Yeşil Alan",
            "not": "Bu dosyayı tools/official_areas.py üretir; ad ve yerler tools/alan_listesi.txt içinde. sinir: [enlem, boylam] çizgileri, her parçada önce dış çizgi sonra delikler."}
    dump = lambda v: json.dumps(v, ensure_ascii=False)
    body = ",\n".join("  " + dump(r) for r in rows)
    (HERE / "resmi_alanlar.json").write_text("{\n" + "".join(f" {dump(k)}: {dump(v)},\n" for k, v in head.items())
        + f' "alanlar": [\n{body}\n ],\n "yeri_bulunamayan": {dump(lost)}\n}}\n')
    print(len(rows), "alan yazıldı; yeri bulunamayan", [a["no"] for a in lost])
    for no, (g, quarter, name, *_, note) in done.items():
        if note: print(f"  {no} {name}: {note}")

if __name__ == "__main__": main(*sys.argv[1:4])
