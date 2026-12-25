/** Yürürken ekranın kendiliğinden kapanmasını önler. Kişi isterse açılır, pili daha çabuk bitirir. */
let lock: WakeLockSentinel | null = null, wanted = false;

export const canKeepScreenOn = (): boolean => 'wakeLock' in navigator;

/** Ekranı açık tutar ya da serbest bırakır; cihaz izin vermezse false. */
export async function keepScreenOn(on: boolean): Promise<boolean> {
  wanted = on;
  try {
    if (!on) {
      const held = lock;
      lock = null;
      if (held) await held.release();
      return true;
    }
    if (lock && !lock.released) return true;
    const got = await navigator.wakeLock.request('screen');
    if (wanted) lock = got; else await got.release(); // beklerken vazgeçti
    return true;
  } catch { return !on; }
}
