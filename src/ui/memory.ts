/** Yalnızca bu cihazda duran tercihler; özel gezinmede ya da gömülü sayfada sessizce unutulur. */
export const memory = {
  get: (k: string): string | null => { try { return localStorage.getItem(`tahliye.${k}`); } catch { return null; } },
  set: (k: string, v: string): void => { try { localStorage.setItem(`tahliye.${k}`, v); } catch { /* saklanamıyor */ } },
  /** Bu programın cihazda sakladığı her şeyi siler. */
  clear: (): void => {
    try {
      for (const k of Object.keys(localStorage)) if (k.indexOf('tahliye.') === 0) localStorage.removeItem(k);
    } catch { /* saklanan bir şey yok */ }
  },
};
