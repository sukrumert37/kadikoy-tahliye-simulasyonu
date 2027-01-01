import { t } from '../dil';
import { whistle } from './whistle';

/**
 * Acil durum düğmeleri ve tam ekran soruları. Haritadan bağımsızdır: harita daha kurulmadan ya da hiç açılmazsa da çalışır.
 * Kural: sarsıntı sürerken yol gösterilmez; yola ancak "sarsıntı durdu" denip dışarıda olunduğu söylenince çıkılır.
 */
export interface Now {
  /** Haritanın ve alan listesinin tarihi; açılışta ve bölge değişince yazılır */
  dates(map: string, list: string): void;
  /** Dil değişince durum satırını yeniden yazar */
  redraw(): void;
}

type Step = 'shake' | 'where' | 'inside' | 'stuck';
const $ = (id: string) => document.getElementById(id)!;

export function emergency(setOff: () => void): Now {
  const ask = $('ask');
  let back: HTMLElement | null = null, quiet: () => void = () => { /* düdük çalmıyor */ };

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string, cls = '') => Object.assign(document.createElement(tag), { textContent: text && t(text), className: cls });
  const button = (text: string, act: () => void, cls = 'act') => { const b = make('button', text, cls); b.onclick = act; return b; };
  const call = () => Object.assign(make('a', '112’yi ara', 'act call'), { href: 'tel:112' });
  const list = (items: string[]) => { const ol = make('ol', ''); for (const t of items) ol.append(make('li', t)); return ol; };

  function close(): void {
    quiet();
    ask.hidden = true;
    for (const id of ['now', 'map', 'panel']) $(id).removeAttribute('inert');
    if (back && back.isConnected) back.focus();
  }
  function route(): void { back = null; close(); setOff(); }

  function show(step: Step): void {
    quiet();
    if (ask.hidden) back = document.activeElement as HTMLElement | null;
    ask.textContent = '';
    const box = make('div', ''), head = make('h2', '');
    head.id = 'askHead';
    head.tabIndex = -1;
    box.append(head);
    if (step === 'shake') {
      head.textContent = t('Yerinde kal');
      const dl = make('dl', '');
      for (const [k, v] of [['Çök', 'Olduğun yerde dizlerinin üstüne çök.'], ['Kapan', 'Başını ve enseni koru. Yanında sağlam bir masa varsa altına gir.'], ['Tutun', 'Sağlam bir yere tutun, sarsıntı durana kadar bırakma.']]) dl.append(make('dt', k), make('dd', v));
      box.append(dl,
        make('p', 'Koşma. Merdivene, balkona, asansöre gitme.', 'strong'),
        make('p', 'Dışarıdaysan binadan, duvardan, direkten uzaklaş; çömel, başını koru. Araçtaysan sağa çek, dur. Çevren açıksa içinde bekle; bina, köprü, ağaç, direk ya da tel yanındaysan anahtarı üstünde bırak, açık yere git.'),
        button('Sarsıntı durdu', () => show('where')));
    } else if (step === 'where') {
      head.textContent = t('Neredesin?');
      box.append(button('Dışarıdayım, yolu göster', route), button('Bina içindeyim', () => show('inside')), button('Çıkamıyorum', () => show('stuck'), 'act plain'),
        make('p', 'Yer yeniden sallanırsa yürümeyi bırak: çök, kapan, tutun.'));
    } else if (step === 'inside') {
      head.textContent = t('Sırayla, koşmadan');
      box.append(list([
        'Kendine ve yanındakilere bak.',
        'Gaz kokusu varsa hiçbir düğmeye dokunma, ateş yakma. Vanayı kapat, kapıyı pencereyi aç, hemen çık.',
        'Koku yoksa gaz vanasını, suyu ve elektriği kapat.',
        'Ayakkabını giy, hazırsa çantanı al.',
        'Merdiven sağlam görünüyorsa in. Asansöre binme.']),
      button('Dışarı çıktım, yolu göster', route), button('Çıkamıyorum', () => show('stuck'), 'act plain'));
    } else {
      head.textContent = t('Gücünü koru');
      const w = button('', () => { /* whistle bağlar */ });
      box.append(call(), w, make('p', '', 'say'), list([
        'Arama açılmazsa 112’yi tuşlardan çevir. Nerede olduğunu, kaç kişi olduğunuzu söyle.',
        'Ağzını ve burnunu kapat, toz kaldırma, ateş yakma.',
        'Boruya ya da duvara aralıklarla vur. Sürekli bağırma.']));
      quiet = whistle(w, box.querySelector('.say') as HTMLElement);
    }
    box.append(button('Haritaya dön', close, 'shut'));
    ask.append(box);
    ask.hidden = false;
    ask.scrollTop = 0;
    for (const id of ['now', 'map', 'panel']) $(id).setAttribute('inert', '');
    head.focus();
  }

  $('shake').onclick = () => show('shake');
  $('go').onclick = () => show('where');
  ask.onkeydown = (e) => {
    if (e.key === 'Escape') return close();
    if (e.key !== 'Tab') return;
    // Klavyeyle gezen kişi, açık yönergenin dışındaki düğmelere kaçmasın
    const all = ask.querySelectorAll<HTMLElement>('button, a'), first = all[0], last = all[all.length - 1], at = document.activeElement;
    if (e.shiftKey ? at === first || !Array.from(all).some((b) => b === at) : at === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  };

  let known: [string, string] | null = null;
  const state = () => {
    const off = navigator.onLine === false;
    $('state').textContent = [off ? t('İnternet yok, kayıtlı harita kullanılıyor.') : '', known ? t('Harita {0}, alan listesi {1} tarihli.', known[0], known[1]) : '', t('Canlı hasar bilgisi yok.')].filter(Boolean).join(' ');
    $('state').classList.toggle('off', off);
  };
  window.addEventListener('online', state);
  window.addEventListener('offline', state);
  state();
  return { dates(map, list) { known = [map, list]; state(); }, redraw: state };
}
