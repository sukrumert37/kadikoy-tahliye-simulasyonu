import { memory } from './memory';

const BAG = ['İçme suyu', 'Dayanıklı yiyecek', 'İlk yardım malzemesi ve düzenli kullanılan ilaçlar', 'Kimlik, tapu, sigorta gibi evrakın kopyası',
  'El feneri, pilli radyo ve yedek pil', 'Düdük', 'Telefon şarj aleti ve taşınabilir pil', 'Mevsimine göre giysi, yağmurluk ve battaniye',
  'Temizlik ve hijyen malzemesi', 'Nakit para', 'Bebek, yaşlı, engelli ya da evcil hayvan için gerekenler'];

const TODAY = ['Dolapları ve devrilebilecek eşyayı duvara sabitle', 'Gaz ve su vanasının, elektrik sigortasının yerini evdeki herkese göster',
  'Çök, kapan, tutun hareketini ailenle dene', 'Toplanma alanına ailenle bir kez yürü', 'Bölge dışından, herkesin mesaj yazacağı bir yakınını seç',
  'Evrakın kopyasını su geçirmez poşete koy, bir kopyasını o yakınına ver', 'Binanın depreme dayanıklılığını uzmana sor'];

/** İşaretlenebilen liste; işaretler cihazda kalır. */
function checklist(host: HTMLElement, key: string, items: string[]): void {
  const done = new Set((memory.get(key) ?? '').split('|'));
  for (const item of items) {
    const li = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = done.has(item);
    box.onchange = () => {
      if (box.checked) done.add(item); else done.delete(item);
      memory.set(key, Array.from(done).filter(Boolean).join('|'));
    };
    label.append(box, item);
    li.append(label);
    host.append(li);
  }
}

const WHISTLE = { seconds: 60, every: 5, blasts: 3, hz: 3000 };

/** Enkaz altındaki kişinin yerini duyurması için düdük: üç kısa ses, sonra dinlemek için sessizlik. Pil bitmesin diye kendiliğinden durur. */
function whistle(button: HTMLElement): () => void {
  let ctx: AudioContext | null = null, timer = 0;
  const label = (on: boolean) => { button.textContent = on ? 'Düdüğü durdur' : 'Düdük sesi çal'; button.setAttribute('aria-pressed', String(on)); };
  const stop = () => { clearTimeout(timer); void ctx?.close(); ctx = null; label(false); };
  label(false);
  button.onclick = () => {
    if (ctx) { stop(); return; }
    const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) { button.textContent = 'Bu tarayıcı ses çalamıyor'; return; }
    ctx = new Audio();
    void ctx.resume();
    const tone = ctx.createOscillator(), loud = ctx.createGain(), t0 = ctx.currentTime + 0.05;
    tone.type = 'square';
    tone.frequency.value = WHISTLE.hz; // kulağın en duyarlı olduğu aralık
    loud.gain.setValueAtTime(0, 0);
    for (let t = 0; t < WHISTLE.seconds; t += WHISTLE.every) {
      for (let k = 0; k < WHISTLE.blasts; k++) {
        loud.gain.setValueAtTime(1, t0 + t + k * 0.75);
        loud.gain.setValueAtTime(0, t0 + t + k * 0.75 + 0.5);
      }
    }
    tone.connect(loud);
    loud.connect(ctx.destination);
    tone.start();
    timer = window.setTimeout(stop, WHISTLE.seconds * 1000);
    label(true);
  };
  return stop;
}

/** Sekmeyi kurar; dönen işlev çalan düdüğü susturur. */
export function guide(): () => void {
  const $ = (id: string) => document.getElementById(id)!;
  checklist($('bag'), 'canta', BAG);
  checklist($('today'), 'bugun', TODAY);
  return whistle($('whistle'));
}
