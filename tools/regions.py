"""Haritanın bölgeleri. İlçenin tamamı tek haritaya sığmaz: eski telefonlar ağırlaşır, sokaklar okunmaz.

Bölgeler üst üste biner: ilçedeki her ev, en az bir bölgede çevresindeki yaklaşık 500 metreyle birlikte görünür.
Sıra önemlidir, ilk bölge konum bilinmiyorken açılandır.
"""
import math

REGIONS = {  # kimlik: (ad, güney, batı, kuzey, doğu)
    "merkez": ("Merkez, Moda, Yeldeğirmeni", 40.9735, 29.0180, 40.9985, 29.0505),
    "kosuyolu": ("Koşuyolu, Acıbadem, Hasanpaşa", 40.9900, 29.0170, 41.0135, 29.0530),
    "goztepe": ("Fikirtepe, Eğitim, Dumlupınar", 40.9755, 29.0385, 41.0050, 29.0745),
    "fenerbahce": ("Fenerbahçe, Göztepe, Caddebostan", 40.9630, 29.0325, 40.9840, 29.0710),
    "sahrayicedit": ("Merdivenköy, Sahrayıcedit", 40.9770, 29.0625, 40.9960, 29.0940),
    "erenkoy": ("Erenköy, 19 Mayıs, Suadiye", 40.9565, 29.0600, 40.9860, 29.0995),
    "bostanci": ("Bostancı, Kozyatağı", 40.9510, 29.0715, 40.9785, 29.1105),
}
KY = 111050  # m, bir derece enlem

class Region:
    def __init__(self, key):
        self.key = key
        self.name, self.S, self.W, self.N, self.E = REGIONS[key]
        self.lat, self.lon = (self.S + self.N) / 2, (self.W + self.E) / 2  # (0,0) noktası haritanın tam ortası olmalı
        self.kx, self.ky = 111320 * math.cos(math.radians(self.lat)), KY
    def xy(self, lat, lon): return ((lon - self.lon) * self.kx, (lat - self.lat) * self.ky)
    def earth(self, x, y): return (self.lat + y / self.ky, self.lon + x / self.kx)
