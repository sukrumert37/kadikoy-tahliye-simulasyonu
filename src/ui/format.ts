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

export const count = (n: number) => n.toLocaleString('tr-TR');

/** Kişisel plan için yuvarlak süre: "yaklaşık 9 dk". Yukarı yuvarlanır. */
export const about = (sec: number) => `yaklaşık ${Math.max(1, Math.ceil(sec / 60))}\u00a0dk`;
