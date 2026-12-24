import type { Graph } from './graph';
import type { Blocks } from './types';

/** Bir yol parçasından çıkış: yön (-1 başa, +1 sona, 0 yol yok) ve alana etkin uzaklık. */
export interface Exit { dir: number; cost: number }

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
 * `sources[a]`, a alanının giriş düğümleridir (kapalı alan için boş dizi). `extra[a]`, o alanı
 * daha az tercih edilir yapmak için uzaklığına eklenen metredir.
 */
export function computeRouting(g: Graph, sources: number[][], blocks: Blocks, extra?: number[]): Routing {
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
    const c = extra ? extra[a] : 0;
    if (cost[s] <= c) return;
    cost[s] = c;
    area[s] = a;
    push(c, s);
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

  // Enkazın altında kalan kavşaktakiler: kimse içeri giremez ama içeridekiler çıkabilir. Bunun için
  // yalnızca enkazın ucuna dayandığı düğümlere, dışarı doğru bir çıkış maliyeti verilir.
  for (let changed = true; changed;) {
    changed = false;
    blocks.forEach((iv, ei) => {
      if (iv.length > 1) return;
      const e = g.edges[ei], w = e.len * e.factor;
      const leave = (from: number, to: number) => {
        if (cost[to] + w >= cost[from]) return;
        cost[from] = cost[to] + w;
        next[from] = ei;
        area[from] = area[to];
        changed = true;
      };
      if (iv[0][0] <= 1e-6) leave(e.u, e.v);
      if (iv[0][1] >= e.len - 1e-6) leave(e.v, e.u);
    });
  }
  return { cost, next, area };
}

/**
 * `edge` parçasının `s` metresinden en ucuz çıkış. Araya giren enkaz geçilmez;
 * enkazın içindeki kişi iki yöne de çıkabilir.
 */
export function exitFrom(g: Graph, r: Routing, blocks: Blocks, edge: number, s: number): Exit {
  const e = g.edges[edge];
  let toU = s * e.factor + r.cost[e.u];
  let toV = (e.len - s) * e.factor + r.cost[e.v];
  for (const [a, b] of blocks.get(edge) ?? []) {
    if (b < s) toU = Infinity;
    if (a > s) toV = Infinity;
  }
  if (toU === Infinity && toV === Infinity) return { dir: 0, cost: Infinity };
  return toU <= toV ? { dir: -1, cost: toU } : { dir: 1, cost: toV };
}
