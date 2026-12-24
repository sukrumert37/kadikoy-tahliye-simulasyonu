import { expect, it } from 'vitest';
import { duration, within } from '../src/ui/format';
const plain = (s: string) => s.replaceAll('\u00a0', ' ');
it('süreleri Türkçe yazar', () => {
  expect(plain(duration(589))).toBe('9 dk 49 sn');
  expect(plain(duration(600))).toBe('10 dk');
  expect(plain(duration(0))).toBe('0 sn');
  expect(plain(within(589))).toBe('9 dk 49 sn’de');
  expect(plain(within(600))).toBe('10 dk’da');
});
