import { insidePolygon } from './random';
import type { MapData } from './types';

/** Alçak bölgede mi: denizden 10 m'den az yüksek olduğu için deniz kabarırsa su basabilecek kıyı ve dere boyu. Metre. */
export const inLow = (map: MapData, x: number, y: number): boolean =>
  map.low.some(([rim, ...holes]) => insidePolygon(rim, x * 10, y * 10) && !holes.some((h) => insidePolygon(h, x * 10, y * 10)));

/** Zeminin deniz seviyesinden yüksekliği (m); birkaç metre yanılabilir. */
export function elevation(map: MapData, x: number, y: number): number {
  const { step, nx, z } = map.ground, ny = z.length / nx;
  const i = Math.min(nx - 1, Math.max(0, Math.round((x - map.meta.bounds[0] / 10) / step)));
  const j = Math.min(ny - 1, Math.max(0, Math.round((y - map.meta.bounds[1] / 10) / step)));
  return z[j * nx + i];
}
