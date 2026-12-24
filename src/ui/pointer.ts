export interface Press { id: number; x: number; y: number; mouse: boolean; held: boolean }
type Handler = (p: Press) => void;

/** Fare ve parmak olaylarını tek dilde verir; işaretçi olayı bilmeyen eski tarayıcılarda dokunma olaylarına düşer. */
export function onPress(el: HTMLElement, h: { down?: Handler; move?: Handler; up?: Handler; cancel?: Handler }): void {
  if ('PointerEvent' in window) {
    const to = (f?: Handler) => (e: PointerEvent) => f?.({ id: e.pointerId, x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse', held: e.buttons > 0 });
    el.addEventListener('pointerdown', (e) => { if (e.button === 0) to(h.down)(e); });
    el.addEventListener('pointermove', to(h.move));
    el.addEventListener('pointerup', to(h.up));
    el.addEventListener('pointercancel', to(h.cancel));
    return;
  }
  const to = (f?: Handler) => (e: TouchEvent) => {
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      f?.({ id: t.identifier, x: t.clientX, y: t.clientY, mouse: false, held: true });
    }
  };
  const opts = { passive: false };
  el.addEventListener('touchstart', to(h.down), opts);
  el.addEventListener('touchmove', to(h.move), opts);
  el.addEventListener('touchend', to(h.up), opts);
  el.addEventListener('touchcancel', to(h.cancel), opts);
}
