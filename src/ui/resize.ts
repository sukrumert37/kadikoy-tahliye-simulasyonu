/** Öğenin boyu değişince haber verir; ResizeObserver bilmeyen eski tarayıcılarda pencere boyuna bakar. */
export function onResize(el: HTMLElement, f: () => void): void {
  if ('ResizeObserver' in window) new ResizeObserver(f).observe(el);
  else (window as Window).addEventListener('resize', f);
}
