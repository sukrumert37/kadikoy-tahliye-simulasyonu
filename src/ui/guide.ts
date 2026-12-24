import { memory } from './memory';

const BAG = ['İçme suyu', 'Dayanıklı yiyecek', 'İlk yardım malzemesi ve düzenli kullanılan ilaçlar', 'Kimlik, tapu, sigorta gibi evrakın kopyası',
  'El feneri, pilli radyo ve yedek pil', 'Düdük', 'Telefon şarj aleti ve taşınabilir pil', 'Mevsimine göre giysi, yağmurluk ve battaniye',
  'Temizlik ve hijyen malzemesi', 'Nakit para', 'Bebek, yaşlı, engelli ya da evcil hayvan için gerekenler'];

/** Afet çantası listesi; işaretler cihazda kalır. */
export function bagList(host: HTMLElement): void {
  const done = new Set((memory.get('canta') ?? '').split('|'));
  for (const item of BAG) {
    const li = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = done.has(item);
    box.onchange = () => {
      if (box.checked) done.add(item); else done.delete(item);
      memory.set('canta', Array.from(done).filter(Boolean).join('|'));
    };
    label.append(box, item);
    li.append(label);
    host.append(li);
  }
}
