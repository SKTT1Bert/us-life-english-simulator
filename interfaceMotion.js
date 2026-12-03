/* Keep navigation synchronous. Motion follows the UI, never delays it. */
(() => {
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const active = new Map();
  const settle = 'cubic-bezier(.22,.78,.24,1)';
  function enabled() {
    return !preference.matches && typeof Element.prototype.animate === 'function';
  }
  function cancel(element) { active.get(element)?.cancel(); }
  function play(element, frames, duration, options = {}) {
    if (!enabled() || !element?.isConnected || document.documentElement.classList.contains('home-scene-motion')) return;
    cancel(element);
    const animation = element.animate(frames, { duration, easing: settle, ...options });
    active.set(element, animation);
    const remove = () => { if (active.get(element) === animation) active.delete(element); };
    animation.onfinish = animation.oncancel = remove;
    return animation;
  }
  preference.addEventListener?.('change', () => {
    if (preference.matches) active.forEach(animation => animation.cancel());
  });
  window.InterfaceMotion = {
    enabled, cancel, play,
    page(element) {
      play(element, [{ opacity: .56, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], 205);
    },
    panel(element, direction) {
      play(element, [{ opacity: .58, transform: `translateX(${direction * 9}px)` }, { opacity: 1, transform: 'none' }], 210);
    }
  };
})();
