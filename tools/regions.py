"""Haritanın ilçeleri ve bölgeleri. Bir ilçenin tamamı tek haritaya sığmaz: eski telefonlar ağırlaşır, sokaklar okunmaz.

Bölgeler üst üste biner: ilçedeki her ev, en az bir bölgede çevresindeki yaklaşık 500 metreyle birlikte görünür.
Sıra önemlidir, ilk bölge konum bilinmiyorken açılandır.
"""
import math

DISTRICTS = {  # ilçe: resmî alan dosyası (tools içinde). Her bölge haritasında, çerçeveye giren bütün ilçelerin alanları bulunur.
    "Kadıköy": "resmi_alanlar.json",
    "Ataşehir": "resmi_alanlar_atasehir.json",
}
REGIONS = {  # kimlik: (ad, güney, batı, kuzey, doğu)
    "merkez": ("Merkez, Moda, Yeldeğirmeni", 40.9735, 29.0180, 40.9985, 29.0505),
    "kosuyolu": ("Koşuyolu, Acıbadem, Hasanpaşa", 40.9900, 29.0170, 41.0135, 29.0530),
    "goztepe": ("Fikirtepe, Eğitim, Dumlupınar", 40.9755, 29.0385, 41.0050, 29.0745),
    "fenerbahce": ("Fenerbahçe, Göztepe, Caddebostan", 40.9625, 29.0305, 40.9840, 29.0710),
    "sahrayicedit": ("Merdivenköy, Sahrayıcedit", 40.9770, 29.0625, 40.9960, 29.0940),
    "erenkoy": ("Erenköy, 19 Mayıs, Suadiye", 40.9565, 29.0600, 40.9860, 29.0995),
    "bostanci": ("Bostancı, Kozyatağı", 40.9490, 29.0715, 40.9785, 29.1120),
    "ornek": ("Örnek, Esatpaşa, Fetih", 40.9890, 29.0670, 41.0130, 29.0915),
    "mustafakemal": ("Mustafa Kemal, Aşıkveysel", 40.9900, 29.0825, 41.0130, 29.1120),
    "barbaros": ("Barbaros, Yenisahra", 40.9780, 29.0800, 41.0000, 29.1165),
    "ataturk": ("Atatürk, Küçükbakkalköy", 40.9750, 29.1030, 40.9995, 29.1390),
    "icerenkoy": ("İçerenköy", 40.9560, 29.0955, 40.9835, 29.1295),
    "kayisdagi": ("Kayışdağı, İnönü", 40.9685, 29.1200, 40.9945, 29.1580),
    "mevlana": ("Mevlana, Yeni Çamlıca, Yenişehir", 40.9745, 29.1360, 40.9995, 29.1745),
    "ferhatpasa": ("Ferhatpaşa", 40.9700, 29.1610, 40.9965, 29.2080),
}

def degree(lat):
    """Bir derece boylam ve enlemin metre karşılığı (WGS84 elipsoidi)."""
    a, e2, f = 6378137, 0.00669437999014, math.radians(lat)
    w = 1 - e2 * math.sin(f) ** 2
    return math.pi / 180 * a * math.cos(f) / math.sqrt(w), math.pi / 180 * a * (1 - e2) / w ** 1.5

class Region:
    def __init__(self, key):
        self.key = key
        self.name, self.S, self.W, self.N, self.E = REGIONS[key]
        self.lat, self.lon = (self.S + self.N) / 2, (self.W + self.E) / 2  # (0,0) noktası haritanın tam ortası olmalı
        self.kx, self.ky = degree(self.lat)
    def xy(self, lat, lon): return ((lon - self.lon) * self.kx, (lat - self.lat) * self.ky)
    def earth(self, x, y): return (self.lat + y / self.ky, self.lon + x / self.kx)

def main(osm, out):
    """Bölge çerçeveleri ve mahalle sınırları: python3 tools/regions.py veri/osm.pkl src/data/bolgeler.json"""
    import json, pathlib, pickle
    from shapely.geometry import LineString, box
    from shapely.ops import polygonize, unary_union
    nodes, ways, rels, _, _ = pickle.load(open(osm, "rb"))
    def area(members):
        lines = [LineString([nodes[i][::-1] for i in ways[r][0] if i in nodes]) for k, r, role in members if k == "way" and r in ways and sum(i in nodes for i in ways[r][0]) > 1]
        return max(polygonize(unary_union(lines)), key=lambda g: g.area, default=None)
    limits = [(t, m) for m, t in rels.values() if t.get("boundary") == "administrative"]
    districts = [next(g for t, m in limits if t.get("admin_level") == "6" and t.get("name") == d and (g := area(m))) for d in DISTRICTS]
    out_list = []
    for t, m in limits:
        g = area(m) if t.get("admin_level") == "8" else None
        home = [k for k, d in enumerate(districts) if g is not None and d.buffer(1e-5).contains(g.representative_point()) and g.intersection(d).area >= .9 * g.area]
        if not home: continue
        c = g.centroid if g.contains(g.centroid) else g.representative_point()
        out_list.append([t["name"].replace(" Mahallesi", ""), round(c.y, 5), round(c.x, 5), [round(v, 5) for p in list(g.simplify(5e-5).exterior.coords)[:-1] for v in (p[1], p[0])], home[0]])
    order = "abcçdefgğhıijklmnoöprsştuüvyz"
    out_list.sort(key=lambda q: [q[4]] + [order.find(ch) for ch in q[0].replace("İ", "i").replace("I", "ı").lower()])
    # Bölge, çerçevesinin en büyük payı hangi ilçedeyse onundur.
    home = lambda b: max(range(len(districts)), key=lambda k: districts[k].intersection(box(b[1], b[0], b[3], b[2])).area)
    regions = [{"id": k, "name": v[0], "box": list(v[1:]), "district": home(v[1:])} for k, v in REGIONS.items()]
    lists = [json.loads((pathlib.Path(__file__).parent / f).read_text()) for f in DISTRICTS.values()]
    info = [{"name": d, "date": v["tarih"], "url": v["adres"], "areas": len(v["alanlar"]), "points": sum(not a["sinir"] for a in v["alanlar"]),
             "guessed": sum(a["dayanak"] == "eleme" for a in v["alanlar"])} for d, v in zip(DISTRICTS, lists)]
    json.dump({"districts": info, "regions": regions, "quarters": out_list}, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(out_list), "mahalle:", ", ".join(q[0] for q in out_list))

if __name__ == "__main__":
    import sys
    main(*sys.argv[1:3])
