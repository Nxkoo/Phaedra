(() => {
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');

  // The three leads use gateway.svg's viewBox. Only the light travels; the SVG
  // and its native image fallback stay sharp even on a slow initial load.
  const art = document.querySelector('.hero .art img');
  function trace() {
    if (!motion.matches || !art.naturalWidth) return;
    const svg = 'http://www.w3.org/2000/svg';
    const signal = document.createElementNS(svg, 'svg');
    signal.setAttribute('class', 'gateway-trace');
    signal.setAttribute('viewBox', '0 0 620 476');
    signal.setAttribute('aria-hidden', 'true');
    signal.setAttribute('width', '0');
    signal.setAttribute('height', '0');
    for (const lead of [
      'M32 77L104 118H137L181 143',
      'M24 375L113 324H147L173 309',
      'M470 190L508 168H534L606 127',
    ]) {
      const path = document.createElementNS(svg, 'path');
      path.setAttribute('d', lead);
      path.setAttribute('pathLength', '100');
      signal.append(path);
    }
    art.after(signal);
  }
  if (art?.complete) trace();
  else art?.addEventListener('load', trace, { once: true });

  // The selected tab already owns its underline. Animate it back from the old
  // position only when both controls share a row (mobile tabs can wrap).
  if (typeof KeyframeEffect !== 'undefined' && 'pseudoElement' in KeyframeEffect.prototype) {
    let stroke;
    document.addEventListener('phaedra:tabchange', ({ target, detail }) => {
      if (!motion.matches) return;
      const from = detail.previous.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      if (!to.width || !from.width) return;
      const start =
        Math.abs(from.bottom - to.bottom) < 2
          ? 'translateX(' + (from.left - to.left) + 'px) scaleX(' + from.width / to.width + ')'
          : 'scaleX(.3)';
      stroke?.cancel();
      stroke = target.animate([{ transform: start }, { transform: 'none' }], {
        duration: 230,
        easing: 'cubic-bezier(.2,.75,.25,1)',
        pseudoElement: '::after',
      });
    });
    motion.addEventListener('change', () => stroke?.cancel());
  }

  // Never put content into a hidden waiting state. Observe only below-fold
  // sections, once each. Anchors, keyboard focus and reduced motion win.
  if (motion.matches && 'IntersectionObserver' in window) {
    const sections = document.querySelectorAll('.section-title, .explain, .more > a');
    if (!sections.length) return;
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        if (!target.closest(':target') && !target.matches(':focus-within')) {
          target.classList.add('section-arrival');
        }
      }
    });
    for (const section of sections) {
      if (section.getBoundingClientRect().top >= innerHeight) observer.observe(section);
    }
  }
})();
