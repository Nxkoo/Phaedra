document.documentElement.classList.add('js');
// Honor bookmarks from before /docs/ became the guide directory.
function followInstallBookmark() {
  const section = document.getElementById(location.hash.slice(1));
  if (section?.matches('.install-links a')) location.replace(section.href);
}
if (document.querySelector('.install-links')) {
  if (location.hash) followInstallBookmark();
  window.addEventListener('hashchange', followInstallBookmark);
}
for (const group of document.querySelectorAll('[data-switcher]')) {
  const list = group.querySelector('.switcher');
  const buttons = [...list.querySelectorAll('button')];
  list.setAttribute('role', 'tablist');
  function select(index) {
    const previous = list.querySelector('[aria-selected="true"]');
    buttons.forEach((button, i) => {
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      button.id = 'tab-' + panel.id;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(index === i));
      button.tabIndex = i === index ? 0 : -1;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', button.id);
      panel.hidden = index !== i;
    });
    if (previous && previous !== buttons[index]) {
      buttons[index].dispatchEvent(
        new CustomEvent('phaedra:tabchange', { bubbles: true, detail: { previous } }),
      );
    }
  }
  buttons.forEach((button, i) => {
    button.addEventListener('click', () => select(i));
    button.addEventListener('keydown', (e) => {
      const count = buttons.length;
      const index = {
        ArrowLeft: (i + count - 1) % count,
        ArrowRight: (i + 1) % count,
        Home: 0,
        End: count - 1,
      }[e.key];
      if (index === undefined) return;
      e.preventDefault();
      select(index);
      buttons[index].focus();
    });
  });
  select(0);
}
const menu = document.querySelector('.mobile-menu');
document.addEventListener('click', (event) => {
  if (!menu.contains(event.target) || event.target.closest('a')) menu.open = false;
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && menu.open) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});

for (const button of document.querySelectorAll('[data-copy]')) {
  let timer;
  button.addEventListener('click', async () => {
    const code = button.closest('.snippet').querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.dataset.copy = 'copied';
      button.textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.dataset.copy = 'selected';
      button.textContent = 'Selected';
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.dataset.copy = '';
      button.textContent = 'Copy';
    }, 2500);
  });
}

const viewer = document.getElementById('viewer');
for (const shot of document.querySelectorAll('.shot')) {
  shot.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const image = viewer.querySelector('img');
    image.src = shot.href;
    image.alt = shot.querySelector('img').alt;
    viewer.querySelector('span').textContent = document.getElementById(
      'tab-' + shot.closest('figure').id,
    ).textContent;
    viewer.querySelector('a').href = shot.href;
    viewer.showModal();
  });
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      dialog.close();
  });
}

const search = document.getElementById('search');
const input = document.getElementById('query');
const list = document.getElementById('results');
const statusLine = document.getElementById('matches');
let records;
function showResults() {
  if (!records) return;
  const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = records
    .map((item) => {
      const title = item.title.toLowerCase();
      const full = title + ' ' + item.section.toLowerCase() + ' ' + item.body.toLowerCase();
      if (!terms.length) return !item.url.includes('#') ? { item, score: 1 } : null;
      if (!terms.every((word) => full.includes(word))) return null;
      return {
        item,
        score: terms.filter((word) => title.includes(word)).length + (title === terms.join(' ') ? 5 : 0),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
  list.replaceChildren();
  for (const { item } of matches) {
    const link = document.createElement('a');
    link.href = item.url;
    const section = document.createElement('small');
    section.textContent = item.section;
    link.append(item.title, section);
    link.addEventListener('click', () => search.close());
    list.append(link);
  }
  list.scrollTop = 0;
  statusLine.dataset.state = matches.length ? 'ready' : 'empty';
  statusLine.textContent = !terms.length
    ? 'All guides'
    : matches.length
      ? matches.length + ' result' + (matches.length === 1 ? '' : 's')
      : 'No results. Try “token”, “models” or “routing”.';
}
async function openSearch() {
  menu.open = false;
  input.value = '';
  search.showModal();
  input.focus();
  if (!records) {
    list.setAttribute('aria-busy', 'true');
    statusLine.dataset.state = 'loading';
    statusLine.textContent = 'Loading guides…';
    try {
      const res = await fetch('/assets/search.json');
      if (!res.ok) throw new Error('Search index unavailable');
      records = await res.json();
    } catch {
      statusLine.dataset.state = 'error';
      statusLine.textContent = 'Could not load search. Close this window to browse the docs.';
      return;
    } finally {
      list.removeAttribute('aria-busy');
    }
  }
  showResults();
}
input.addEventListener('input', showResults);
document.querySelector('[data-search]').addEventListener('click', openSearch);
document.addEventListener('keydown', (event) => {
  if (
    document.querySelector('dialog[open]') ||
    event.altKey ||
    event.target.closest('input,textarea,select,[contenteditable]')
  )
    return;
  if (
    (event.key === '/' && !event.metaKey && !event.ctrlKey) ||
    (event.key === 'k' && (event.metaKey || event.ctrlKey))
  ) {
    event.preventDefault();
    openSearch();
  }
});
search.addEventListener('keydown', (event) => {
  const links = [...list.querySelectorAll('a')];
  if (event.key === 'Enter' && event.target === input) {
    event.preventDefault();
    links[0]?.click();
    return;
  }
  if (!links.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  const index = links.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
  if (index < 0 || index >= links.length) input.focus();
  else links[index].focus();
});

const toc = [...document.querySelectorAll('.toc a')];
if (toc.length) {
  const headings = toc.map((a) => document.getElementById(a.hash.slice(1)));
  let active;
  function markSection() {
    const current = headings.findLastIndex((h) => h.getBoundingClientRect().top < 132);
    if (active === current) return;
    active = current;
    toc.forEach((a, i) => {
      if (current === i) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('scroll', markSection, { passive: true });
  markSection();
}
