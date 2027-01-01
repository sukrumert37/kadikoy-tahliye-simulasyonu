import { t } from '../dil';
import { memory } from './memory';
import { whistle } from './whistle';

const BAG = ['İçme suyu', 'Dayanıklı yiyecek', 'İlk yardım malzemesi ve düzenli kullanılan ilaçlar', 'Kimlik, tapu, sigorta gibi evrakın kopyası',
  'El feneri, pilli radyo ve yedek pil', 'Düdük', 'Telefon şarj aleti ve taşınabilir pil', 'Mevsimine göre giysi, yağmurluk ve battaniye',
  'Temizlik ve hijyen malzemesi', 'Nakit para', 'Bebek, yaşlı, engelli ya da evcil hayvan için gerekenler'];

const TODAY = ['Dolapları ve devrilebilecek eşyayı duvara sabitle', 'Gaz ve su vanasının, elektrik sigortasının yerini evdeki herkese göster',
  'Çök, kapan, tutun hareketini ailenle dene', 'Toplanma alanına ailenle bir kez yürü', 'Bölge dışından, herkesin mesaj yazacağı bir yakınını seç',
  'Evrakın kopyasını su geçirmez poşete koy, bir kopyasını o yakınına ver', 'Binanın depreme dayanıklılığını uzmana sor'];

/** İşaretlenebilen liste; işaretler cihazda kalır. Dönen işlev işaretleri kaldırır. */
function checklist(host: HTMLElement, key: string, items: string[]): () => void {
  const done = new Set((memory.get(key) ?? '').split('|'));
  for (const item of items) {
    const li = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = done.has(item);
    box.onchange = () => {
      if (box.checked) done.add(item); else done.delete(item);
      memory.set(key, Array.from(done).filter(Boolean).join('|'));
    };
    label.append(box, t(item));
    li.append(label);
    host.append(li);
  }
  return () => {
    done.clear();
    Array.from(host.querySelectorAll('input')).forEach((i) => { i.checked = false; });
  };
}

export interface Guide { stop(): void; /** İşaretleri kaldırır */ forget(): void }

/** "Ne yapmalı" sekmesini kurar. */
export function guide(): Guide {
  const $ = (id: string) => document.getElementById(id)!;
  const bag = checklist($('bag'), 'canta', BAG), today = checklist($('today'), 'bugun', TODAY);
  return { stop: whistle($('whistle'), $('whistleNote')), forget: () => { bag(); today(); } };
}
