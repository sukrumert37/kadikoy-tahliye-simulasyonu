import { nearestEdge, pointAt, type Edge, type Graph } from './graph';
import type { Plan } from './plan';
import type { Blocks } from './types';

/** Yürüyen kişinin "önüm kapalı" dediği yol kısmı; `dir` kişinin geliş yönü. */
export interface Closure { edge: number; from: number; to: number; dir: 1 | -1 }

/** Bundan kısa kalan parça kavşak sayılır: kapalı olan, bir sonraki sokaktır. */
const CORNER = 8;
/** Kapalı kısım sonraki kavşağa değmez: değerse kavşağa öbür yandan gelen kişi enkazın içindeymiş gibi oradan geçirilirdi. */
const START = 3, REACH = 33, GAP = 0.5;

/** Kişinin önündeki yol kısmını kapatır; yan sokaklara dokunmaz. Alana varmak üzereyse null. */
export function closeAhead(way: Plan['way']): Closure | null {
  for (const [edge, from, to] of way) {
    const left = Math.abs(to - from), dir = to > from ? 1 : -1;
    if (left < CORNER) continue;
    const a = from + dir * START, b = from + dir * Math.min(left - GAP, REACH);
    return { edge, from: Math.min(a, b), to: Math.max(a, b), dir };
  }
  return null;
}

export function closureBlocks(list: Closure[]): Blocks {
  const out: Blocks = new Map();
  for (const c of list) out.set(c.edge, (out.get(c.edge) || []).concat([[c.from, c.to]]));
  out.forEach((iv, edge) => {
    iv.sort((p, q) => p[0] - q[0]);
    const merged: [number, number][] = [];
    for (const [a, b] of iv) {
      const last = merged[merged.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b); else merged.push([a, b]);
    }
    out.set(edge, merged);
  });
  return out;
}

/** Konum birkaç metre oynayıp kişiyi kapalı dediği yerin içine düşürürse, onu geldiği yandaki sınıra çeker. */
export function standing(g: Graph, list: Closure[], x: number, y: number, usable: (e: Edge) => boolean): [number, number] {
  const hit = nearestEdge(g, x, y, usable), p = [x, y];
  // Üst üste kapatılmış kısımların en dışındaki sınıra kadar geri
  let s = hit.s;
  for (let again = true, left = list.length; again && left >= 0; left--) { // en çok liste boyu kadar: hiçbir durumda dönüp durmasın
    again = false;
    for (const c of list) {
      if (c.edge !== hit.edge || s < c.from || s > c.to) continue;
      s = c.dir > 0 ? c.from - 0.5 : c.to + 0.5;
      again = true;
    }
  }
  if (s === hit.s) return [x, y];
  pointAt(g.edges[hit.edge], s, p);
  return [p[0], p[1]];
}
