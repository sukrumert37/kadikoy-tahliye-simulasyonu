import { language } from '../dil';

/** 589 → "9 dk 49 sn" */
export function duration(sec: number): string {
  if (!Number.isFinite(sec)) return 'ulaşılamıyor';
  const t = Math.round(sec), m = Math.floor(t / 60), s = t % 60;
  return [m ? `${m}\u00a0dk` : '', s || !m ? `${s}\u00a0sn` : ''].filter(Boolean).join('\u00a0'); // satır sonunda bölünmesin
}

/** "9 dk 49 sn’de", "10 dk’da" */
export const within = (sec: number) => { const d = duration(sec); return d + (d.endsWith('sn') ? '’de' : '’da'); };

export const clock = (sec: number) =>
  `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export const count = (n: number) => n.toLocaleString(language() === 'tr' ? 'tr-TR' : 'en-GB');

/** Arapçada sayıya göre değişen ad: bir, iki, 3-10, 11 ve üstü */
const arabic = (n: number, [one, two, few, many]: string[]) => (n === 1 ? one : n === 2 ? two : `${n}\u00a0${n % 100 >= 3 && n % 100 <= 10 ? few : many}`);
const minutes = (n: number) => (language() === 'ar' ? arabic(n, ['دقيقة', 'دقيقتين', 'دقائق', 'دقيقة']) : `${n}\u00a0${language() === 'en' ? 'min' : 'dk'}`);

/** Son konumun üstünden geçen süre: "40 sn", "2 dk" */
export const since = (sec: number) => (sec >= 60 ? minutes(Math.floor(sec / 60))
  : language() === 'ar' ? arabic(sec, ['ثانية', 'ثانيتين', 'ثوانٍ', 'ثانية']) : `${sec}\u00a0${language() === 'en' ? 'sec' : 'sn'}`);

/** Kişisel plan için yuvarlak süre: "yaklaşık 9 dk". Yukarı yuvarlanır. */
export const about = (sec: number) => `${{ tr: 'yaklaşık', en: 'about', ar: 'حوالي' }[language()]} ${minutes(Math.max(1, Math.ceil(sec / 60)))}`;
