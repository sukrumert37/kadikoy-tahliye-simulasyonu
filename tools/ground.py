"""Zemin yüksekliği: Copernicus DEM GLO-30'dan bina etkisi çıkarılmış yükseklik ızgarası.

DEM bir yüzey modelidir, 30 m'lik pikselde çatıların payı da vardır: gerçek zemin DEM'den alçaktır. Bu payı
haritadaki binalarla karşılaştırıp bölge bölge kestirmek 0,06 ile 0,23 arasında, zayıf ilişkili (0,06-0,20) sonuçlar
verdi. Bu yüzden her yerde en büyüğü kullanılır: zemini yüksek sanmak, alçak sanmaktan tehlikelidir ve aynı yer
her bölge haritasında aynı yükseklikte çıkar. Kalan yanılma birkaç metredir; sonuç yalnızca "alçakta mı" sorusu içindir.
"""
import numpy as np, rasterio
from rasterio.merge import merge
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
from scipy.ndimage import binary_closing, gaussian_filter, label, map_coordinates
from shapely.geometry import shape
from shapely.ops import unary_union

CELL = 10  # m
SHARE = .23  # bina yüksekliğinin DEM'e karışan payı
SPECK = 4000  # m2: bundan küçük tek başına çukurlar ölçüm gürültüsüdür

class Ground:
    def __init__(self, path, buildings, land, frame, latlon, margin=300):
        """buildings: [(çokgen, yükseklik)], koordinatlar metre; latlon: metre → (enlem, boylam)."""
        x0, y0, x1, y1 = frame.buffer(margin).bounds
        self.x0, self.y1 = x0, y1
        self.w, self.h = int((x1 - x0) / CELL), int((y1 - y0) / CELL)
        self.t = from_origin(x0, y1, CELL, CELL)
        X, Y = np.meshgrid(x0 + (np.arange(self.w) + .5) * CELL, y1 - (np.arange(self.h) + .5) * CELL)
        lat, lon = latlon(X, Y)
        tiles = [rasterio.open(p) for p in path.split(",")]  # her dosya bir derecelik karedir; üst üste konur
        # Sınırlar dosyanın kendi nokta ızgarasına oturtulur. Oturtulmazsa merge() en yakın noktayı alıp resmi
        # yarım noktaya (yaklaşık 15-20 m) kadar kaydırır; yamaçta bu 10 m'yi bulan yükseklik hatasıdır.
        t0 = tiles[0].transform
        assert all(abs(t.transform.a - t0.a) < 1e-12 and abs(t.transform.e - t0.e) < 1e-12 for t in tiles), "yükseklik dosyalarının ızgarası farklı"
        col = lambda v, up: t0.c + (np.ceil if up else np.floor)((v - t0.c) / t0.a) * t0.a
        row = lambda v, up: t0.f + (np.floor if up else np.ceil)((v - t0.f) / t0.e) * t0.e
        dem, dt = merge(tiles, bounds=(col(lon.min() - .01, False), row(lat.min() - .01, False), col(lon.max() + .01, True), row(lat.max() + .01, True)))
        for t in tiles:  # birleşik resim her dosyayla birebir aynı olmalı
            rows = np.arange(dem.shape[1])[::7] + round((dt.f - t.transform.f) / t0.e)
            cols = np.arange(dem.shape[2])[::7] + round((dt.c - t.transform.c) / t0.a)
            y, x = (rows >= 0) & (rows < t.height), (cols >= 0) & (cols < t.width)
            assert np.array_equal(dem[0][::7, ::7][np.ix_(y, x)], t.read(1)[np.ix_(rows[y], cols[x])]), "yükseklik resmi kaymış"
        z = map_coordinates(dem[0].astype(float), [(lat - dt.f) / dt.e - .5, (lon - dt.c) / dt.a - .5], order=1, mode="nearest")
        assert np.isfinite(z).all() and dem[0].min() > -100, "yükseklik dosyaları bölgeyi kaplamıyor"
        fine = from_origin(x0, y1, CELL / 4, CELL / 4)
        tall = rasterize(((g, h) for g, h in buildings), (self.h * 4, self.w * 4), transform=fine, dtype="float32")
        bulk = gaussian_filter(tall.reshape(self.h, 4, self.w, 4).mean(axis=(1, 3)).astype(float), 1.2)
        dry = rasterize([land], (self.h, self.w), transform=self.t).astype(bool)
        g = np.where(dry, z - SHARE * bulk, 0)
        weight = gaussian_filter(dry.astype(float), 2)
        self.z = np.where(dry, gaussian_filter(g, 2) / np.maximum(weight, .05), 0)
        self.dry = dry
        self.shore = rasterize([land], (self.h, self.w), transform=self.t, all_touched=True).astype(bool)  # iskele, mendirek gibi ince kıyılar da

    def at(self, x, y):
        i, j = int((self.y1 - y) / CELL), int((x - self.x0) / CELL)
        return float(self.z[min(self.h - 1, max(0, i)), min(self.w - 1, max(0, j))])

    def under(self, g):
        """Alanın zemini: içindeki hücrelerin ortancası."""
        m = rasterize([g], (self.h, self.w), transform=self.t, all_touched=True).astype(bool) & self.dry
        assert m.any(), "alan karada değil"
        return round(float(np.median(self.z[m])), 1)

    def low(self, limit):
        """`limit` metreden alçak kara. Denizle bağlantısı aranmaz: dere, bölge çerçevesinin dışında denize ulaşabilir."""
        m = binary_closing((self.z < limit) & self.shore, iterations=2) & self.shore
        parts, n = label(m)
        m &= np.bincount(parts.ravel(), minlength=n + 1)[parts] * CELL ** 2 >= SPECK
        return unary_union([shape(s).buffer(0) for s, v in shapes(m.astype("uint8"), m, transform=self.t) if v])

    def grid(self, frame, step):
        """Çerçeve içi yükseklikler, tam metre; soldan sağa, güneyden kuzeye."""
        x0, y0, x1, y1 = frame.bounds
        nx, ny = int((x1 - x0) / step) + 1, int((y1 - y0) / step) + 1
        return {"step": step, "nx": nx, "z": [round(self.at(x0 + i * step, y0 + j * step)) for j in range(ny) for i in range(nx)]}
