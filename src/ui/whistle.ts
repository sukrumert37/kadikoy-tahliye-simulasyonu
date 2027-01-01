import { t } from '../dil';

const WHISTLE = { seconds: 60, every: 5, blasts: 3, hz: 3000 };

/**
 * Enkaz altındaki kişinin yerini duyurması için düdük: üç kısa ses, sonra dinlemek için sessizlik. Pil bitmesin diye
 * kendiliğinden durur. Ses başlamazsa `note` içine yazar. Dönen işlev düdüğü susturur.
 */
export function whistle(button: HTMLElement, note: HTMLElement | null = null): () => void {
  let ctx: AudioContext | null = null, timer = 0;
  const label = (on: boolean) => { button.textContent = t(on ? 'Düdüğü durdur' : 'Düdük sesi çal'); button.setAttribute('aria-pressed', String(on)); };
  const say = (text: string) => { if (note) note.textContent = text && t(text); };
  const stop = () => { clearTimeout(timer); void ctx?.close(); ctx = null; label(false); };
  const failed = () => { stop(); say('Ses başlamadı. Yeniden dokun; olmazsa boruya ya da duvara vur.'); };
  label(false);
  button.onclick = () => {
    say('');
    if (ctx) { stop(); return; }
    const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) { say('Bu tarayıcı ses çalamıyor. Boruya ya da duvara vur.'); return; }
    try {
      const mine = ctx = new Audio();
      void mine.resume();
      const tone = mine.createOscillator(), loud = mine.createGain(), t0 = mine.currentTime + 0.05;
      tone.type = 'square';
      tone.frequency.value = WHISTLE.hz; // kulağın en duyarlı olduğu aralık
      loud.gain.setValueAtTime(0, 0);
      for (let at = 0; at < WHISTLE.seconds; at += WHISTLE.every) {
        for (let k = 0; k < WHISTLE.blasts; k++) {
          loud.gain.setValueAtTime(1, t0 + at + k * 0.75);
          loud.gain.setValueAtTime(0, t0 + at + k * 0.75 + 0.5);
        }
      }
      tone.connect(loud);
      loud.connect(mine.destination);
      tone.start();
      label(true);
      // Tarayıcı sesi engellediyse saat ilerlemez.
      timer = window.setTimeout(() => {
        if (ctx !== mine) return;
        if (mine.state !== 'running') { failed(); return; }
        say('Çalıyor. Duymuyorsan telefonun sesini aç, sessiz modu kapat.');
        timer = window.setTimeout(() => { stop(); say(''); }, WHISTLE.seconds * 1000);
      }, 700);
    } catch { failed(); }
  };
  return stop;
}
