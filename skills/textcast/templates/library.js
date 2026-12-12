(() => {
  const search = document.getElementById('idx-search');
  if (!search) return;

  const filters = document.getElementById('idx-filters');
  const feedback = document.querySelector('.idx-feedback');
  const count = document.getElementById('idx-count');
  const clear = document.getElementById('idx-clear');
  const empty = document.getElementById('idx-search-empty');
  const normalize = s => s.normalize('NFKC').toLowerCase();
  const sources = new Set();
  const groups = Array.from(document.querySelectorAll('.cat'), cat => ({
    cat, label: cat.querySelector('.cat-count'),
    rows: Array.from(cat.querySelectorAll('.spine-item'), row => {
      const { source, search } = row.dataset;
      sources.add(source);
      return { row, source, text: normalize(search) };
    })
  }));
  const format = n => count.dataset.format.replace('{n}', n);
  let source = '';
  let openBeforeSearch;
  let first;

  function filter() {
    const words = normalize(search.value).split(/\s+/).filter(Boolean);
    const active = !!(source || words.length);
    if (active && !openBeforeSearch) openBeforeSearch = groups.map(g => g.cat.open);
    let total = 0;
    first = null;
    groups.forEach(({ cat, label, rows }, i) => {
      let visible = 0;
      for (const item of rows) {
        const hit = (!source || source === item.source) && words.every(word => item.text.includes(word));
        item.row.hidden = !hit;
        if (hit) {
          visible++;
          first ||= item.row;
        }
      }
      cat.hidden = !visible;
      if (active && visible) cat.open = true;
      if (!active && openBeforeSearch) cat.open = openBeforeSearch[i];
      label.textContent = format(visible);
      total += visible;
    });
    if (!active) openBeforeSearch = null;
    for (const b of filters.children) b.setAttribute('aria-pressed', String(b.value === source));
    empty.hidden = !!total;
    feedback.hidden = !active;
    count.textContent = active ? format(total) : '';
  }

  if (sources.size > 1) {
    for (const value of ['', ...sources]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'idx-filter-btn';
      b.textContent = value || filters.dataset.allLabel;
      b.value = value;
      b.onclick = () => { source = value; filter(); };
      filters.appendChild(b);
    }
  }
  clear.onclick = () => {
    source = search.value = '';
    filter();
    search.focus();
  };
  search.addEventListener('input', filter);
  search.addEventListener('keydown', e => {
    if (e.isComposing || e.repeat) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (search.value) { search.value = ''; filter(); }
      else if (source) clear.click();
      else search.blur();
    }
    if (e.key === 'Enter' && first) first.querySelector('.spine-title').click();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.isComposing || e.metaKey || e.altKey || e.ctrlKey ||
        e.target.closest('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    search.focus();
    search.select();
  });

  // A return from the reader restores just this tab's shelf, without putting queries in URLs.
  const key = 'textcast_shelf:' + location.pathname;
  window.addEventListener('pagehide', () => {
    const state = {
      query: search.value, source, top: scrollY,
      open: openBeforeSearch || groups.map(g => g.cat.open)
    };
    try { sessionStorage.setItem(key, JSON.stringify(state)); } catch {}
  });
  const back = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
  let previous;
  if (location.hash === '#shelf' || back) {
    try { previous = JSON.parse(sessionStorage.getItem(key)); } catch {}
  }
  if (previous) {
    search.value = previous.query;
    if (sources.has(previous.source)) source = previous.source;
    if (previous.open?.length === groups.length) groups.forEach((g, i) => g.cat.open = previous.open[i]);
  }
  filter();

  // Only link to a title that still exists in this library.
  const resume = document.getElementById('idx-resume');
  function latest() {
    resume.hidden = true;
    try {
      const path = localStorage.getItem('textcast_latest:' + location.pathname);
      if (!path) return;
      const title = Array.from(document.querySelectorAll('.spine-title')).find(a => a.pathname === path);
      if (!title) return;
      const entry = JSON.parse(localStorage.getItem('textcast_prog:' + path.split('/').slice(-2).join('/')));
      if (!Number.isInteger(entry?.seg) || entry.seg < 1) return;
      resume.href = title.getAttribute('href') + '#read-' + entry.seg + '-' + (entry.side === 'src' ? 'src' : 'tgt') + '-96';
      resume.querySelector('bdi').textContent = title.textContent;
      resume.hidden = false;
    } catch {}
  }
  latest();
  if (previous && !back) window.scrollTo({ top: previous.top, behavior: 'instant' });
  window.addEventListener('pageshow', e => { if (e.persisted) latest(); });
})();
