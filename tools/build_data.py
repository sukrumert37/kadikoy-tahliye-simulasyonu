#!/usr/bin/env python3
"""OSM verisini, bir bölge için simülasyonun kullandığı JSON dosyasına çevirir. Bölgeler: tools/regions.py

  python3 tools/fetch_osm.py 40.9490 29.0170 41.0165 29.1150 veri 5
  python3 tools/build_satellite.py merkez veri/merkez.png
  curl -o veri/dem40.tif https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N40_00_E029_00_DEM/Copernicus_DSM_COG_10_N40_00_E029_00_DEM.tif
  curl -o veri/dem41.tif https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N41_00_E029_00_DEM/Copernicus_DSM_COG_10_N41_00_E029_00_DEM.tif
  python3 tools/build_data.py merkez veri/osm.pkl veri/merkez.png veri/dem40.tif,veri/dem41.tif veri/tahliye.jpg src/data/merkez.json src/data/merkez.jpg

Koordinatlar: merkeze göre desimetre tam sayı, x doğu, y kuzey.
"""
import collections, json, math, pathlib, pickle, random, sys
import numpy as np
from PIL import Image, ImageFilter
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import linemerge, polygonize, unary_union
from shapely.validation import make_valid
from ground import Ground
from official_areas import evacuation_roads
from regions import DISTRICTS, REGIONS, Region
from sharpen import sharpen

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
CLOSED_GATE = {"no", "private", "customers", "permit", "residents"}  # bu izinlerle işaretli kapıdan geçilmez
GATES = {"gate", "turnstile", "swing_gate", "wicket_gate", "sliding_gate", "full-height_turnstile"}
# m: bundan alçak yerler tsunamide su altında kalabilecek kadar alçak sayılır. İBB-ODTÜ'nün Kadıköy raporundaki (2020)
# en kötü senaryonun mahalle mahalle su basma oranlarının hepsini karşılayan en küçük sınır; 10 m ikisinde az kalıyordu.
LOW = 12
REACH = 0.72  # yıkılan binanın enkazı sokağa yüksekliğinin bu kadarı yayılır (Elbistan 2023, doi.org/10.3390/su17031254)
MARK = 12  # m, sınırı bilinmeyen alanın işareti
FOOD = {"restaurant", "cafe", "bar", "pub", "fast_food", "pharmacy", "bank", "ice_cream"}
LANDMARKS = [  # haritada yön bulduran yerler; konumlar aynı adlı OSM kayıtlarından
    ("Boğa Heykeli", 40.99049, 29.02921), ("Kadıköy İskelesi", 40.99312, 29.02264), ("Haldun Taner Sahnesi", 40.99188, 29.02303),
    ("Süreyya Operası", 40.98790, 29.02874), ("Şükrü Saracoğlu Stadyumu", 40.98816, 29.03575), ("Moda İskelesi", 40.97893, 29.02519),
    ("Söğütlüçeşme Garı", 40.99065, 29.03791), ("Kadıköy Belediyesi", 40.99311, 29.03672), ("Haydarpaşa Garı", 40.99610, 29.01852),
    ("Müze Gazhane", 40.99649, 29.04304), ("Tepe Nautilus", 40.99962, 29.03151), ("Acıbadem Metro", 41.00233, 29.04440),
    ("Ünalan Metro", 40.99809, 29.06003), ("Göztepe Metro", 40.99409, 29.07061), ("Yenisahra Metro", 40.98459, 29.09043),
    ("Kozyatağı Metro", 40.97539, 29.09968), ("Bostancı Metro", 40.96469, 29.10538), ("Sahrayıcedit Metro", 40.98006, 29.07699),
    ("Feneryolu İstasyonu", 40.97880, 29.04883), ("Göztepe İstasyonu", 40.97921, 29.06263), ("Erenköy İstasyonu", 40.97167, 29.07638),
    ("Suadiye İstasyonu", 40.96048, 29.08441), ("Bostancı İstasyonu", 40.95393, 29.09490), ("Bostancı İskelesi", 40.95180, 29.09422),
    ("Oyuncak Müzesi", 40.97595, 29.07071), ("Kozzy", 40.96933, 29.09181), ("Optimum", 40.98873, 29.08576),
    ("Ataşehir Belediyesi", 40.99740, 29.10051), ("Cumhuriyet Meydanı", 40.99405, 29.10879), ("Ülker Spor Salonu", 40.99291, 29.10485),
    ("Ataşehir Metro", 40.99051, 29.10417), ("Finans Merkezi Metro", 40.99929, 29.11083), ("Küçükbakkalköy Metro", 40.97893, 29.11187),
    ("İçerenköy Metro", 40.97896, 29.12621), ("Kayışdağı Metro", 40.98469, 29.13774), ("Mevlana Metro", 40.99216, 29.15338),
    ("İçerenköy Meydanı", 40.96883, 29.11513), ("Yeditepe Üniversitesi", 40.97162, 29.15124), ("Brandium", 40.98265, 29.13242),
    ("Emaar Square", 41.00310, 29.07086)]
HOSPITAL, FIRE = 2, 3
SERVICES = [("Medicana Hastanesi", 40.98547, 29.03785, HOSPITAL), ("Florence Nightingale Hastanesi", 40.98166, 29.04153, HOSPITAL),
            ("Çağıner Hastanesi", 40.99615, 29.04508, HOSPITAL), ("Göztepe Şehir Hastanesi", 40.98634, 29.05685, HOSPITAL),
            ("Acıbadem Kadıköy Hastanesi", 41.00714, 29.04308, HOSPITAL), ("Medipol Hastanesi", 41.00484, 29.03414, HOSPITAL),
            ("Sultan Abdülhamid Han Hastanesi", 41.00119, 29.02100, HOSPITAL), ("Medical Park Göztepe", 40.98996, 29.07739, HOSPITAL),
            ("Acıbadem Kozyatağı Hastanesi", 40.97668, 29.09307, HOSPITAL), ("Central Hospital", 40.96591, 29.10021, HOSPITAL),
            ("Yeditepe Üniversitesi Hastanesi", 40.96889, 29.10353, HOSPITAL),
            ("Kadıköy İtfaiyesi", 40.99143, 29.03364, FIRE), ("Erenköy İtfaiyesi", 40.97646, 29.06848, FIRE),
            # Ataşehir: yalnızca OpenStreetMap'te acil servisi var diye işaretli olanlar
            ("Fatih Sultan Mehmet Hastanesi", 40.97095, 29.10510, HOSPITAL), ("Acıbadem Ataşehir Hastanesi", 40.99443, 29.12704, HOSPITAL),
            ("Memorial Ataşehir Hastanesi", 40.98425, 29.10697, HOSPITAL), ("Avicenna Hastanesi", 40.97929, 29.10858, HOSPITAL),
            ("Bayındır İçerenköy Hastanesi", 40.96693, 29.11061, HOSPITAL), ("Özel Ataşehir Hastanesi", 40.98612, 29.17563, HOSPITAL),
            ("Ataşehir İtfaiyesi", 40.97931, 29.14710, FIRE), ("Ünalan İtfaiyesi", 41.00176, 29.07226, FIRE)]
FLAT, TILED, DOME = 0, 1, 2  # çatı türü
WINDOWS, BLIND, HIDDEN, SHOP = "0123"  # duvar türü

def yes(t, k): return t.get(k) not in (None, "no")
def passage(t):
    """Depremde kapanması ya da çökmesi en olası geçişler: köprü, tünel, bina altı, üstü kapalı yol, yer altı."""
    layer = t.get("layer", "0")
    return yes(t, "bridge") or yes(t, "tunnel") or yes(t, "covered") or yes(t, "indoor") or t.get("location") == "underground" \
        or t.get("level", "0") != "0" or layer.lstrip("-").isdigit() and int(layer) != 0
def closed_gate(t):
    """Haritada kilitli ya da izinli diye işaretlenmiş kapı."""
    if t.get("barrier") not in GATES | {"lift_gate", "wall", "fence"} or t.get("foot") in ("yes", "designated", "permissive") and t.get("locked") != "yes": return False
    return t.get("locked") == "yes" or t.get("access") in CLOSED_GATE and t["barrier"] in GATES or t.get("foot") in CLOSED_GATE

def dm(pts): return [round(v * 10) for p in pts for v in p[:2]]

class Satellite:
    """Uydu resminden harita noktasının rengi."""
    def __init__(self, im, x0, y0, x1, y1):
        self.im = im; self.px = im.load()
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

def main(region, src, photo, dem, roads_map, out, sharp):
    R = Region(region)
    xy = lambda p: R.xy(*p)
    nodes, ways, rels, ntags, latest = pickle.load(open(src, "rb"))
    P = {i: xy(p) for i, p in nodes.items()}
    x0, y0 = xy((R.S, R.W)); x1, y1 = xy((R.N, R.E))
    frame = box(x0, y0, x1, y1)
    inside = lambda p: x0 <= p[0] <= x1 and y0 <= p[1] <= y1
    raw_photo = Image.open(photo).convert("RGB")
    sat = Satellite(raw_photo.filter(ImageFilter.UnsharpMask(3.2, 130, 1)), x0, y0, x1, y1)
    names, name_ix = [], {}
    def nm(s):
        if not s: return -1
        if s not in name_ix: name_ix[s] = len(names); names.append(s)
        return name_ix[s]

    # --- yürüme ağı ---
    runs, use, shut = [], collections.Counter(), 0
    for nd, t in ways.values():
        c = CLASSES.get(t.get("highway"))
        walk = t.get("foot") in ("yes", "designated", "permissive")  # yaya izni genel yasaktan önce gelir
        if not c or t.get("foot") == "no" or (not walk and t.get("access") in ("no", "private")): continue
        run = []
        for i in [x for x in nd if x in P] + [None]:
            stop = i is not None and closed_gate(ntags.get(i, {}))
            shut += stop
            if i is not None and inside(P[i]) and not stop: run.append(i); continue
            if len(run) > 1:
                runs.append((run, c, t))
                use.update(run); use[run[0]] += 1; use[run[-1]] += 1
            run = []

    # Yolun üstünden geçen köprü ve viyadükler: altından geçmek de köprüden geçmek kadar risklidir. Yolun yalnızca alttan
    # geçen kısmı işaretlensin diye sokak orada bölünür.
    over = []
    for nd, t in ways.values():
        if not yes(t, "bridge") or not ("highway" in t or "railway" in t): continue
        q = [P[i] for i in nd if i in P]
        wide = "railway" in t or t.get("highway") in ("motorway", "trunk", "motorway_link", "trunk_link", "primary", "secondary")
        if len(q) > 1: over.append((LineString(q).buffer(9 if wide else 4, cap_style="flat"), set(nd)))
    over_tree, under, fresh = STRtree([g for g, _ in over]), set(), 0
    for n, (run, c, t) in enumerate(runs):
        line = LineString([P[i] for i in run])
        near = [over[j][0] for j in map(int, over_tree.query(line)) if not over[j][1].intersection(run) and line.intersection(over[j][0]).length > 1]
        if not near or passage(t): continue
        cover, new = unary_union(near), run[:1]
        for i, j in zip(run, run[1:]):
            (ax, ay), (bx, by) = P[i], P[j]
            hit = LineString([(ax, ay), (bx, by)]).intersection(cover) if P[i] != P[j] else Point(ax, ay)
            L = math.hypot(bx - ax, by - ay) or 1
            cuts = sorted({round(math.hypot(x - ax, y - ay), 1) for g in getattr(hit, "geoms", [hit]) if g.geom_type == "LineString" for x, y in g.coords})
            for d in cuts:
                if d < .5 or d > L - .5: use[i if d < .5 else j] = max(use[i if d < .5 else j], 2); continue
                fresh += 1; i2 = f"~{fresh}"; P[i2] = (ax + (bx - ax) * d / L, ay + (by - ay) * d / L); use[i2] = 2; new.append(i2)
            new.append(j)
        runs[n] = (new, c, t); under.add(n)

    raw = []
    for n, (run, c, t) in enumerate(runs):
        if n in under:
            near = [over[j][0] for j in map(int, over_tree.query(LineString([P[i] for i in run]))) if not over[j][1].intersection(run)]
            below = lambda seg: LineString([P[i] for i in seg]).intersection(unary_union(near)).length > 1
        else: below = lambda seg: False
        a = 0
        for k in range(1, len(run)):
            if use[run[k]] > 1 or k == len(run) - 1:
                seg = run[a:k + 1]; a = k
                if seg[0] == seg[-1]:
                    m = len(seg) // 2
                    raw += [(half, c, t, below(half)) for half in (seg[:m + 1], seg[m:])]
                else: raw.append((seg, c, t, below(seg)))
    adj = collections.defaultdict(set)
    for seg, *_ in raw: adj[seg[0]].add(seg[-1]); adj[seg[-1]].add(seg[0])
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
    edges, marks, kept, lost = [], [], 0, 0
    for seg, (cls, width), t, below in raw:
        name = t.get("name")
        line = LineString([P[i] for i in seg])
        if line.length < 0.05: line_ok = False
        else: line_ok = True
        if seg[0] not in ids: lost += line.length; continue
        kept += line.length
        pts = list(line.simplify(0.4).coords) if line_ok else [P[seg[0]], P[seg[-1]]]
        edges.append([ids[seg[0]], ids[seg[-1]], cls, round(width * 10), nm(name), dm(pts)])
        marks.append((1 if passage(t) or below else 0) | (2 if t.get("wheelchair") == "no" else 0)
                     | (4 if any(ntags.get(i, {}).get("barrier") in GATES for i in seg) else 0))

    # --- kıyı: kara çizginin solunda ---
    coast = linemerge([LineString([P[i] for i in nd if i in P]) for nd, t in ways.values()
                       if t.get("natural") == "coastline" and sum(i in P for i in nd) > 1])
    parts = list(coast.geoms) if hasattr(coast, "geoms") else [coast]
    main_coast = max(parts, key=lambda g: g.length)
    cc = list(main_coast.coords); far = x1 + 1500
    top = max(y1, *(p[1] for p in cc)) + 1500  # çizgi kuzeybatıdan güneydoğuya iner; karanın kuzeyi ve doğusu açıktır
    land = make_valid(Polygon(cc + [(far, cc[-1][1]), (far, top), (cc[0][0], top)]))
    if hasattr(land, "geoms"): land = max((g for g in land.geoms if g.geom_type == "Polygon"), key=lambda g: g.area)

    # Harita, kenarları kesilmiş bir maket gibi çizilir: her şey çerçeveye kırpılır.
    def parts_of(g):
        g = g.intersection(frame)
        return [q for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon" and q.area > 20]
    def clipped(g, tol): return [dm(list(q.simplify(tol).exterior.coords)[:-1]) for q in parts_of(g)]
    def with_holes(g, tol): return [[dm(list(r.coords)[:-1]) for r in (q.exterior, *q.interiors) if r.length > 60] for q in (k.simplify(tol) for k in parts_of(g))]

    # --- alan çokgenleri ---
    def poly(nd):
        p = [P[i] for i in nd if i in P]
        if len(p) < 4 or nd[0] != nd[-1]: return None
        g = make_valid(Polygon(p))
        if hasattr(g, "geoms"):
            g = max((q for q in g.geoms if q.geom_type == "Polygon"), key=lambda q: q.area, default=None)
        return g
    greens, water, blds, plazas = [], [], [], []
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
    known = [(g.centroid.x, g.centroid.y, g.area, lv) for g, _, lv, _ in found if 0 < lv <= 20 and g.area >= 35]  # kuleler çevresine örnek olmaz

    def levels(g, t, lv):
        """Etiket yoksa en yakın, benzer büyüklükteki 5 etiketli binanın ortancası; küçük tabana yüksek bina konmaz.
        Etiketli binalarda birini saklayıp tahmin edince ortalama hata küçük binalarda 0,9, bütün ilçede 2,4 kat."""
        if lv > 0: return lv
        a = g.area
        if t["building"] in ("mosque", "church", "kiosk", "garage", "service"): return 2 if a > 60 else 1
        if a < 35: return 1
        c = g.centroid
        near = sorted(known, key=lambda k: math.hypot(k[0] - c.x, k[1] - c.y) * (1 + abs(math.log(a / k[2]))))[:5]
        return min(sorted(k[3] for k in near)[2], max(2, round(a / 18)))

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
        if h < 2.5 or h > 250: h = 0  # yanlış yazılmış yükseklik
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

    # --- zemin, alçak bölge ve resmî toplanma alanları ---
    ground = Ground(dem, list(zip(shapes, heights)), land, frame, R.earth)
    low = ground.low(LOW).intersection(land)
    low = low.buffer(8).buffer(-8).intersection(land)
    lists = {d: json.loads((pathlib.Path(__file__).parent / f).read_text()) for d, f in DISTRICTS.items()}
    works = [g for nd, t in ways.values() if t.get("landuse") == "construction" and (g := poly(nd))]
    npos = {k: Point(P[i]) for i, k in ids.items()}
    streets = {k for e in edges if e[2] != CLASSES["service"][0] for k in e[:2]}
    # İki ilçede de olan adların sonradan gelenine ilçesi eklenir: "Özgürlük Parkı" hangisi, belli olsun.
    named, again = set(), set()
    for v in lists.values(): again |= (here := {a["ad"] for a in v["alanlar"]}) & named; named |= here
    first = next(iter(lists))
    aout, away, placed, used = [], [], [], []
    for home, a in ((d, a) for d, v in lists.items() for a in v["alanlar"]):
        name = a["ad"] if home == first or a["ad"] not in again else f'{a["ad"]} ({home})'
        # Sınırı bilinmeyen alan, belediyenin verdiği noktanın çevresinde küçük bir işarettir; büyüklüğü de bilinmez (m2: 0).
        g = unary_union([Polygon([xy(p) for p in rings[0]], [[xy(p) for p in r] for r in rings[1:]]).buffer(0) for rings in a["sinir"]]) \
            if a["sinir"] else Point(xy(a["igne"])).buffer(MARK)
        # Listede iki mahallede ayrı numarayla yazılan aynı yer bir kez alınır: yoksa yedek diye aynı okul gösterilirdi.
        if any(g.intersection(q).area > .5 * min(g.area, q.area) for q in placed): continue
        placed.append(g)
        part = g.intersection(frame)
        if part.area < .6 * g.area and part.area < 5000:
            if g.distance(frame) < 1500 and a["dayanak"] != "eleme" and "uyari" not in a: away.append([name, *dm([g.centroid.coords[0]])])
            continue
        near = part.buffer(12)
        src_nodes = [k for k, p in npos.items() if near.contains(p)]
        if not src_nodes:
            # Yanında yol yok. En yakın yol arkadaki bir servis yolu olabilir (hastane, site içi); ondan alana girilemeyebilir.
            # Az ötede sokak varsa giriş oraya bağlanır.
            way = lambda ks: min(ks, key=lambda k: npos[k].distance(part))
            closest, street = way(npos), way(streets)
            src_nodes = [street if npos[street].distance(part) < npos[closest].distance(part) + 60 else closest]
        c = max(getattr(part, "geoms", [part]), key=lambda q: q.area).representative_point()
        built = unary_union([shapes[j] for j in tree.query(part)]).intersection(part).area
        if home not in used: used.append(home)
        aout.append({"name": name, "no": a["no"], "kind": a["tur"], "m2": round(g.area - built) if a["sinir"] else 0,
                     "coastal": g.distance(main_coast) < 50, "elev": (elev := ground.under(part)), "low": elev < LOW or low.intersection(part).area > .3 * part.area,
                     **({"note": a["uyari"]} if "uyari" in a else {}), **({"guess": 1} if a["dayanak"] == "eleme" else {}),
                     "c": dm([(c.x, c.y)]), "src": src_nodes, "polys": sorted(clipped(part, 0.5), key=lambda q: -Polygon([(q[k], q[k + 1]) for k in range(0, len(q), 2)]).area)})
        busy = sum(q.intersection(g).area for q in works)
        if busy > .1 * g.area: print("DİKKAT, şantiye:", a["ad"], round(busy / g.area, 2))

    # --- ilçe sınırı: resmî liste yalnızca bu çizginin içini kapsar ---
    covered = []
    for d in DISTRICTS:
        border = next((m for m, t in rels.values() if t.get("boundary") == "administrative" and t.get("admin_level") == "6" and t.get("name") == d), [])
        lines = [LineString([P[i] for i in ways[r][0] if i in P]) for kind, r, _ in border if kind == "way" and r in ways and sum(i in P for i in ways[r][0]) > 1]
        covered += [max(polygonize(unary_union(lines)), key=lambda q: q.area)]
    # Komşu iki ilçenin ortak çizgisi sınır sayılmaz: iki yanındaki alanlar da bu haritadadır.
    district = unary_union(covered)

    edge = unary_union([q.exterior for q in getattr(district, "geoms", [district])]).intersection(frame.intersection(land)).difference(main_coast.buffer(60))
    border_lines = [dm(q.simplify(2).coords) for q in getattr(linemerge(edge) if edge.geom_type == "MultiLineString" else edge, "geoms", [edge]) if q.geom_type == "LineString" and q.length > 40]

    # --- belediyenin haritasındaki tahliye yolları ---
    blue = evacuation_roads(roads_map, R)
    evac = {i for i, (e, line) in enumerate(zip(edges, road_lines)) if e[2] <= 4 and blue(line)}
    for _ in range(6):  # yanlardan değen kısa kalıntılar atılır
        ends = collections.Counter(n for i in evac for n in edges[i][:2])
        stubs = {i for i in evac if road_lines[i].length < 30 and min(ends[n] for n in edges[i][:2]) < 2}
        if not stubs: break
        evac -= stubs
    group = {}
    def root(n):
        while group.setdefault(n, n) != n: n = group[n]
        return n
    for i in evac: group[root(edges[i][0])] = root(edges[i][1])
    size = collections.Counter()
    for i in evac: size[root(edges[i][0])] += road_lines[i].length
    evac = sorted(i for i in evac if size[root(edges[i][0])] > 150)

    # --- yolların enkaz riski: iki yandaki binaların enkazı yolun ortasını ne kadar aşar (0-100) ---
    for e, line, mark in zip(edges, road_lines, marks):
        n = max(1, round(line.length / 8)); total = 0
        for k in range(n):
            p = line.interpolate((k + .5) / n, normalized=True)
            hits = sorted((max(0, 1 - shapes[j].distance(p) / (REACH * heights[j])) for j in map(int, tree.query(p.buffer(30))) if heights[j] > 5), reverse=True)
            total += sum(hits[:2]) / 2
        e += [round(100 * total / n), mark]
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

    # --- uydu resmi: harita çizgileriyle keskinleştirilir, çatı renkleri keskin resimden okunur ---
    ring = lambda q: Polygon([(q[k] / 10, q[k + 1] / 10) for k in range(0, len(q), 2)]).buffer(0)
    street = lambda f: [r.buffer(e[3] / 20 + 0.6) for e, r in zip(edges, road_lines) if f(e[2])]
    roof = lambda f: [g for g, b in zip(shapes, blds) if f(b[5])]
    sharpen(raw_photo, frame, [
        [ring(q) for k, q in greens if k == 0], street(lambda c: c > 4), street(lambda c: c <= 4), [ring(q) for k, q in greens if k == 1],
        [ring(q) for q in water] + parts_of(frame.difference(land)),
        roof(lambda k: k == TILED), roof(lambda k: k != TILED)], shapes, sharp, 74 if region == next(iter(REGIONS)) else 64)
    crisp = Satellite(Image.open(sharp).convert("RGB"), x0, y0, x1, y1)
    for g, b in zip(shapes, blds): b[6] = sum(round(v) << n for v, n in zip(crisp.mean(g), (16, 8, 0)))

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

    for name, la, lo, *kind in LANDMARKS + SERVICES:
        if inside(xy((la, lo))): places.append([name, *dm([xy((la, lo))]), *(kind or [1])])
    npts = [0] * (2 * len(ids))
    for i, k in ids.items(): npts[2 * k], npts[2 * k + 1] = (round(v * 10) for v in P[i])
    # Haritada iki ilçenin alanı varsa iki listenin de tarihi yazılır.
    dates = " ve ".join(lists[d]["tarih"] + (f" ({d})" if len(used) > 1 else "") for d in used)
    data = {"meta": {"region": region, "place": R.name, "date": latest[:10], "official": dates, "bounds": dm([(x0, y0), (x1, y1)]), "origin": [R.lat, R.lon], "perDegree": [round(R.kx, 1), round(R.ky, 1)],
                     "buildings": len(blds), "buildingsWithLevels": tagged},
            "names": names, "nodes": npts, "edges": edges, "buildings": blds,
            "land": clipped(land, 0.6), "greens": greens, "water": water,
            "plazas": plazas, "low": with_holes(low, 3), "ground": ground.grid(frame, 40),
            "areas": aout, "outside": away, "district": clipped(district, 2), "border": border_lines, "evac": evac, "places": places,
            "trees": dm(trees), "rails": rails, "crossings": crossings}
    json.dump(data, open(out, "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    long = lambda bit: sum(l.length for l, k in zip(road_lines, marks) if k & bit) / 1000
    print(f"köprü, tünel ya da alt geçit {long(1):.1f} km, tekerlekli sandalyeye uygun değil {long(2):.1f} km, kapılı {sum(k & 4 > 0 for k in marks)} parça, kapalı kapı {shut}")
    print(f"düğüm {len(ids)}, yol parçası {len(edges)}, ağ {kept/1000:.1f} km, bağlantısız atılan {lost/1000:.1f} km")
    print(f"bina {len(blds)}, kat etiketli {tagged}, konut sayılan {sum(b[2] for b in blds)}")
    print(f"alan {len(aout)}, dışarıda yakın {len(away)}, tahliye yolu {sum(road_lines[i].length for i in evac) / 1000:.1f} km ({len(evac)} parça)")
    print("kıyı parçaları", [round(g.length) for g in parts], "kara km2", round(land.area / 1e6, 2))
    for a in aout: print(f"  {a['no']} {a['name']} | {a['kind']} | {a['m2']} m2 | kıyı {a['coastal']} | rakım {a['elev']} m | alçak {a['low']} | giriş {len(a['src'])}")
    print(f"alçak bölge {low.area / 1e6:.2f} km2")
    print("enkaz riski", np.percentile([e[6] for e in edges], [5, 25, 50, 75, 95]))
    print(f"kiremit {sum(b[5] == 1 for b in blds)}, dükkânlı {len(with_shop)}, ağaç {len(trees)}, ray {len(rails)}, yaya geçidi {len(crossings)}")
    print("kat dağılımı", sorted(collections.Counter(round(b[1] / 10) for b in blds).items()), "duvar", collections.Counter("".join(b[7] for b in blds)))

if __name__ == "__main__": main(*sys.argv[1:8])
