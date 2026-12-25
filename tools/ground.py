"""Zemin yüksekliği: Copernicus DEM GLO-30'dan bina etkisi çıkarılmış yükseklik ızgarası.

DEM bir yüzey modelidir, 30 m'lik pikselde çatıların payı da vardır. Bu pay, haritadaki binaların
(kapladığı alan × yükseklik) piksel ortalamasıyla karşılaştırılıp en küçük karelerle bulunur ve çıkarılır.
Kalan yanılma birkaç metredir; bu yüzden sonuç yalnızca "alçakta mı" sorusu için kullanılır.
"""
import numpy as np, rasterio
from rasterio.merge import merge
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
from scipy.ndimage import binary_closing, binary_opening, gaussian_filter, label, map_coordinates
from shapely.geometry import shape
from shapely.ops import unary_union

CELL = 10  # m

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
        dem, dt = merge(tiles, bounds=(lon.min() - .01, lat.min() - .01, lon.max() + .01, lat.max() + .01))
        z = map_coordinates(dem[0].astype(float), [(lat - dt.f) / dt.e - .5, (lon - dt.c) / dt.a - .5], order=1, mode="nearest")
        assert np.isfinite(z).all() and dem[0].min() > -100, "yükseklik dosyaları bölgeyi kaplamıyor"
        fine = from_origin(x0, y1, CELL / 4, CELL / 4)
        tall = rasterize(((g, h) for g, h in buildings), (self.h * 4, self.w * 4), transform=fine, dtype="float32")
        bulk = gaussian_filter(tall.reshape(self.h, 4, self.w, 4).mean(axis=(1, 3)).astype(float), 1.2)
        dry = rasterize([land], (self.h, self.w), transform=self.t).astype(bool)
        ok = dry & (np.abs(X) < (x1 - x0) / 2 - margin) & (np.abs(Y) < (y1 - y0) / 2 - margin)
        high = lambda a: a - gaussian_filter(a, 9)
        a, b = high(bulk)[ok], high(z)[ok]
        self.share = float((a * b).sum() / (a * a).sum())
        self.fit = float(np.corrcoef(a, b)[0, 1])
        g = np.where(dry, z - self.share * bulk, 0)
        weight = gaussian_filter(dry.astype(float), 2)
        self.z = np.where(dry, gaussian_filter(g, 2) / np.maximum(weight, .05), 0)
        self.dry = dry

    def at(self, x, y):
        i, j = int((self.y1 - y) / CELL), int((x - self.x0) / CELL)
        return float(self.z[min(self.h - 1, max(0, i)), min(self.w - 1, max(0, j))])

    def under(self, g):
        """Alanın zemini: içindeki hücrelerin ortancası."""
        m = rasterize([g], (self.h, self.w), transform=self.t, all_touched=True).astype(bool) & self.dry
        assert m.any(), "alan karada değil"
        return round(float(np.median(self.z[m])), 1)

    def low(self, limit, sea):
        """`limit` metreden alçak ve denizle ya da dereyle arasında yüksek yer olmayan kara parçaları."""
        m = binary_opening(binary_closing((self.z < limit) & self.dry, iterations=2), iterations=2) & self.dry
        parts, n = label(m | rasterize([sea], (self.h, self.w), transform=self.t).astype(bool))
        wet = np.bincount(parts[~self.dry], minlength=n + 1); wet[0] = 0
        m &= parts == wet.argmax()
        return unary_union([shape(s).buffer(0) for s, v in shapes(m.astype("uint8"), m, transform=self.t) if v])

    def grid(self, frame, step):
        """Çerçeve içi yükseklikler, tam metre; soldan sağa, güneyden kuzeye."""
        x0, y0, x1, y1 = frame.bounds
        nx, ny = int((x1 - x0) / step) + 1, int((y1 - y0) / step) + 1
        return {"step": step, "nx": nx, "z": [round(self.at(x0 + i * step, y0 + j * step)) for j in range(ny) for i in range(nx)]}
