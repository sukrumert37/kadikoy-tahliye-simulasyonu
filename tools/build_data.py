#!/usr/bin/env python3
"""OSM verisini simülasyonun kullandığı tek JSON dosyasına çevirir.

  python3 tools/fetch_osm.py 40.978 29.018 40.996 29.045 veri 3
  python3 tools/build_satellite.py src/data/uydu.jpg
  curl -o veri/dem.tif https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N40_00_E029_00_DEM/Copernicus_DSM_COG_10_N40_00_E029_00_DEM.tif
  python3 tools/build_data.py veri/osm.pkl src/data/kadikoy.json src/data/uydu.jpg veri/dem.tif

Koordinatlar: merkeze göre desimetre tam sayı, x doğu, y kuzey.
"""
import collections, json, math, pickle, random, sys
import numpy as np
from PIL import Image
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import linemerge, polygonize, unary_union
from shapely.validation import make_valid

LAT0, LON0 = 40.987, 29.0315
S, W, N, E = 40.978, 29.018, 40.996, 29.045
KX, KY = 111320 * math.cos(math.radians(LAT0)), 111050

CLASSES = {  # yol türü -> (sınıf, genişlik m)
    "primary": (0, 14), "secondary": (1, 11), "tertiary": (2, 9),
    "residential": (3, 7), "unclassified": (3, 7), "living_street": (3, 6),
    "service": (4, 4.5), "pedestrian": (5, 6), "footway": (6, 2.5), "path": (6, 2),
    "cycleway": (6, 2.5), "steps": (7, 2.5),
}
for k in ("primary", "secondary", "tertiary"):
    CLASSES[k + "_link"] = (CLASSES[k][0], 7)

NOT_HOUSING = {"mosque", "church", "school", "industrial", "roof", "construction", "garage", "garages",
               "train_station", "kiosk", "service", "stadium", "grandstand", "university", "hangar"}
AREA_LABELS = {"Kadıkoy Kız Teknik ve Meslek Lisesi": "Kadıköy Kız Teknik ve Meslek Lisesi", "Kadıköy Belediyesi": "Belediye yanındaki park",
               "Kadıköy Belediyesi Gençlik Merkezi": "Gençlik Merkezi parkı",
               "Moda Sahil Park": "Moda Sahil Parkı (batı)", "Moda Sahil Parkı": "Moda Sahil Parkı (doğu)"}

FOOD = {"restaurant", "cafe", "bar", "pub", "fast_food", "pharmacy", "bank", "ice_cream"}
LANDMARKS = [  # haritada yön bulduran yerler; konumlar aynı adlı OSM kayıtlarından
    ("Boğa Heykeli", 40.99049, 29.02921), ("Kadıköy İskelesi", 40.99312, 29.02264), ("Haldun Taner Sahnesi", 40.99188, 29.02303),
    ("Süreyya Operası", 40.98790, 29.02874), ("Şükrü Saracoğlu Stadyumu", 40.98816, 29.03575), ("Moda İskelesi", 40.97893, 29.02519),
    ("Söğütlüçeşme Garı", 40.99065, 29.03791), ("Kadıköy Belediyesi", 40.99311, 29.03672)]
SERVICES = [("Medicana Hastanesi", 40.98547, 29.03785, 2), ("Florence Nightingale Hastanesi", 40.98166, 29.04153, 2),
            ("Kadıköy İtfaiyesi", 40.99143, 29.03364, 3)]
FLAT, TILED, DOME = 0, 1, 2  # çatı türü
WINDOWS, BLIND, HIDDEN, SHOP = "0123"  # duvar türü

def xy(p): return ((p[1] - LON0) * KX, (p[0] - LAT0) * KY)
def dm(pts): return [round(v * 10) for p in pts for v in p[:2]]

class Satellite:
    """Uydu resminden harita noktasının rengi."""
    def __init__(self, path, x0, y0, x1, y1):
        self.im = Image.open(path).convert("RGB"); self.px = self.im.load()
        self.x0, self.y1 = x0, y1
        self.sx, self.sy = self.im.width / (x1 - x0), self.im.height / (y1 - y0)
    def at(self, x, y):
        i = min(self.im.width - 1, max(0, int((x - self.x0) * self.sx)))
        j = min(self.im.height - 1, max(0, int((self.y1 - y) * self.sy)))
        return self.px[i, j]
    def mean(self, g):
        """Ayak izinin içindeki ortalama renk; kenardaki karışık pikseller mümkünse atlanır."""
        core = g.buffer(-1.5)
        core = g if core.is_empty else core
        a, b, c, d = core.bounds
        pts = [(x, y) for i in range(5) for j in range(5) if core.contains(Point(x := a + (i + .5) * (c - a) / 5, y := b + (j + .5) * (d - b) / 5))]
        cs = [self.at(*p) for p in pts or [core.representative_point().coords[0]]]
        return [sum(v) / len(cs) for v in zip(*cs)]

class Ground:
    """Copernicus DEM GLO-30 yükseklikleri. Yüzey modelidir: ağaç ve çatıları da görür, bu yüzden alanın alçak beşte biri zemin sayılır."""
    def __init__(self, path):
        import rasterio
        with rasterio.open(path) as ds: self.z, self.t = ds.read(1), ds.transform

    def at(self, x, y):
        return float(self.z[int((LAT0 + y / KY - self.t.f) / self.t.e), int((LON0 + x / KX - self.t.c) / self.t.a)])

    def under(self, g):
        a, b, c, d = g.bounds
        v = [self.at(x, y) for x in np.arange(a, c, 12) for y in np.arange(b, d, 12) if g.contains(Point(x, y))]
        return round(float(np.percentile(v, 20)), 1)

def main(src, out, photo, dem):
    ground = Ground(dem)
    nodes, ways, rels, ntags, latest = pickle.load(open(src, "rb"))
    P = {i: xy(p) for i, p in nodes.items()}
    x0, y0 = xy((S, W)); x1, y1 = xy((N, E))
    frame = box(x0, y0, x1, y1)
    inside = lambda p: x0 <= p[0] <= x1 and y0 <= p[1] <= y1
    sat = Satellite(photo, x0, y0, x1, y1)
    names, name_ix = [], {}
    def nm(s):
        if not s: return -1
        if s not in name_ix: name_ix[s] = len(names); names.append(s)
        return name_ix[s]

    # --- yürüme ağı ---
    runs, use = [], collections.Counter()
    for nd, t in ways.values():
        c = CLASSES.get(t.get("highway"))
        walk = t.get("foot") in ("yes", "designated", "permissive")  # yaya izni genel yasaktan önce gelir
        if not c or t.get("foot") == "no" or (not walk and t.get("access") in ("no", "private")): continue
        run = []
        for i in [x for x in nd if x in P] + [None]:
            if i is not None and inside(P[i]): run.append(i); continue
            if len(run) > 1:
                runs.append((run, c, t.get("name")))
                use.update(run); use[run[0]] += 1; use[run[-1]] += 1
            run = []
    raw = []
    for run, c, name in runs:
        a = 0
        for k in range(1, len(run)):
            if use[run[k]] > 1 or k == len(run) - 1:
                seg = run[a:k + 1]; a = k
                if seg[0] == seg[-1]:
                    m = len(seg) // 2
                    raw += [(seg[:m + 1], c, name), (seg[m:], c, name)]
                else: raw.append((seg, c, name))
    adj = collections.defaultdict(set)
    for seg, _, _ in raw: adj[seg[0]].add(seg[-1]); adj[seg[-1]].add(seg[0])
    seen, best = set(), set()
    for s in adj:
        if s in seen: continue
        comp, st = {s}, [s]
        while st:
            for v in adj[st.pop()]:
                if v not in comp: comp.add(v); st.append(v)
        seen |= comp
        if len(comp) > len(best): best = comp
    ids = {n: k for k, n in enumerate(sorted(best))}
    edges, kept, lost = [], 0, 0
    for seg, (cls, width), name in raw:
        line = LineString([P[i] for i in seg])
        if line.length < 0.05: line_ok = False
        else: line_ok = True
        if seg[0] not in ids: lost += line.length; continue
        kept += line.length
        pts = list(line.simplify(0.4).coords) if line_ok else [P[seg[0]], P[seg[-1]]]
        edges.append([ids[seg[0]], ids[seg[-1]], cls, round(width * 10), nm(name), dm(pts)])

    # --- kıyı: kara çizginin solunda ---
    coast = linemerge([LineString([P[i] for i in nd if i in P]) for nd, t in ways.values()
                       if t.get("natural") == "coastline" and sum(i in P for i in nd) > 1])
    parts = list(coast.geoms) if hasattr(coast, "geoms") else [coast]
    main_coast = max(parts, key=lambda g: g.length)
    cc = list(main_coast.coords); far = x1 + 1500
    land = make_valid(Polygon(cc + [(far, cc[-1][1]), (far, cc[0][1])]))
    if hasattr(land, "geoms"): land = max((g for g in land.geoms if g.geom_type == "Polygon"), key=lambda g: g.area)

    # Harita, kenarları kesilmiş bir maket gibi çizilir: her şey çerçeveye kırpılır.
    def clipped(g, tol):
        g = g.intersection(frame)
        gs = [q for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon" and q.area > 20]
        return [dm(list(q.simplify(tol).exterior.coords)[:-1]) for q in gs]

    # --- alan çokgenleri ---
    def poly(nd):
        p = [P[i] for i in nd if i in P]
        if len(p) < 4 or nd[0] != nd[-1]: return None
        g = make_valid(Polygon(p))
        if hasattr(g, "geoms"):
            g = max((q for q in g.geoms if q.geom_type == "Polygon"), key=lambda q: q.area, default=None)
        return g
    greens, water, blds, areas, plazas = [], [], [], [], []

    def gather(g, t):
        """Toplanma alanı sayılacak kadar büyük park ve okullar; özel okullar her zaman açık olmayabileceğinden alınmaz."""
        park = t.get("leisure") == "park" and g.area >= 4000
        school = t.get("amenity") == "school" and g.area >= 3500 and "Özel" not in t.get("name", "")
        if (park or school) and frame.contains(g.centroid):
            areas.append((g, t.get("name") or "Adsız park", "park" if park else "okul"))

    bways = [(nd, t, []) for nd, t in ways.values() if "building" in t]
    for m, t in rels.values():
        if "building" in t:
            inner = [g for k, r, role in m if k == "way" and role == "inner" and r in ways and (g := poly(ways[r][0]))]
            bways += [(ways[r][0], t, inner) for k, r, role in m if k == "way" and role == "outer" and r in ways]
    found = []
    for nd, t, inner in bways:
        g = poly(nd)
        if g is None or g.area < 8 or not inside(g.centroid.coords[0]): continue
        if t["building"] in ("roof", "construction"): continue
        try: lv = float(t.get("building:levels", "").split(";")[0])
        except ValueError: lv = 0
        found.append((orient(g.simplify(0.35)), t, lv, [h for h in inner if g.contains(h)]))
    known = [(g.centroid.x, g.centroid.y, g.area, lv) for g, _, lv, _ in found if lv > 0 and g.area >= 35]

    def levels(g, t, lv):
        """Etiket yoksa en yakın, benzer büyüklükteki 5 etiketli binanın ortancası.
        Etiketli binalarda birini saklayıp tahmin edince ortalama hata 0,9 kat çıkıyor."""
        if lv > 0: return lv
        a = g.area
        if t["building"] in ("mosque", "church", "kiosk", "garage", "service"): return 2 if a > 60 else 1
        if a < 35: return 1
        c = g.centroid
        near = sorted(known, key=lambda k: math.hypot(k[0] - c.x, k[1] - c.y) * (1 + abs(math.log(a / k[2]))))[:5]
        return sorted(k[3] for k in near)[2]

    pois = [Point(P[i]) for i, t in ntags.items() if ("shop" in t or t.get("amenity") in FOOD) and inside(P[i])]
    shapes = [g for g, *_ in found]
    tree = STRtree(shapes)
    with_shop = {int(j) for p in pois for j in tree.query(p.buffer(3)) if shapes[j].distance(p) < 2}
    with_shop |= {i for i, (_, t, *_) in enumerate(found) if "shop" in t or t.get("amenity") in FOOD}
    road_lines = [LineString([(q[k] / 10, q[k + 1] / 10) for k in range(0, len(q), 2)]) for *_, q in edges]
    road_tree = STRtree(road_lines)
    heights = []
    for g, t, lv, _ in found:
        try: h = float(t.get("height", "").replace("m", ""))
        except ValueError: h = 0
        heights.append(30 if t["building"] == "stadium" else h or levels(g, t, lv) * 3.1 + (4 if t["building"] in ("mosque", "church") else 0.6))

    def wall_kinds(i):
        """Bitişik duvar penceresizdir; komşusundan alçaksa hiç görünmez. Dükkânlı binanın yola bakan yüzü vitrindir."""
        c, kinds = list(shapes[i].exterior.coords), ""
        for (ax, ay), (bx, by) in zip(c, c[1:]):
            L = math.hypot(bx - ax, by - ay) or 1
            nx, ny, mx, my = (by - ay) / L, -(bx - ax) / L, (ax + bx) / 2, (ay + by) / 2
            q = Point(mx + nx * 0.8, my + ny * 0.8)
            touching = [int(j) for j in tree.query(q) if j != i and shapes[j].contains(q)]
            if touching: kinds += HIDDEN if max(heights[j] for j in touching) >= heights[i] else BLIND
            elif i in with_shop and L > 2.5 and len(road_tree.query(LineString([(mx, my), (mx + nx * 13, my + ny * 13)]), predicate="intersects")): kinds += SHOP
            else: kinds += WINDOWS
        return kinds

    for i, (g, t, lv, inner) in enumerate(found):
        r, gr, bl = sat.mean(g)
        mosque = t["building"] == "mosque" or t.get("religion") == "muslim"
        shape = t.get("roof:shape")
        tiled = shape in ("hipped", "gabled") or (shape != "flat" and r > 1.22 * gr and r > 1.35 * bl)
        housing = 0 if t["building"] in NOT_HOUSING or g.area < 35 or "religion" in t else 1
        blds.append([round(heights[i] * 10), round(levels(g, t, lv) * 10), housing, dm(list(g.exterior.coords)[:-1]),
                     [dm(list(h.simplify(0.35).exterior.coords)[:-1]) for h in inner],
                     DOME if mosque else TILED if tiled else FLAT, round(r) << 16 | round(gr) << 8 | round(bl), wall_kinds(i)])
    tagged = sum(lv > 0 for _, _, lv, _ in found)
    for nd, t in ways.values():
        g = poly(nd)
        if g is None or not g.intersects(frame): continue
        if t.get("natural") == "water": water += clipped(g, 0.5)
        elif t.get("leisure") in ("park", "garden", "pitch", "playground") or t.get("landuse") in ("grass", "forest", "cemetery") or t.get("natural") == "wood":
            kind = 1 if t.get("leisure") == "pitch" else 0
            if g.area > 60: greens += [[kind, q] for q in clipped(g, 0.5)]
        elif t.get("highway") == "pedestrian" and t.get("area") == "yes": plazas += clipped(g, 0.4)
        gather(g, t)
    for m, t in rels.values():  # sınırı birden çok çizgiden oluşan park ve okullar
        if t.get("leisure") != "park" and t.get("amenity") != "school": continue
        lines = [LineString([P[i] for i in ways[r][0] if i in P]) for k, r, role in m
                 if k == "way" and role in ("outer", "") and r in ways and sum(i in P for i in ways[r][0]) > 1]
        for g in polygonize(unary_union(lines)) if lines else []: gather(g, t)
    npos = {k: Point(P[i]) for i, k in ids.items()}
    aout = []
    for g, name, kind in sorted(areas, key=lambda a: -a[0].area):
        near = g.buffer(12)
        src_nodes = [k for k, p in npos.items() if near.contains(p)] or [min(npos, key=lambda k: npos[k].distance(g))]
        c = g.representative_point()
        aout.append({"name": AREA_LABELS.get(name, name), "kind": kind, "m2": round(g.area),
                     "coastal": g.distance(main_coast) < 50, "elev": ground.under(g), "c": dm([(c.x, c.y)]), "src": src_nodes,
                     "poly": max(clipped(g, 0.5), key=len)})
    places = []
    for i, t in ntags.items():
        if t.get("place") in ("suburb", "neighbourhood", "quarter") and "name" in t and inside(P[i]):
            places.append([t["name"], *dm([P[i]]), 0])

    # --- ağaçlar: haritadaki tekil ağaçlar ve uydu resmindeki koyu yeşil yerler ---
    rnd = random.Random(1)
    busy = STRtree(shapes); wet = unary_union([Polygon([(q[k] / 10, q[k + 1] / 10) for k in range(0, len(q), 2)]) for q in water])
    turf = unary_union([Polygon([(q[k] / 10, q[k + 1] / 10) for k in range(0, len(q), 2)]).buffer(0) for kind, q in greens if kind == 1])
    trees = [P[i] for i, t in ntags.items() if t.get("natural") == "tree" and inside(P[i])]
    y = y0 + 4
    while y < y1 - 4:
        x = x0 + 4
        while x < x1 - 4:
            px, py = x + rnd.uniform(-3, 3), y + rnd.uniform(-3, 3); x += 7.5
            r, gr, bl = sat.at(px, py)
            if not (gr > r * 1.06 and gr > bl * 1.12 and 28 < gr < 125): continue
            p = Point(px, py)
            if any(shapes[j].distance(p) < 1.5 for j in busy.query(p.buffer(2))): continue
            if any(road_lines[j].distance(p) < edges[j][3] / 20 + 1 for j in road_tree.query(p.buffer(9))): continue
            if not land.contains(p) or wet.contains(p) or turf.contains(p): continue
            trees.append((px, py))
        y += 7.5

    # --- raylar ve yaya geçitleri ---
    rails, crossings = [], []
    for nd, t in ways.values():
        if t.get("railway") in ("rail", "tram") and t.get("tunnel") != "yes":
            q = LineString([P[i] for i in nd if i in P]).intersection(frame)
            rails += [dm(list(k.simplify(0.3).coords)) for k in getattr(q, "geoms", [q]) if k.geom_type == "LineString" and k.length > 5]
        cls = CLASSES.get(t.get("highway"))
        if not cls or cls[0] > 3: continue
        for k, i in enumerate(nd):
            c = ntags.get(i, {})
            if c.get("highway") != "crossing" or c.get("crossing") == "unmarked" or not inside(P[i]): continue
            a, b = P[nd[max(0, k - 1)]], P[nd[min(len(nd) - 1, k + 1)]]
            crossings.append([*dm([P[i]]), round(math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))), round(cls[1] * 10)])

    places += [[name, *dm([xy((la, lo))]), 1] for name, la, lo in LANDMARKS]
    places += [[name, *dm([xy((la, lo))]), kind] for name, la, lo, kind in SERVICES]
    npts = [0] * (2 * len(ids))
    for i, k in ids.items(): npts[2 * k], npts[2 * k + 1] = (round(v * 10) for v in P[i])
    data = {"meta": {"place": "Kadıköy, İstanbul", "date": latest[:10], "bounds": dm([(x0, y0), (x1, y1)]), "origin": [LAT0, LON0], "perDegree": [round(KX, 1), round(KY, 1)],
                     "buildings": len(blds), "buildingsWithLevels": tagged},
            "names": names, "nodes": npts, "edges": edges, "buildings": blds,
            "land": clipped(land, 0.6), "greens": greens, "water": water,
            "plazas": plazas, "areas": aout, "places": places,
            "trees": dm(trees), "rails": rails, "crossings": crossings}
    json.dump(data, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"düğüm {len(ids)}, yol parçası {len(edges)}, ağ {kept/1000:.1f} km, bağlantısız atılan {lost/1000:.1f} km")
    print(f"bina {len(blds)}, kat etiketli {tagged}, konut sayılan {sum(b[2] for b in blds)}")
    print("kıyı parçaları", [round(g.length) for g in parts], "kara km2", round(land.area / 1e6, 2))
    for a in aout: print(f"  {a['name']} | {a['kind']} | {a['m2']} m2 | kıyı {a['coastal']} | rakım {a['elev']} m | giriş {len(a['src'])}")
    print(f"kiremit {sum(b[5] == 1 for b in blds)}, dükkânlı {len(with_shop)}, ağaç {len(trees)}, ray {len(rails)}, yaya geçidi {len(crossings)}")
    print("kat dağılımı", sorted(collections.Counter(round(b[1] / 10) for b in blds).items()), "duvar", collections.Counter("".join(b[7] for b in blds)))

if __name__ == "__main__": main(*sys.argv[1:5])
