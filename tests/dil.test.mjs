import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOOK } from '../src/dil/metin';
import { WALKERS } from '../src/sim/plan';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const marks = (s) => (s.match(/\{\d\}/g) ?? []).slice().sort().join();
const value = (s) => s.replace(/\\u00a0/g, '\u00a0');

describe('çeviri sözlüğü', () => {
  it('her karşılık dolu ve aynı yer tutucuları taşıyor', () => {
    for (const [tr, row] of Object.entries(BOOK)) {
      expect(row, tr).toHaveLength(2);
      for (const text of row) { expect(text.trim(), tr).not.toBe(''); expect(marks(text), tr).toBe(marks(tr)); }
      expect(row[1], `Arapçası yok: ${tr}`).toMatch(/[\u0600-\u06ff]|^[23]D$|^\{0\}: \{1\}\.$/);
    }
  });
  it('sayılar çeviride kaybolmuyor', () => {
    // "2B" → "2D"; yazıyla yazılan sayılar ("üç kısa") bu sınamanın dışında
    const digits = (s) => (s.replace(/\{\d\}/g, '').match(/\d+/g) ?? []).slice().sort().join();
    for (const [tr, row] of Object.entries(BOOK)) if (!/^[23]B/.test(tr)) for (const text of row) expect(digits(text), tr).toBe(digits(tr));
  });
  it('kodda geçen cümlelerin karşılığı var', () => {
    const need = new Set(WALKERS.map((w) => w.name));
    for (const f of ['src/app.ts', 'src/ui/plan.ts', 'src/ui/now.ts', 'src/ui/whistle.ts', 'src/ui/guide.ts', 'src/ui/sheet.ts', 'src/ui/labels.ts']) {
      const code = read(f).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
      for (const call of code.matchAll(/\bt\(((?:[^()'`]|\([^()]*\))*?)'([^'\n]+)'(?: : '([^'\n]+)')?/g)) for (const s of [call[2], call[3]]) if (s && !/^(denied|none|plan|p\.|,|, )$/.test(s)) need.add(value(s));
    }
    // Değişkenle çevrilen sabitler
    for (const [f, from, to] of [['src/ui/plan.ts', 'const YARD', '/** "Evimin planı"'], ['src/ui/guide.ts', 'const BAG', '/** İşaretlenebilen'], ['src/sim/plan.ts', 'const SIDES', '];']]) {
      const part = read(f).split(from)[1].split(to)[0];
      for (const [, s] of part.matchAll(/'([^'\n]{5,})'/g)) if (/^[A-ZÇĞİÖŞÜa-zçğıöşü].*[a-zçğıöşü.]$/.test(s) && !['passage', 'üniversite'].includes(s)) need.add(s);
    }
    expect(need.size).toBeGreaterThan(120);
    expect(Array.from(need).filter((s) => !BOOK[s])).toEqual([]);
  });
  it('haritadaki alan notlarının karşılığı var', () => {
    const notes = new Set();
    for (const f of readdirSync(new URL('../src/data/', import.meta.url))) {
      if (!/\.json$/.test(f) || f === 'bolgeler.json') continue;
      for (const a of (JSON.parse(read(`src/data/${f}`)).areas)) if (a.note) notes.add(a.note);
    }
    expect(notes.size).toBeGreaterThan(0);
    expect(Array.from(notes).filter((s) => !BOOK[s])).toEqual([]);
  });
});
