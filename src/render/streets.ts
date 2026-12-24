import type { Graph } from '../sim/graph';
import type { MapData } from '../sim/types';

export interface StreetLabel { text: string; x: number; y: number; angle: number; size: number }

const SHORT: [RegExp, string][] = [[/ Caddesi$/, ' Cd.'], [/ Sokağı$/, ' Sk.'], [/ Sokak$/, ' Sk.'], [/ Bulvarı$/, ' Blv.']];

/** Sokak adlarını yolun düz bir bölümüne, yola paralel yerleştirir. Sığmayan ad yazılmaz. */
export function streetLabels(map: MapData, g: Graph, limit: number): StreetLabel[] {
  const byName = new Map<number, number[]>();
  g.edges.forEach((e, i) => { if (e.cls <= 5 && e.name >= 0) (byName.get(e.name) ?? byName.set(e.name, []).get(e.name)!).push(i); });
  const out: (StreetLabel & { rank: number })[] = [];
  byName.forEach((list, name) => {
    const cls = Math.min(...list.map((i) => g.edges[i].cls));
    const size = cls <= 1 ? 9 : cls === 2 ? 7 : 5;
    const text = SHORT.reduce((t, [r, s]) => t.replace(r, s), map.names[name]);
    const need = text.length * size * 0.56 + 6;
    let best: { score: number; x: number; y: number; angle: number } | null = null;
    for (const line of chains(g, list)) {
      const cum = [0];
      for (let k = 2; k < line.length; k += 2) cum.push(cum[cum.length - 1] + Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]));
      const total = cum[cum.length - 1];
      const at = (s: number) => {
        let k = 0;
        while (k + 2 < cum.length && cum[k + 1] < s) k++;
        const t = (s - cum[k]) / (cum[k + 1] - cum[k] || 1);
        return [line[2 * k] + t * (line[2 * k + 2] - line[2 * k]), line[2 * k + 1] + t * (line[2 * k + 3] - line[2 * k + 1])];
      };
      for (let s = 0; s + need <= total; s += 12) {
        const [ax, ay] = at(s), [bx, by] = at(s + need);
        const straight = Math.hypot(bx - ax, by - ay) / need;
        const score = straight - Math.abs(s + need / 2 - total / 2) / 20000 + Math.min(total, 600) / 60000;
        if (straight > 0.985 && (!best || score > best.score)) {
          let angle = Math.atan2(by - ay, bx - ax);
          if (angle > Math.PI / 2) angle -= Math.PI; else if (angle <= -Math.PI / 2) angle += Math.PI;
          const [mx, my] = at(s + need / 2);
          best = { score, x: (mx * 2 + ax + bx) / 4, y: (my * 2 + ay + by) / 4, angle };
        }
      }
    }
    if (best) out.push({ text, x: best.x, y: best.y, angle: best.angle, size, rank: cls * 10000 - list.reduce((a, i) => a + g.edges[i].len, 0) });
  });
  return out.sort((a, b) => a.rank - b.rank).slice(0, limit);
}

/** Aynı adlı, uç uca ve benzer doğrultudaki parçaları tek çizgide birleştirir. */
function chains(g: Graph, list: number[]): number[][] {
  const left = new Set(list), out: number[][] = [];
  const points = (i: number, from: number) => {
    const e = g.edges[i], p = Array.from(e.pts);
    if (e.u === from) return p;
    const q: number[] = [];
    for (let k = p.length - 2; k >= 0; k -= 2) q.push(p[k], p[k + 1]);
    return q;
  };
  for (const first of list) {
    if (!left.delete(first)) continue;
    const e = g.edges[first];
    let line = Array.from(e.pts);
    for (const side of [1, 0]) {
      let node = side ? e.v : e.u;
      if (!side) { const r: number[] = []; for (let k = line.length - 2; k >= 0; k -= 2) r.push(line[k], line[k + 1]); line = r; }
      for (;;) {
        const n = line.length, dir = Math.atan2(line[n - 1] - line[n - 3], line[n - 2] - line[n - 4]);
        const next = g.adj[node].find((i) => {
          if (!left.has(i)) return false;
          const p = points(i, node), d = Math.atan2(p[3] - p[1], p[2] - p[0]) - dir;
          return Math.cos(d) > 0.9;
        });
        if (next === undefined) break;
        left.delete(next);
        line = line.concat(points(next, node).slice(2));
        node = g.edges[next].u === node ? g.edges[next].v : g.edges[next].u;
      }
    }
    out.push(line);
  }
  return out;
}
