import { memory } from '../ui/memory';
import { BOOK } from './metin';

/**
 * Arayüz dili. Anahtar, Türkçe cümlenin kendisidir: Türkçede hiçbir şey çevrilmez, metin olduğu gibi görünür.
 * İngilizce ve Arapça TASLAKTIR; akıcı konuşan biri onaylamadan canlıya alınmaz (docs/dil.md).
 */
export type Lang = 'tr' | 'en' | 'ar';
export const LANGS: [Lang, string][] = [['tr', 'Türkçe'], ['en', 'English'], ['ar', 'العربية']];

let lang: Lang = LANGS.reduce<Lang>((l, [id]) => (memory.get('dil') === id ? id : l), 'tr');
export const language = (): Lang => lang;
/** Karşılığı bulunamayan cümleler; sınamalar boş olduğuna bakar. */
export const missing = new Set<string>();

/** Cümlenin seçili dildeki karşılığı. `{0}`, `{1}`… yerlerine değerler girer. Karşılığı yoksa Türkçesi görünür. */
export function t(text: string, ...values: (string | number)[]): string {
  const row = lang === 'tr' ? null : BOOK[text];
  if (lang !== 'tr' && !row) missing.add(text);
  return (row ? row[lang === 'en' ? 0 : 1] : text)
    // Arapça cümlenin içindeki Türkçe ad ve sayı kendi yönünde okunsun (U+2068, U+2069)
    .replace(/\{(\d)\}/g, (_, i) => (lang === 'ar' && !/^https?:/.test(String(values[i])) ? `\u2068${values[i]}\u2069` : String(values[i])));
}

const SPOKEN = ['aria-label'];
type Original = { text: string; attrs: [string, string][] };
const originals = new WeakMap<Node, Original>();
const letters = /[A-Za-zÇĞİÖŞÜçğıöşü]{2}/;
const swap = (raw: string) => (letters.test(raw) ? raw.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a, body, z) => a + t(body.replace(/\s+/g, ' ')) + z) : raw);

/** Sayfada hazır duran yazıları çevirir. `data-tr` taşıyan bölümler Türkçe kalır. Geri dönebilmek için aslı saklanır. */
export function translate(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    const first = originals.get(root) ?? { text: root.nodeValue ?? '', attrs: [] };
    originals.set(root, first);
    root.nodeValue = swap(first.text);
    return;
  }
  if (!(root instanceof Element) || root.hasAttribute('data-tr')) return;
  const first = originals.get(root) ?? { text: '', attrs: SPOKEN.filter((a) => root.hasAttribute(a)).map((a): [string, string] => [a, root.getAttribute(a)!]) };
  originals.set(root, first);
  for (const [name, value] of first.attrs) root.setAttribute(name, swap(value));
  for (const child of Array.from(root.childNodes)) translate(child);
}

/** Yazı yönü: harita her dilde aynı kalır, yazılı bölümler Arapçada sağdan sola akar. */
export function direct(el: HTMLElement): void { el.dir = lang === 'ar' ? 'rtl' : 'ltr'; }

export function choose(next: Lang): void {
  lang = next;
  memory.set('dil', next);
  document.documentElement.lang = next;
}
