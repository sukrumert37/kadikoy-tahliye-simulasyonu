#!/usr/bin/env python3
"""OSM verisini simülasyonun kullandığı tek JSON dosyasına çevirir.

  python3 tools/fetch_osm.py 40.978 29.018 40.996 29.045 veri 3
  python3 tools/build_data.py veri/osm.pkl src/data/kadikoy.json

Koordinatlar: merkeze göre desimetre tam sayı, x doğu, y kuzey.
"""
import collections, json, math, pickle, sys
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import linemerge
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
AREA_LABELS = {"Kadıköy Belediyesi": "Belediye yanındaki park",
               "Kadıköy Belediyesi Gençlik Merkezi": "Gençlik Merkezi parkı",
               "Moda Sahil Park": "Moda Sahil Parkı (batı)", "Moda Sahil Parkı": "Moda Sahil Parkı (doğu)"}

def xy(p): return ((p[1] - LON0) * KX, (p[0] - LAT0) * KY)
def dm(pts): return [round(v * 10) for p in pts for v in p[:2]]

def main(src, out):
    nodes, ways, rels, ntags, latest = pickle.load(open(src, "rb"))
    P = {i: xy(p) for i, p in nodes.items()}
    x0, y0 = xy((S, W)); x1, y1 = xy((N, E))
    frame = box(x0, y0, x1, y1)
    inside = lambda p: x0 <= p[0] <= x1 and y0 <= p[1] <= y1
    names, name_ix = [], {}
    def nm(s):
        if not s: return -1
        if s not in name_ix: name_ix[s] = len(names); names.append(s)
        return name_ix[s]

    # --- yürüme ağı ---
    runs, use = [], collections.Counter()
    for nd, t in ways.values():
        c = CLASSES.get(t.get("highway"))
        if not c or t.get("foot") == "no" or t.get("access") in ("no", "private"): continue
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
    bways = [(nd, t, []) for nd, t in ways.values() if "building" in t]
    for m, t in rels.values():
        if "building" in t:
            inner = [g for k, r, role in m if k == "way" and role == "inner" and r in ways and (g := poly(ways[r][0]))]
            bways += [(ways[r][0], t, inner) for k, r, role in m if k == "way" and role == "outer" and r in ways]
    tagged = 0
    for nd, t, inner in bways:
        g = poly(nd)
        if g is None or g.area < 8 or not inside(g.centroid.coords[0]): continue
        if t["building"] in ("roof", "construction"): continue
        try: lv = float(t.get("building:levels", "").split(";")[0])
        except ValueError: lv = 0
        est = lv <= 0
        if est:
            a = g.area
            lv = 1 if a < 35 else 3 if a < 75 else 5 if a < 900 else 4
            if t["building"] in ("mosque", "church", "kiosk", "garage", "service"): lv = 2 if a > 60 else 1
        else: tagged += 1
        housing = 0 if t["building"] in NOT_HOUSING or g.area < 35 or "religion" in t else 1
        g = g.simplify(0.35)
        blds.append([round(lv * 31 + 10), round(lv * 10), housing, dm(list(g.exterior.coords)[:-1]),
                     [dm(list(h.simplify(0.35).exterior.coords)[:-1]) for h in inner if g.contains(h)]])
    for nd, t in ways.values():
        g = poly(nd)
        if g is None or not g.intersects(frame): continue
        if t.get("natural") == "water": water += clipped(g, 0.5)
        elif t.get("leisure") in ("park", "garden", "pitch", "playground") or t.get("landuse") in ("grass", "forest", "cemetery") or t.get("natural") == "wood":
            kind = 1 if t.get("leisure") == "pitch" else 0
            if g.area > 60: greens += [[kind, q] for q in clipped(g, 0.5)]
        elif t.get("highway") == "pedestrian" and t.get("area") == "yes": plazas += clipped(g, 0.4)
        park = t.get("leisure") == "park" and g.area >= 4000
        school = t.get("amenity") == "school" and g.area >= 3500 and "Özel" not in t.get("name", "")
        if (park or school) and frame.contains(g.centroid):
            areas.append((g, t.get("name") or "Adsız park", "park" if park else "okul"))
    npos = {k: Point(P[i]) for i, k in ids.items()}
    aout = []
    for g, name, kind in sorted(areas, key=lambda a: -a[0].area):
        near = g.buffer(12)
        src_nodes = [k for k, p in npos.items() if near.contains(p)] or [min(npos, key=lambda k: npos[k].distance(g))]
        c = g.representative_point()
        aout.append({"name": AREA_LABELS.get(name, name), "kind": kind, "m2": round(g.area),
                     "coastal": g.distance(main_coast) < 50, "c": dm([(c.x, c.y)]), "src": src_nodes,
                     "poly": max(clipped(g, 0.5), key=len)})
    places = []
    for i, t in ntags.items():
        if t.get("place") in ("suburb", "neighbourhood", "quarter") and "name" in t and inside(P[i]):
            places.append([t["name"], *dm([P[i]])])

    npts = [0] * (2 * len(ids))
    for i, k in ids.items(): npts[2 * k], npts[2 * k + 1] = (round(v * 10) for v in P[i])
    data = {"meta": {"place": "Kadıköy, İstanbul", "date": latest[:10], "bounds": dm([(x0, y0), (x1, y1)]),
                     "buildings": len(blds), "buildingsWithLevels": tagged},
            "names": names, "nodes": npts, "edges": edges, "buildings": blds,
            "land": clipped(land, 0.6), "greens": greens, "water": water,
            "plazas": plazas, "areas": aout, "places": places}
    json.dump(data, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"düğüm {len(ids)}, yol parçası {len(edges)}, ağ {kept/1000:.1f} km, bağlantısız atılan {lost/1000:.1f} km")
    print(f"bina {len(blds)}, kat etiketli {tagged}, konut sayılan {sum(b[2] for b in blds)}")
    print("kıyı parçaları", [round(g.length) for g in parts], "kara km2", round(land.area / 1e6, 2))
    for a in aout: print(f"  {a['name']} | {a['kind']} | {a['m2']} m2 | kıyı {a['coastal']} | giriş {len(a['src'])}")
    print(places)

if __name__ == "__main__": main(*sys.argv[1:3])
