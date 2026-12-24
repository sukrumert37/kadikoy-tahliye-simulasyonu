/** Yalnızca bu cihazda duran tercihler; özel gezinmede ya da gömülü sayfada sessizce unutulur. */
export const memory = {
  get: (k: string): string | null => { try { return localStorage.getItem(`tahliye.${k}`); } catch { return null; } },
  set: (k: string, v: string): void => { try { localStorage.setItem(`tahliye.${k}`, v); } catch { /* saklanamıyor */ } },
};
