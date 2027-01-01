import { direct, t } from '../dil';

export interface Sheet { title: string; picture: string; rows: [string, string][]; notes: string[]; blanks: number }

/** Kâğıda yazdırılacak tek sayfa: telefon ve elektrik yokken de elde kalsın. */
export function printSheet({ title, picture, rows, notes, blanks }: Sheet): void {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => Object.assign(document.createElement(tag), { textContent: text });
  document.getElementById('sheet')?.remove();
  const page = make('div'), image = make('img'), table = make('dl'), list = make('ul'), people = make('div');
  page.id = 'sheet';
  direct(page);
  image.alt = t('Evden toplanma alanına yol');
  for (const [k, v] of rows) if (v) table.append(make('dt', k), make('dd', v));
  for (const n of notes) list.append(make('li', n));
  people.className = 'blanks';
  for (let i = 0; i < blanks; i++) people.append(make('span', t('Adı')), make('span', t('Telefonu')));
  page.append(make('h1', title), image, table, list, make('h2', t('Aile bireyleri')), people);
  document.body.append(page);
  const go = () => window.print();
  image.onload = go;
  image.onerror = go;
  image.src = picture;
}
