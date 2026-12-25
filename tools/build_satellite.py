#!/usr/bin/env python3
"""Sentinel-2 görüntülerinden bir bölgenin bulutsuz, tek bir uydu resmini üretir.

  python3 tools/build_satellite.py merkez veri/merkez.png [yıl/ay ...]

Tek karenin ayrıntısı 10 m'dir. Çok sayıda kare 2,5 m aralıklı ortak ızgaraya oturtulup ortancası
alınır: bulut, tekne ve pus silinir. Keskinleştirme tools/sharpen.py içindedir.
Kaynak: AWS Open Data, sentinel-cogs. Lisans: Copernicus Sentinel verisi, atıfla serbest kullanım.
"""
import re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import from_bounds as window_of
from regions import Region

BUCKET = "https://sentinel-cogs.s3.us-west-2.amazonaws.com"
TILE = "35/T/PF"
STEP = 2.5  # m

def scenes(month):
    y, m = month.split("/")
    folder = f"sentinel-s2-l2a-cogs/{TILE}/{y}/{int(m)}/"
    listing = urllib.request.urlopen(f"{BUCKET}/?list-type=2&prefix={folder}&delimiter=/", timeout=60).read().decode()
    return [folder + n for n in sorted(set(re.findall(r"S2[A-C]_\w+?_L2A", listing)))]

def read(scene, R, w, h):
    """Sahnenin ortak ızgaraya oturtulmuş hâli; alan bulutluysa None."""
    base = f"/vsicurl/{BUCKET}/{scene}"
    try:
        with rasterio.open(f"{base}/SCL.tif") as f:  # sahne sınıfı: 3 gölge, 8-10 bulut
            b = transform_bounds("EPSG:4326", f.crs, R.W, R.S, R.E, R.N)
            scl = f.read(1, window=window_of(*b, f.transform))
        if scl.size == 0 or np.isin(scl, (0, 1, 3, 8, 9, 10)).mean() > 0.02: return None
        with rasterio.open(f"{base}/TCI.tif") as f:
            b = transform_bounds("EPSG:4326", f.crs, R.W - 0.001, R.S - 0.001, R.E + 0.001, R.N + 0.001)
            win = window_of(*b, f.transform).round_offsets().round_lengths()
            px, tr, crs = f.read(window=win).astype("float32"), f.window_transform(win), f.crs
    except rasterio.errors.RasterioError as err:
        print("atlandı", scene, str(err)[:80]); return None
    img = np.zeros((3, h, w), "float32")
    reproject(px, img, src_transform=tr, src_crs=crs, dst_transform=from_bounds(R.W, R.S, R.E, R.N, w, h), dst_crs="EPSG:4326", resampling=Resampling.lanczos)
    return img

def main(region, out, months):
    R = Region(region)
    w, h = round((R.E - R.W) * R.kx / STEP), round((R.N - R.S) * R.ky / STEP)
    with ThreadPoolExecutor(8) as pool:
        names = [n for month in pool.map(scenes, months) for n in month]
        got = [(re.search(r"_(\d{8})_", n).group(1), img) for n, img in zip(names, pool.map(lambda n: read(n, R, w, h), names)) if img is not None]
    used, stack = zip(*got)
    a = np.stack(stack)
    a *= np.median(a, axis=(0, 2, 3), keepdims=True) / np.median(a, axis=(2, 3), keepdims=True)  # kareler arası ışık farkı
    med = np.median(a, axis=0)
    lo, hi = np.percentile(med, 0.5), np.percentile(med, 99.6)
    med = 255 * np.clip((med - lo) / (hi - lo), 0, 1) ** 0.82
    im = Image.fromarray(med.transpose(1, 2, 0).round().astype("uint8"))
    im.save(out)
    print(f"{len(used)} kare: {used[0]} - {used[-1]}, {im.size}")

if __name__ == "__main__": main(sys.argv[1], sys.argv[2], sys.argv[3:] or ["2026/6", "2026/7", "2026/8", "2026/9"])
