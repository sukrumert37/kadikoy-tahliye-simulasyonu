"""Uydu resmini harita çizgileriyle keskinleştirir.

Sentinel-2'nin bir pikseli 10 m'dir; bir pikselde çatı, yol ve ağaç birbirine karışır. Nerede çatı, nerede yol
olduğu haritadan bilindiği için karışım geri çözülür: her yüzey türünün o çevredeki rengi, karışık piksellerden
en küçük karelerle bulunur ve haritadaki sınırlarına yerleştirilir. Artan fark (haritanın bilmediği ayrıntı)
üstüne geri eklenir; böylece resim yeniden bulanıklaştırılınca uydu görüntüsünü verir. Renkler uydudan,
kenarlar haritadandır.
"""
import numpy as np
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy.ndimage import gaussian_filter, map_coordinates

STEP = 1.25  # m, çıktı pikseli
BLUR = 4.6   # m, uydu pikselinin yayılması (standart sapma)
CELL = 10    # m, renklerin çözüldüğü ızgara
REACH = 28   # m, bir rengin geçerli sayıldığı çevre

def sharpen(photo, frame, layers, roofs, out, quality=74):
    """layers: üsttekiler sonda, [çokgen listesi]; roofs: her biri kendi rengini alan bina çokgenleri."""
    x0, y0, x1, y1 = frame.bounds
    w, h = round((x1 - x0) / STEP), round((y1 - y0) / STEP)
    t = from_origin(x0, y1, STEP, STEP)
    low = np.asarray(photo.convert("RGB").resize((w, h), Image.BICUBIC), "float32") / 255
    low = low ** 2.2  # renkler ışık miktarı olarak karışır
    kind = np.zeros((h, w), "uint8")
    for k, shapes in enumerate(layers, 1):
        if shapes: rasterize([(g, k) for g in shapes], out=kind, transform=t)
    n = len(layers) + 1
    s = BLUR / STEP
    share = np.stack([gaussian_filter((kind == k).astype("float32"), s) for k in range(n)], -1)

    # her hücrede: ağırlıklı en küçük kareler, genel ortalamaya hafif bağlı
    f = int(CELL / STEP); near = REACH / CELL
    a, b = share[f // 2::f, f // 2::f], low[f // 2::f, f // 2::f]
    flat = a.reshape(-1, n)
    prior = np.linalg.lstsq(flat.T @ flat + 1e-3 * np.eye(n), flat.T @ b.reshape(-1, 3), rcond=None)[0]
    G = lambda q: gaussian_filter(q, (near, near) + (0,) * (q.ndim - 2), mode="nearest")
    AA, AB = G(a[..., :, None] * a[..., None, :]), G(a[..., :, None] * (b - a @ prior)[..., None, :])
    color = np.linalg.solve(AA + 0.012 * np.eye(n), AB) + prior  # (satır, sütun, tür, renk)
    yy, xx = np.mgrid[0:h, 0:w].astype("float32")
    at = [(yy - f // 2) / f, (xx - f // 2) / f]
    sharp = np.zeros_like(low)
    for k in range(n):
        m = kind == k
        for c in range(3): sharp[..., c][m] = map_coordinates(color[..., k, c], [q[m] for q in at], order=1, mode="nearest")
    blur = lambda q: np.stack([gaussian_filter(q[..., c], s) for c in range(3)], -1)
    for _ in range(3): sharp = np.clip(sharp + (low - blur(sharp)), 0.002, 1)

    # her çatı kendi ortalama rengini alır: komşu binalar birbirinden ayrılır
    ids = np.zeros((h, w), "int32")
    rasterize([(g, i) for i, g in enumerate(roofs, 1) if g.area < 4000], out=ids, transform=t)
    inside = ids > 0
    for c in range(3):
        q = sharp[..., c]
        mean = np.bincount(ids.ravel(), q.ravel()) / np.maximum(1, np.bincount(ids.ravel()))
        q[inside] = mean[ids[inside]] + 0.45 * (q[inside] - mean[ids[inside]])
    img = np.clip(sharp, 0, 1) ** (1 / 2.2)
    err = np.abs(blur(sharp) ** (1 / 2.2) - low ** (1 / 2.2)).mean() * 255
    Image.fromarray((img * 255).round().astype("uint8")).save(out, quality=quality, optimize=True, progressive=True)
    print(f"uydu resmi {w}x{h}, uydudan ortalama sapma {err:.1f}/255")
