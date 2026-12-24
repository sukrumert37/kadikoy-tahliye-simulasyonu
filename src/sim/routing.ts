import type { Graph } from './graph';
import type { Blocks } from './types';

export interface Routing {
  /** Düğümden en yakın açık alana etkin uzaklık (m); ulaşılamıyorsa Infinity */
  cost: Float64Array;
  /** Düğümden çıkarken izlenecek yol parçası; alan girişinde -1 */
  next: Int32Array;
  /** Varılacak alanın numarası */
  area: Int32Array;
}

/**
 * Bütün alan girişlerinden aynı anda başlayan Dijkstra. Tek hesap, her düğüm için en yakın
 * alanı ve sıradaki adımı verir; kişi sayısından bağımsızdır.
 * `sources[a]`, a alanının giriş düğümleridir (kapalı alan için boş dizi).
 */
export function computeRouting(g: Graph, sources: number[][], blocks: Blocks): Routing {
  const cost = new Float64Array(g.n).fill(Infinity);
  const next = new Int32Array(g.n).fill(-1);
  const area = new Int32Array(g.n).fill(-1);
  const heap: [number, number][] = [];

  const push = (c: number, node: number) => {
    let i = heap.length;
    heap.push([c, node]);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };

  sources.forEach((nodes, a) => nodes.forEach((s) => {
    if (cost[s] === 0) return;
    cost[s] = 0;
    area[s] = a;
    push(0, s);
  }));

  while (heap.length) {
    const [c, node] = pop();
    if (c > cost[node]) continue;
    for (const ei of g.adj[node]) {
      if (blocks.has(ei)) continue;
      const e = g.edges[ei];
      const other = e.u === node ? e.v : e.u;
      const nc = c + e.len * e.factor;
      if (nc < cost[other]) {
        cost[other] = nc;
        next[other] = ei;
        area[other] = area[node];
        push(nc, other);
      }
    }
  }
  return { cost, next, area };
}
