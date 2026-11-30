export function createToolbarFold(panel, button) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let animation;

  function clearAnimation() {
    animation?.cancel();
    animation = undefined;
    panel.inert = false;
    delete panel.dataset.folding;
  }

  return function setVisibility(available, open, animate = false) {
    clearAnimation();
    button.hidden = !available || open;
    if (!available || open || !animate || panel.hidden || reducedMotion.matches) {
      panel.hidden = !available || !open;
      return;
    }

    const from = panel.getBoundingClientRect();
    const to = button.getBoundingClientRect();
    if (!from.width || !from.height || !to.width || !to.height) {
      panel.hidden = true;
      return;
    }

    const scale = Math.min(to.width / from.width, to.height / from.height);
    const dx = to.left + (to.width - from.width) / 2 - from.left;
    const dy = to.top + (to.height - from.height) / 2 - from.top;
    panel.inert = true;
    panel.dataset.folding = "";
    animation = panel.animate([
      { transformOrigin: "center", transform: "translate(0, 0) scale(1)", opacity: 1 },
      { transformOrigin: "center", transform: `translate(${dx * .72}px, ${dy * .72}px) scale(${Math.sqrt(scale)})`,
        opacity: .74, offset: .66 },
      { transformOrigin: "center", transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0 },
    ], { duration: 320, easing: "cubic-bezier(.38, .05, .17, 1)", fill: "forwards" });
    animation.onfinish = () => {
      panel.hidden = true;
      clearAnimation();
    };
  };
}
