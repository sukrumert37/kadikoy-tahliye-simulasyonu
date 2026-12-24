#!/usr/bin/env python3
"""Sentinel-2 görüntülerinden harita alanının bulutsuz, tek bir uydu resmini üretir.

  python3 tools/build_satellite.py src/data/uydu.jpg [yıl/ay ...]

Tek karenin ayrıntısı 10 m'dir. Çok sayıda kare 2,5 m aralıklı ortak ızgaraya oturtulup ortancası
alınır: bulut, tekne ve pus silinir, kareler arasındaki küçük kaymalar kenarları biraz netleştirir.
Kaynak: AWS Open Data, sentinel-cogs. Lisans: Copernicus Sentinel verisi, atıfla serbest kullanım.
"""
import re, sys, urllib.request
import numpy as np, rasterio
from PIL import Image, ImageFilter
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import from_bounds as window_of
from build_data import S, W, N, E, KX, KY

BUCKET = "https://sentinel-cogs.s3.us-west-2.amazonaws.com"
TILE = "35/T/PF"
STEP = 2.5  # m

def main(out, months):
    w, h = round((E - W) * KX / STEP), round((N - S) * KY / STEP)
    dst = from_bounds(W, S, E, N, w, h)
    stack, used = [], []
    for ym in months:
        y, m = ym.split("/")
        q = f"{BUCKET}/?list-type=2&prefix=sentinel-s2-l2a-cogs/{TILE}/{y}/{int(m)}/&delimiter=/"
        for name in sorted(set(re.findall(r"S2[A-C]_\w+?_L2A", urllib.request.urlopen(q, timeout=60).read().decode()))):
            base = f"/vsicurl/{BUCKET}/sentinel-s2-l2a-cogs/{TILE}/{y}/{int(m)}/{name}"
            try:
                with rasterio.open(f"{base}/SCL.tif") as f:  # sahne sınıfı: 3 gölge, 8-10 bulut
                    b = transform_bounds("EPSG:4326", f.crs, W, S, E, N)
                    scl = f.read(1, window=window_of(*b, f.transform))
                if scl.size == 0 or np.isin(scl, (0, 1, 3, 8, 9, 10)).mean() > 0.02: continue
                with rasterio.open(f"{base}/TCI.tif") as f:
                    b = transform_bounds("EPSG:4326", f.crs, W - 0.001, S - 0.001, E + 0.001, N + 0.001)
                    win = window_of(*b, f.transform).round_offsets().round_lengths()
                    px, tr, crs = f.read(window=win).astype("float32"), f.window_transform(win), f.crs
            except rasterio.errors.RasterioError as err:
                print("atlandı", name, str(err)[:80]); continue
            img = np.zeros((3, h, w), "float32")
            reproject(px, img, src_transform=tr, src_crs=crs, dst_transform=dst, dst_crs="EPSG:4326", resampling=Resampling.lanczos)
            stack.append(img); used.append(name.split("_")[2])
    a = np.stack(stack)
    a *= np.median(a, axis=(0, 2, 3), keepdims=True) / np.median(a, axis=(2, 3), keepdims=True)  # kareler arası ışık farkı
    med = np.median(a, axis=0)
    lo, hi = np.percentile(med, 0.5), np.percentile(med, 99.6)
    med = 255 * np.clip((med - lo) / (hi - lo), 0, 1) ** 0.82
    im = Image.fromarray(med.transpose(1, 2, 0).astype("uint8")).filter(ImageFilter.UnsharpMask(3.2, 130, 1))
    im.save(out, quality=84, optimize=True, progressive=True)
    print(f"{len(used)} kare: {used[0]} - {used[-1]}, {im.size}")

if __name__ == "__main__": main(sys.argv[1], sys.argv[2:] or ["2026/6", "2026/7", "2026/8", "2026/9"])
