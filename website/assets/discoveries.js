(() => {
  if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return;

  // Only explicit activations of the two public demo tab strips count. No key listeners,
  // text input, clipboard, persistence, or requests to a running gateway.
  const puzzles = [
    {
      selector: '#console .switcher',
      route: '135241',
      name: 'The fifth star',
      hint: 'Light all five stars. Each tap flips a star and both of its neighbors on the ring.',
      start: [0, 1, 0, 1, 0],
      goal: '11111',
      steps: [-1, 0, 1],
      radix: 2,
      reply: 'All five stars shine. A thread through the dark.',
    },
    {
      selector: '#connect .switcher',
      route: '123212321',
      name: 'The night switchboard',
      hint: 'Dial the default Phaedra port. Each drum advances itself and the next one, wrapping at the end.',
      start: [6, 4, 5, 5],
      goal: '8787',
      steps: [0, 1],
      radix: 10,
      reply: 'Port 8787. The call came from inside the house.',
    },
  ];
  const collected = new Set();

  function button(label, action) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = label;
    item.addEventListener('click', action);
    return item;
  }

  // A little guilloché print. The illustration is calculated only on demand.
  function print(plate, caption, index) {
    const [title, winding] = [
      ['Ariadne’s thread', 5],
      ['The folded signal', 7],
      ['Return to sender', 9],
    ][index];
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '-150 -115 300 230');
    svg.setAttribute('role', 'img');
    svg.setAttribute(
      'aria-label',
      'Fine silver threads loop into a flower with ' + (winding + 1) + ' petals.',
    );
    for (let layer = 0; layer < 21; layer++) {
      const line = document.createElementNS(svg.namespaceURI, 'path');
      const points = [];
      for (let i = 0; i < 360; i++) {
        const t = (Math.PI * i) / 180;
        const wave = winding * t + layer * 0.135;
        const x = 76 * Math.cos(t) + (49 - layer) * Math.cos(wave);
        const y = 59 * Math.sin(t) - (49 - layer) * Math.sin(wave);
        points.push(x.toFixed(2) + ',' + y.toFixed(2));
      }
      line.setAttribute('d', 'M' + points.join('L') + 'Z');
      svg.append(line);
    }
    plate.replaceChildren(svg);
    caption.textContent = 'Print 0' + (index + 1) + ' / 03 · ' + title;
  }

  function open(puzzle, trigger) {
    if (document.querySelector('dialog[open]')) return;
    const stars = puzzle === puzzles[0];
    const dialog = document.createElement('dialog');
    dialog.className = 'relay-vault';
    dialog.setAttribute('aria-labelledby', 'relay-title');
    dialog.setAttribute('aria-describedby', 'relay-instructions');
    dialog.innerHTML = `
      <div class="relay-head"><span>PHAEDRA / OFFLINE PUZZLE</span></div>
      <h2 id="relay-title"></h2>
      <p id="relay-instructions"></p>
      <div class="relay-plate"></div>
      <p role="status" aria-atomic="true"></p>
      <div class="relay-actions"></div>`;
    const head = dialog.querySelector('.relay-head');
    const title = dialog.querySelector('h2');
    const hint = dialog.querySelector('#relay-instructions');
    const plate = dialog.querySelector('.relay-plate');
    const status = dialog.querySelector('[role=status]');
    const actions = dialog.querySelector('.relay-actions');
    const close = button('Close', () => dialog.close());
    head.append(close);
    title.textContent = puzzle.name;
    hint.textContent = puzzle.hint;
    plate.classList.add(stars ? 'relay-stars' : 'relay-port');

    let values = puzzle.start.slice();
    let solved = false;
    const controls = values.map((_, i) =>
      button('', () => {
        if (solved) return;
        for (const step of puzzle.steps) {
          const at = (i + step + values.length) % values.length;
          values[at] = (values[at] + 1) % puzzle.radix;
        }
        render();
      }),
    );
    plate.append(...controls);
    const reset = button('Reset', () => {
      values = puzzle.start.slice();
      render();
      controls[0].focus();
    });
    const bonus = button('Open the print room', () => {
      head.querySelector('span').textContent = 'PHAEDRA / TWO SEALS';
      title.textContent = 'Loopback press';
      hint.textContent = 'Two routes, one sheet of light. Drawn in this tab.';
      plate.className = 'relay-plate relay-print';
      let index = 0;
      const next = button('Next print', () => {
        index = (index + 1) % 3;
        print(plate, status, index);
      });
      actions.replaceChildren(next);
      print(plate, status, index);
      next.focus();
    });
    actions.append(reset, bonus);

    function render() {
      solved = values.join('') === puzzle.goal;
      if (solved) collected.add(puzzle);
      controls.forEach((control, i) => {
        control.setAttribute('aria-disabled', String(solved));
        if (stars) {
          control.textContent = i + 1;
          control.setAttribute('aria-label', 'Star ' + (i + 1));
          control.setAttribute('aria-pressed', String(Boolean(values[i])));
        } else {
          control.textContent = values[i];
          control.setAttribute('aria-label', 'Drum ' + (i + 1) + ': ' + values[i]);
        }
      });
      bonus.hidden = collected.size !== puzzles.length;
      reset.textContent = solved ? 'Play again' : 'Reset';
      const reading = stars
        ? 'Lit stars: ' + (values.flatMap((v, i) => (v ? [i + 1] : [])).join(', ') || 'none')
        : 'Dial: ' + values.join(' · ');
      status.textContent = solved ? puzzle.reply + ' ' + collected.size + '/2 seals.' : reading;
    }

    render();
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)
        dialog.close();
    });
    dialog.addEventListener(
      'close',
      () => {
        dialog.remove();
        if (!document.querySelector('dialog[open]')) trigger.focus({ preventScroll: true });
      },
      { once: true },
    );
    document.body.append(dialog);
    dialog.showModal();
  }

  for (const puzzle of puzzles) {
    const strip = document.querySelector(puzzle.selector);
    if (!strip || strip.closest('form, [contenteditable]')) continue;
    const tabs = [...strip.querySelectorAll('button[aria-controls]')];
    let trail = '';
    const listen = (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const tab = event.target.closest('button');
      const index = tabs.indexOf(tab);
      if (index === -1 || tab.closest('form, [contenteditable]') || document.querySelector('dialog[open]'))
        return;
      trail += index + 1;
      while (!puzzle.route.startsWith(trail)) trail = trail.slice(1);
      strip.toggleAttribute('data-relay-glint', trail.length >= 3 && trail !== puzzle.route);
      if (trail !== puzzle.route) return;
      strip.removeEventListener('click', listen);
      // Even a perfect match merely reveals a button. Never take over tab navigation.
      const reveal = button('Open ' + puzzle.name, () => open(puzzle, reveal));
      reveal.className = 'relay-key';
      reveal.setAttribute('aria-haspopup', 'dialog');
      strip.after(reveal);
    };
    strip.addEventListener('click', listen);
  }
})();
