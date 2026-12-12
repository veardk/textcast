(function () {
  const dataEl = document.getElementById('textcast-data');
  const DATA = dataEl ? JSON.parse(dataEl.textContent) : { modes: ['src'], player: null, times: [] };
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const root = document.documentElement;

  const SIZE_KEY = 'textcast_size';
  const MODE_KEY = 'textcast_mode';
  const BI_KEY = 'textcast_bi_layout';
  const GUIDE_KEY = 'textcast_guides_open';

  function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  // Closely spaced contours form a sound wave on the cover.
  function drawCover(cover) {
    let contours = '';
    for (let i = 0; i < 24; i++) {
      const t = i / 23;
      contours += `<path d="M0 ${132 + i}
        C78 ${132+i} 101 ${-42+212*t} 192 ${80+48*t}
        C275 ${191-101*t} 305 ${-7+170*t} 420 ${128+i}"/>`;
    }
    cover.insertAdjacentHTML('beforeend', `<svg class="landscape" aria-hidden="true" viewBox="0 0 420 200">
      <defs>
        <linearGradient id="ink"><stop stop-color="currentColor" stop-opacity="0"/>
          <stop offset=".25" stop-color="currentColor"/><stop offset=".74" stop-color="currentColor"/>
          <stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient>
      </defs>
      <circle cx="247" cy="59" r="48" stroke="var(--sun)" fill="none" stroke-dasharray="1 4" opacity=".75"/>
      <circle cx="247" cy="59" r="30" fill="var(--sun)"/>
      <circle class="moon-shadow" cx="257" cy="50" r="26" fill="var(--parchment)"/>
      <path class="orbit" d="M-28-9a60 10 0 1 0 56 0" transform="translate(247 59) rotate(-24)"
        fill="none" stroke="var(--parchment)" stroke-width="4"/>
      <path class="orbit" d="M-28-9a60 10 0 1 0 56 0" transform="translate(247 59) rotate(-24)"
        fill="none" stroke="var(--accent)" stroke-width="1.6"/>
      <path class="sun-lines" d="M218 63h58m-57 6h56m-55 6h54m-49 6h44m-37 6h30"
        stroke="var(--parchment)" stroke-width="3"/>
      <path class="petals" fill="var(--sun)" d="M109 29q15-5 20 9-12 3-20-9m50-17q2 14-13 17 1-13 13-17m34 36q-13 1-16-10 10-3 16 10m113 14q-2-13 11-16 2 10-11 16"/>
      <path class="stars" d="M149 20v10m-5-5h10m-31 12v6m-3-3h6m40-1v8m-4-4h8m143-14v8m-4-4h8"
        stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      <path class="birds" d="M137 23q6-1 10 4 2-6 9-7m7 15q4-1 7 2 2-4 6-5"
        stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/>
      <path d="M152 156h144m-127 6h79m9 0h25m-91 6h64m-51 6h30" fill="none" stroke="currentColor" opacity=".32"/>
      <g fill="none" stroke="url(#ink)" stroke-width="1">${contours}</g>
    </svg>`);
  }

  const cover = document.querySelector('.cover');
  if (cover) drawCover(cover);

  // ---------- 1. Aa Appearance Menu (Theme / Font / Size)
  function fitPopover(panel, trigger) {
    const r = trigger.getBoundingClientRect();
    const below = innerHeight - r.bottom;
    const cap = panel === tocPopover ? 680 : 460;
    const above = below < Math.min(cap, panel.scrollHeight) + 24 && r.top > below;
    panel.classList.toggle('opens-above', above);
    panel.style.maxHeight = Math.max(0, Math.min(cap, (above ? r.top : below) - 24)) + 'px';
  }

  function buildAaSlot(slot) {
    slot.setAttribute('data-textcast-action', '');
    const aaLabel = slot.dataset.aaLabel || 'Aa';
    const themeLabel = slot.dataset.themeLabel || 'Theme';
    const themeNames = (slot.dataset.themeLabels || 'Ink|Snow|Tea|Blossom|Dusk|Galaxy').split('|');
    const fontLabel = slot.dataset.fontLabel || 'Font';
    const fontNames = (slot.dataset.fontLabels || 'Serif|Sans|Kai').split('|');
    const sizeLabel = slot.dataset.sizeLabel || 'Size';
    const sizeNames = (slot.dataset.sizeLabels || 'S|M|L').split('|');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'aa-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', aaLabel);
    btn.title = aaLabel;
    btn.textContent = 'Aa';

    const pop = document.createElement('div');
    pop.className = 'aa-popover';
    pop.hidden = true;
    pop.id = 'appearance-options';
    btn.setAttribute('aria-controls', pop.id);

    function addGroup(title, keys, names, attr) {
      const custom = attr === 'setFont';
      const grp = document.createElement(custom ? 'details' : 'div');
      grp.className = 'aa-group';
      const lbl = document.createElement(custom ? 'summary' : 'div');
      lbl.className = 'aa-group-label';
      lbl.textContent = title;
      if (custom) {
        const current = document.createElement('span');
        current.className = 'aa-current';
        lbl.appendChild(current);
        grp.addEventListener('toggle', () => {
          if (pop.hidden) return;
          fitPopover(pop, btn);
          if (grp.open) pop.scrollTop = pop.scrollHeight;
        });
      }
      const seg = document.createElement('div');
      seg.className = 'aa-seg';
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', title);
      keys.forEach((k, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'aa-opt';
        b.dataset[attr] = k;
        b.textContent = names[i] || k;
        if (attr === 'setTheme') {
          seg.classList.add('theme-grid');
          const sample = document.createElement('span');
          sample.className = 'theme-sample';
          sample.setAttribute('aria-hidden', 'true');
          sample.textContent = 'Aa';
          b.setAttribute('aria-label', names[i] || k);
          b.prepend(sample);
        }
        seg.appendChild(b);
      });
      grp.appendChild(lbl);
      grp.appendChild(seg);
      pop.appendChild(grp);
    }

    addGroup(themeLabel, textcastAppearance.themes, themeNames, 'setTheme');
    addGroup(sizeLabel, ['sm', 'md', 'lg'], sizeNames, 'setSize');
    addGroup(fontLabel, ['serif', 'sans', 'kai'], fontNames, 'setFont');

    slot.appendChild(btn);
    slot.appendChild(pop);

    btn.addEventListener('click', e => {
      e.stopPropagation();
      const willOpen = pop.hidden;
      closeAllPopovers();
      pop.hidden = !willOpen;
      btn.setAttribute('aria-expanded', String(willOpen));
      if (!willOpen) return;
      pop.querySelector('details').open = false;
      pop.scrollTop = 0;
      fitPopover(pop, btn);
      if (!e.detail) pop.querySelector('[data-set-theme][aria-pressed=true]').focus();
    });
    // Tab moves between preferences. Arrow keys preview each choice within a group.
    pop.addEventListener('keydown', e => {
      const opt = e.target.closest('.aa-opt');
      if (!opt || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
      const options = $$('.aa-opt', opt.parentElement);
      const dir = root.dir === 'rtl' ? -1 : 1;
      const step = opt.dataset.setTheme ? 3 : 1;
      const delta = {ArrowRight: dir, ArrowLeft: -dir, ArrowDown: step, ArrowUp: -step}[e.key];
      if (!delta && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const index = e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 :
        (options.indexOf(opt) + delta + options.length) % options.length;
      options[index].focus();
      options[index].click();
    });
    pop.addEventListener('click', e => {
      const opt = e.target.closest('.aa-opt');
      if (!opt) return;
      const a = anchorSeg();
      if (opt.dataset.setTheme) {
        textcastAppearance.setTheme(opt.dataset.setTheme);
      } else if (opt.dataset.setFont) {
        textcastAppearance.setFont(opt.dataset.setFont);
      } else if (opt.dataset.setSize) {
        root.setAttribute('data-size', opt.dataset.setSize);
        safeSet(SIZE_KEY, opt.dataset.setSize);
      }
      syncAppearance();
      restoreAnchor(a);
      fitPopover(pop, btn);
    });
  }

  function syncAppearance() {
    const th = root.getAttribute('data-theme') || 'light';
    const fn = root.getAttribute('data-font') || 'serif';
    const sz = root.getAttribute('data-size') || 'md';
    for (const b of $$('.aa-opt')) {
      const {setTheme, setFont, setSize} = b.dataset;
      if (setTheme) b.dataset.sampleFont = textcastAppearance.fonts[setTheme];
      const selected = setTheme === th || setFont === fn || setSize === sz;
      b.setAttribute('aria-pressed', String(selected));
      b.tabIndex = selected ? 0 : -1;
      if (setFont === fn) b.closest('details').querySelector('.aa-current').textContent = b.textContent;
    }
  }

  const tools = document.getElementById('tools-bar');
  const tocTrigger = document.getElementById('toc-trigger');
  const tocPopover = document.getElementById('toc-popover');
  const modeTrigger = document.getElementById('mode-trigger');
  const modePopover = document.getElementById('mode-popover');
  const pin = document.getElementById('pin-toc');
  const rail = document.querySelector('.toc-rail');
  const wide = matchMedia('(min-width: 1100px)');
  let pinRequested = safeGet('textcast_pin_toc') === '1';
  let pinned = false;

  function closeAllPopovers() {
    $$('.aa-popover').forEach(p => (p.hidden = true));
    $$('.aa-btn').forEach(b => b.setAttribute('aria-expanded', 'false'));
    if (modePopover) modePopover.hidden = true;
    modeTrigger?.setAttribute('aria-expanded', 'false');
    if (tocPopover && !pinned) tocPopover.hidden = true;
    if (!pinned) tocTrigger?.setAttribute('aria-expanded', 'false');
  }

  // A single contents list moves between the menu and the optional wide-screen rail.
  function syncRail() {
    if (!rail || !tocPopover) return;
    const next = pinRequested && wide.matches && !document.body.matches('.focused, .mode-bi.bi-side');
    if (next === pinned) return;
    pinned = next;
    document.body.classList.toggle('toc-pinned', pinned);
    pin.setAttribute('aria-pressed', String(pinned));
    tocTrigger.setAttribute('aria-expanded', String(pinned));
    tocPopover.style.maxHeight = '';
    tocPopover.hidden = !pinned;
    (pinned ? rail : tools).appendChild(tocPopover);
    if (pinned) revealTopic();
  }

  function togglePin() {
    const a = anchorSeg();
    pinRequested = !pinned;
    safeSet('textcast_pin_toc', pinRequested ? '1' : '0');
    syncRail();
    restoreAnchor(a);
    (pinned ? pin : tocTrigger).focus({preventScroll: true});
  }

  function revealTopic() {
    const active = tocPopover.querySelector('.is-active');
    if (active) tocPopover.scrollTop = active.offsetTop - tocPopover.clientHeight / 3;
    return active;
  }

  $$('[data-aa-slot]').forEach(buildAaSlot);
  syncAppearance();
  pin?.addEventListener('click', togglePin);
  wide.addEventListener('change', syncRail);

  function disclosure(trigger, panel, initialFocus) {
    if (!trigger || !panel) return;
    trigger.addEventListener('click', e => {
      if (trigger === tocTrigger && pinned) return togglePin();
      const opening = panel.hidden;
      closeAllPopovers();
      if (!opening) return;
      panel.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      fitPopover(panel, trigger);
      const active = initialFocus();
      if (!e.detail) active?.focus({ preventScroll: true });
    });
  }
  disclosure(tocTrigger, tocPopover, revealTopic);
  disclosure(modeTrigger, modePopover, () => modePopover.querySelector('.mode-btn[aria-pressed=true]'));
  tocPopover?.addEventListener('click', e => {
    if (e.target.closest('a')) closeAllPopovers();
  });

  function dismissOutside(e) {
    // Clicking inside a pinned contents rail should also dismiss a floating menu.
    const panel = e.target.closest('.aa-slot, #toc-popover, #toc-trigger, #mode-trigger, #mode-popover');
    if (!panel || (pinned && panel === tocPopover)) closeAllPopovers();
  }
  document.addEventListener('click', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey ||
        e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'Escape') {
      const opener = document.querySelector('.aa-btn[aria-expanded=true], #mode-trigger[aria-expanded=true], body:not(.toc-pinned) .toc-trigger[aria-expanded=true]');
      closeAllPopovers();
      if (opener) opener.focus({ preventScroll: true });
      else if (document.body.classList.contains('focused')) toggleFocus();
    } else if (e.key === 'f' && focusBtn && !e.repeat) {
      toggleFocus();
    } else if (e.key === 'b' && modeTrigger && !e.repeat) {
      closeAllPopovers();
      setMode(document.body.classList.contains('mode-bi') ? lastSingle : 'bi', true);
    }
  });

  // Keep the open panel and keyboard focus when a phone rotates or the chat pane resizes.
  window.addEventListener('resize', () => {
    for (const btn of $$('.aa-btn[aria-expanded=true]')) fitPopover(btn.nextElementSibling, btn);
    if (modePopover && !modePopover.hidden) fitPopover(modePopover, modeTrigger);
    if (tocPopover && !pinned && !tocPopover.hidden) fitPopover(tocPopover, tocTrigger);
  });

  // ---------- 2. Reading mode (src / tgt / bi) & Bilingual layout (stack / side)
  const MODES = DATA.modes || ['src'];
  const focusBtn = document.getElementById('focus-mode');
  const firstChapter = document.querySelector('.topic');
  const languageCode = side => document.querySelector('.col-' + side)?.lang.split('-')[0].toUpperCase();
  const codes = {src: languageCode('src'), tgt: languageCode('tgt')};
  let lastSingle = 'tgt';
  let lastScroll = 0;
  function showTools() {
    tools?.classList.remove('receded');
    lastScroll = scrollY;
  }
  if (tools) {
    tools.addEventListener('focusin', showTools);
    document.addEventListener('pointermove', e => {
      if (e.clientY < 42 && tools.classList.contains('receded')) showTools();
    }, { passive: true });
  }
  const paragraphs = $$('.para');
  const barHeight = () => tools?.offsetHeight || 0;

  function toggleFocus() {
    closeAllPopovers();
    const a = anchorSeg();
    const on = document.body.classList.toggle('focused');
    focusBtn.setAttribute('aria-pressed', String(on));
    syncRail();
    restoreAnchor(a);
    showTools();
  }
  if (focusBtn) focusBtn.addEventListener('click', toggleFocus);

  // Paragraphs stay in document order even when the two languages run side by side.
  function anchorSeg() {
    if (!firstChapter || firstChapter.getBoundingClientRect().top > barHeight() + 16) return null;
    const edge = barHeight() + 10;
    let lo = 0, hi = paragraphs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (paragraphs[mid].getBoundingClientRect().bottom <= edge) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < paragraphs.length; i++) {
      if (paragraphs[i].getBoundingClientRect().top >= innerHeight) break;
      for (const seg of $$('.seg', paragraphs[i])) {
        if (!seg.offsetParent) continue;
        const r = seg.getBoundingClientRect();
        if (r.bottom > edge) return { seg, top: r.top, height: r.height };
      }
    }
    return null;
  }

  function visibleSeg(id) {
    const tgt = document.getElementById(`seg${id}-tgt`);
    if (tgt?.offsetParent) return tgt;
    const src = document.getElementById(`seg${id}-src`);
    return src?.offsetParent ? src : null;
  }

  function restoreAnchor(a) {
    if (!a) return;
    const target = a.seg.offsetParent ? a.seg : visibleSeg(a.seg.dataset.seg);
    if (!target) return;
    const r = target.getBoundingClientRect();
    // Preserve the visible fraction when the first sentence spans several lines.
    const edge = barHeight() + 10;
    const top = a.top >= edge ? a.top : edge - (edge - a.top) * r.height / a.height;
    window.scrollBy({ top: r.top - top, behavior: 'instant' });
  }

  function setMode(mode, keep) {
    if (!MODES.includes(mode)) mode = DATA.defaultMode || MODES[0];
    const a = keep ? anchorSeg() : null;
    ['src', 'tgt', 'bi'].forEach(m => document.body.classList.toggle('mode-' + m, m === mode));
    $$('.mode-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    if (modeTrigger) {
      const option = modePopover.querySelector('.mode-btn[aria-pressed=true]');
      const label = option.dataset.label || option.textContent;
      modeTrigger.querySelector('span').textContent = label;
      modeTrigger.dataset.compact = codes[mode] || codes.src + '/' + codes.tgt;
      modeTrigger.setAttribute('aria-label', modeTrigger.title + ' · ' + label);
    }
    syncRail();
    if (mode !== 'bi') lastSingle = mode;
    if (keep) safeSet(MODE_KEY, mode);
    restoreAnchor(a);
  }

  const parallel = matchMedia('(min-width: 961px)');
  let preferredLayout = safeGet(BI_KEY) === 'side' ? 'side' : 'stack';
  function setBiLayout(layout, keep) {
    if (keep) {
      preferredLayout = layout;
      safeSet(BI_KEY, layout);
    }
    const bi = parallel.matches ? layout : 'stack';
    const a = keep ? anchorSeg() : null;
    document.body.classList.toggle('bi-stack', bi === 'stack');
    document.body.classList.toggle('bi-side', bi === 'side');
    $$('.bi-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.bi === bi)));
    syncRail();
    restoreAnchor(a);
  }

  modePopover?.addEventListener('click', e => {
    const option = e.target.closest('button');
    if (!option) return;
    if (option.dataset.mode) setMode(option.dataset.mode, true);
    if (option.dataset.bi) setBiLayout(option.dataset.bi, true);
    if (option.dataset.mode === 'bi' && parallel.matches) {
      fitPopover(modePopover, modeTrigger);
    } else {
      closeAllPopovers();
      modeTrigger.focus({ preventScroll: true });
    }
  });
  modePopover?.querySelector('[data-mode=bi]').setAttribute('aria-keyshortcuts', 'b');
  if (MODES.length > 1) {
    setMode(safeGet(MODE_KEY), false);
    setBiLayout(preferredLayout, false);
    parallel.addEventListener('change', () => setBiLayout(preferredLayout, false));
  }

  syncRail();

  // ---------- 3. Collapsible Chapter Guides (Analysis)
  const guideBtn = document.getElementById('btn-guide-all');
  const guides = $$('.chapter-guide');
  function syncGuideBtn() {
    if (!guideBtn) return;
    if (!guides.length) { guideBtn.hidden = true; return; }
    const anyOpen = guides.some(g => g.open);
    guideBtn.setAttribute('aria-pressed', String(anyOpen));
    guideBtn.title = anyOpen ? guideBtn.dataset.collapse : guideBtn.dataset.expand;
    guideBtn.setAttribute('aria-label', guideBtn.title);
    guideBtn.querySelector('span').textContent = guideBtn.title;
  }
  if (guides.length) {
    const savedGuide = safeGet(GUIDE_KEY);
    if (savedGuide === '1') guides.forEach(g => (g.open = true));
    guides.forEach(g => g.addEventListener('toggle', syncGuideBtn));
    if (guideBtn) {
      guideBtn.addEventListener('click', () => {
        const a = anchorSeg();
        const nextOpen = !guides.some(g => g.open);
        guides.forEach(g => (g.open = nextOpen));
        safeSet(GUIDE_KEY, nextOpen ? '1' : '0');
        syncGuideBtn();
        closeAllPopovers();
        restoreAnchor(a);
      });
    }
  }
  syncGuideBtn();

  // Notes are reachable in either language. Return to the visible reference, even after a mode change.
  function drawAttention(el) {
    el.classList.add('is-flashing');
    setTimeout(() => el.classList.remove('is-flashing'), 1600);
  }
  document.addEventListener('click', e => {
    const ref = e.target.closest('.note-ref');
    const back = e.target.closest('[data-note-back]');
    if (!ref && !back) return;
    const note = ref ? document.getElementById(ref.dataset.noteTarget) : back.closest('.margin-note');
    if (!note) return;
    const target = ref ? note.querySelector('[data-note-back]') :
      $$('.note-ref', note.closest('.para')).find(x => x.offsetParent && x.dataset.noteTarget === note.id);
    if (!target) return;
    target.focus({ preventScroll: true });
    (ref ? note : target).scrollIntoView({ block: ref && note.offsetHeight > innerHeight / 2 ? 'start' : 'center' });
    drawAttention(ref ? note : visibleSeg(target.dataset.noteSeg) || target);
  });

  // Relative links also work in file previews and sandboxed reading windows without storage.
  const shelf = document.querySelector('.nav-index');
  // The chat host intercepts only relative links. Assigning link.hash would make them absolute.
  function setFragment(link, fragment) {
    link.setAttribute('href', link.getAttribute('href').split('#')[0] + fragment);
  }
  for (const link of $$('.nav-index, .toc-footer .back-link')) setFragment(link, '#shelf');
  const summary = document.querySelector('.summary-link');
  if (summary) {
    const remember = () => {
      const a = anchorSeg();
      const side = a?.seg.closest('.col-src') ? 'src' : 'tgt';
      setFragment(summary, a ? `#read-${a.seg.dataset.seg}-${side}-${Math.round(a.top)}` : '');
    };
    summary.addEventListener('pointerdown', remember);
    summary.addEventListener('click', remember);
  }
  const bookmark = /^#read-(\d+)-(src|tgt)-(-?\d+)$/.exec(location.hash);
  if (bookmark) {
    const [, id, side, y] = bookmark;
    const back = document.querySelector('.summary-page .back-link');
    if (back) setFragment(back, bookmark[0]);
    else {
      const original = document.getElementById(`seg${id}-${side}`);
      const seg = original?.offsetParent ? original : visibleSeg(id);
      if (seg) {
        const r = seg.getBoundingClientRect();
        const top = Math.max(barHeight() + 24 - r.height, Math.min(Number(y), innerHeight / 2));
        window.scrollBy({ top: r.top - top, behavior: 'instant' });
        drawAttention(seg);
      }
    }
  }

  // ---------- 6. Progress Bar, TOC Scrollspy & Reading Progress Memory
  const progBar = document.getElementById('reading-progress-bar');
  const topics = $$('.topic[id^="topic-"]');
  const tocCurNum = document.getElementById('toc-cur-num');
  const runningTitle = document.getElementById('running-title');
  const progKey = 'textcast_prog:' + (location.pathname || '').split('/').slice(-2).join('/');
  const resumeToast = document.getElementById('resume-toast');
  const resumeJump = document.getElementById('resume-jump');
  const resumeDismiss = document.getElementById('resume-dismiss');
  const resumeLabel = document.getElementById('resume-label');
  const tocLinks = $$('[data-toc-link]');
  let currentTopic = null;
  let saveTimer = 0;

  function savePosition() {
    saveTimer = 0;
    const a = anchorSeg();
    if (!a) return;
    const side = a.seg.closest('.col-src') ? 'src' : 'tgt';
    const seg = Number(a.seg.dataset.seg);
    safeSet(progKey, JSON.stringify({ seg, start: a.seg.dataset.start, side }));
    if (shelf && seg > 0) safeSet('textcast_latest:' + shelf.pathname, location.pathname);
  }

  function updateScrollUi() {
    const docH = document.documentElement.scrollHeight - window.innerHeight;
    if (progBar) {
      const pct = docH > 20 ? Math.min(100, Math.max(0, (window.scrollY / docH) * 100)) : 0;
      progBar.style.width = pct.toFixed(1) + '%';
    }
    if (topics.length) {
      const reading = firstChapter.getBoundingClientRect().top <= barHeight() + 16;
      tools.classList.toggle('in-chapter', reading);
      if (document.body.classList.contains('focused')) {
        if (tools.classList.contains('receded')) {
          lastScroll = Math.max(lastScroll, scrollY);
          if (!reading || lastScroll - scrollY > 10) showTools();
        } else {
          lastScroll = Math.min(lastScroll, scrollY);
          if (!reading || tools.querySelector('[aria-expanded=true]')) lastScroll = scrollY;
          else if (scrollY - lastScroll > 56) {
            tools.classList.add('receded');
            lastScroll = scrollY;
          }
        }
      }
      let lo = 0, hi = topics.length;
      const edge = barHeight() + 64;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (topics[mid].getBoundingClientRect().top <= edge) lo = mid;
        else hi = mid;
      }
      let current = topics[lo];
      if (window.scrollY > 0 && window.scrollY >= docH - 2) current = topics[topics.length - 1];
      if (current !== currentTopic) {
        currentTopic = current;
        if (runningTitle) runningTitle.textContent = current.querySelector('.topic-title').textContent;
        const num = current.id.slice(6);
        if (tocCurNum) tocCurNum.textContent = num.padStart(2, '0');
        tocLinks.forEach(link => {
          const active = link.dataset.tocLink === num;
          link.classList.toggle('is-active', active);
          if (active) link.setAttribute('aria-current', 'location');
          else link.removeAttribute('aria-current');
          if (active && pinned) {
            const y = link.offsetTop - tocPopover.scrollTop;
            if (y < tocPopover.querySelector('.toc-heading').offsetHeight || y + link.offsetHeight > tocPopover.clientHeight) revealTopic();
          }
        });
      }
    }
    updatePlayingPillVisibility();
  }

  let scrollTick = false;
  function queueScrollUi() {
    if (scrollTick) return;
    scrollTick = true;
    requestAnimationFrame(() => {
      scrollTick = false;
      updateScrollUi();
    });
  }
  if (progBar) {
    window.addEventListener('scroll', () => {
      if (tools?.querySelector('.opens-above:not([hidden])')) closeAllPopovers();
      queueScrollUi();
      if (topics.length) {
        if (resumeToast && !resumeToast.hidden && window.scrollY > 150) resumeToast.hidden = true;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(savePosition, 350);
      }
    }, { passive: true });
    window.addEventListener('pagehide', () => {
      if (saveTimer) { clearTimeout(saveTimer); savePosition(); }
    });
    window.addEventListener('resize', queueScrollUi);
    const observer = new ResizeObserver(() => {
      root.style.setProperty('--bar-h', barHeight() + 'px');
      queueScrollUi();
    });
    observer.observe(document.body);
    if (tools) observer.observe(tools);
    queueScrollUi();
  }

  // Offer non-intrusive resume toast if returning to a long transcript
  if (resumeToast && resumeJump && resumeDismiss && topics.length && !location.hash && window.scrollY < 100) {
    try {
      const savedProg = JSON.parse(safeGet(progKey) || 'null');
      if (savedProg && Number.isFinite(savedProg.seg) && savedProg.seg >= 0) {
        const savedSide = savedProg.side === 'src' ? 'src' : 'tgt';
        const savedEl = document.getElementById(`seg${savedProg.seg}-${savedSide}`);
        const resumeTarget = () => savedEl?.offsetParent ? savedEl : visibleSeg(savedProg.seg);
        const target = resumeTarget();
        if (target && savedProg.seg > 0 && target.getBoundingClientRect().top > window.innerHeight * 0.85) {
          const baseText = resumeLabel.textContent;
          resumeLabel.textContent = savedProg.start ? `${baseText} · ${savedProg.start}` : baseText;
          resumeToast.hidden = false;
          const hideResume = () => { resumeToast.hidden = true; };
          const autoHide = setTimeout(hideResume, 12000);
          resumeJump.addEventListener('click', () => {
            clearTimeout(autoHide);
            hideResume();
            resumeTarget()?.scrollIntoView({ block: 'center' });
            $$(`.seg[data-seg="${savedProg.seg}"]`).forEach(s => s.classList.add('hl'));
            setTimeout(() => $$(`.seg[data-seg="${savedProg.seg}"]`).forEach(s => s.classList.remove('hl')), 1800);
          });
          resumeDismiss.addEventListener('click', () => {
            clearTimeout(autoHide);
            hideResume();
          });
        }
      }
    } catch (e) {}
  }

  // Keep the seek action in the margin so it never covers the next line.
  let activeSeg;
  function highlight(seg) {
    if (activeSeg === seg) return;
    if (activeSeg) {
      const para = activeSeg.closest('.para');
      $$('.seg.hl', para).forEach(el => el.classList.remove('hl'));
      const chip = para.querySelector('.ts-seg');
      if (chip) chip.hidden = true;
    }
    activeSeg = seg;
    if (!seg) return;
    const para = seg.closest('.para');
    $$(`.seg[data-seg="${seg.dataset.seg}"]`, para).forEach(el => el.classList.add('hl'));
    const chip = para.querySelector('.ts-seg');
    if (!chip) return;
    const start = para.querySelector('.ts');
    if (chip.tagName === 'BUTTON' && +start.dataset.seek === DATA.times[Number(seg.dataset.seg)][0]) {
      chip.hidden = true;
      return;
    }
    chip.hidden = false;
    if (chip.tagName === 'BUTTON') {
      chip.dataset.seek = DATA.times[Number(seg.dataset.seg)][0];
      chip.title = seg.dataset.t;
      chip.setAttribute('aria-label', start.title.replace(start.textContent, seg.dataset.start));
      chip.textContent = '▶ ' + seg.dataset.start;
    } else {
      chip.textContent = seg.dataset.t;
    }
  }

  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch' || e.buttons) return;
    const seg = e.target.closest('.seg');
    if (seg || !activeSeg?.closest('.para').contains(e.target)) highlight(seg);
  });
  document.addEventListener('pointerup', e => {
    if (e.pointerType === 'touch' && window.getSelection()?.isCollapsed && !e.target.closest('.ts-seg')) {
      highlight(e.target.closest('.seg'));
    }
  });

  // ---------- 8. Player: Reloadless YouTube seekTo + Live Read-Along Sync
  const P = DATA.player;
  const dock = document.getElementById('player-dock');
  function dockHeight() {
    return dock && innerWidth <= 640 ? dock.offsetHeight : 0;
  }
  if (dock) new ResizeObserver(() => {
    root.style.setProperty('--dock-h', dockHeight() + 'px');
    queueScrollUi();
  }).observe(dock);
  const playingPill = document.getElementById('playing-pill');
  const playingPillText = document.getElementById('playing-pill-text');
  const playingPillBaseLabel = playingPillText ? playingPillText.textContent : '';
  let lastPlaying = null;

  function updatePlayingPillVisibility() {
    if (!playingPill) return;
    if (lastPlaying === null || lastPlaying < 0) {
      playingPill.hidden = true;
      return;
    }
    const active = visibleSeg(lastPlaying);
    if (!active) {
      playingPill.hidden = true;
      return;
    }
    const r = active.getBoundingClientRect();
    const inView = r.bottom >= barHeight() && r.top <= innerHeight - dockHeight() - 12;
    playingPill.hidden = inView;
    if (!inView && playingPillText) {
      const st = active.dataset.start || '';
      playingPillText.textContent = st ? `${playingPillBaseLabel} · ${st}` : playingPillBaseLabel;
    }
  }

  if (playingPill) {
    playingPill.addEventListener('click', () => {
      const active = visibleSeg(lastPlaying);
      if (active) active.scrollIntoView({ block: 'center' });
    });
  }

  function togglePlaying(id, on) {
    if (id === null || id < 0) return;
    for (const side of ['src', 'tgt']) {
      document.getElementById('seg' + id + '-' + side)?.classList.toggle('playing', on);
    }
  }
  function clearPlayingMark() {
    togglePlaying(lastPlaying, false);
    lastPlaying = null;
    updatePlayingPillVisibility();
  }

  function mark(sec) {
    if (sec === null || sec === undefined || !isFinite(sec)) {
      clearPlayingMark();
      return;
    }
    const times = DATA.times;
    if (!times || !times.length) return;
    let lo = 0, hi = times.length - 1, hit = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid][0] <= sec + 0.15) { hit = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (hit >= 0 && sec >= times[hit][1]) hit = -1;
    if (hit === lastPlaying) return;
    togglePlaying(lastPlaying, false);
    lastPlaying = hit;
    togglePlaying(hit, true);
    updatePlayingPillVisibility();
  }

  // Receive live playback currentTime from textcast-chat-axi host player when framed
  window.onTextcastHostPlayerTime = function (info) {
    if (!info || info.time === null || info.time === undefined) {
      clearPlayingMark();
      return;
    }
    mark(Number(info.time));
  };

  if (!P) return;
  const slot = document.getElementById('player-slot');
  let media = null;
  const playerStatus = dock?.querySelector('[role=status]');
  const playingLabel = playerStatus?.textContent;
  let failed = false;
  function updateMedia() {
    if (dock.hidden) return;
    // Some browsers deliver a final timeupdate after error, pause or ended.
    const status = playerStatus.dataset;
    const stopped = failed || media.error ? status.error : media.ended ? status.ended :
      media.paused ? status.paused : media.readyState < 2 ? '…' : '';
    const label = stopped || playingLabel;
    if (playerStatus.textContent !== label) playerStatus.textContent = label;
    if (!stopped) mark(media.currentTime);
    else if (lastPlaying !== null) clearPlayingMark();
  }
  let ytReady = false;
  let ytHandshakeTimer = 0;

  function embedUrl(sec) {
    if (P.kind === 'youtube') {
      const origin = location.origin && location.origin !== 'null' ? `&origin=${encodeURIComponent(location.origin)}` : '';
      return `https://www.youtube.com/embed/${P.id}?start=${sec}&autoplay=1&rel=0&enablejsapi=1${origin}`;
    }
    if (P.kind === 'bilibili') {
      return `https://player.bilibili.com/player.html?bvid=${P.id}&p=${P.page || 1}&t=${sec}&autoplay=1&high_quality=1&danmaku=0`;
    }
    if (P.kind === 'spotify') {
      return `https://open.spotify.com/embed/episode/${P.id}?utm_source=generator&t=${sec}`;
    }
    return null;
  }

  const SANDBOXED = window.origin === 'null' && location.protocol !== 'file:';
  function watchUrl(sec) {
    if (P.kind === 'youtube') return `https://www.youtube.com/watch?v=${P.id}&t=${sec}s`;
    if (P.kind === 'bilibili') return `https://www.bilibili.com/video/${P.id}?p=${P.page || 1}&t=${sec}`;
    if (P.kind === 'spotify') return `https://open.spotify.com/episode/${P.id}?t=${sec}`;
    return null;
  }

  function postYt(frame, payload) {
    if (frame && frame.contentWindow) {
      try { frame.contentWindow.postMessage(JSON.stringify(payload), 'https://www.youtube.com'); } catch (e) {}
    }
  }

  function startYtListening(frame) {
    clearInterval(ytHandshakeTimer);
    let tries = 0;
    const ping = () => {
      if (ytReady || tries++ > 20 || !frame.isConnected) { clearInterval(ytHandshakeTimer); return; }
      postYt(frame, { event: 'listening', id: 'tc-yt' });
      postYt(frame, { event: 'command', func: 'addEventListener', args: ['onStateChange'] });
    };
    ping();
    ytHandshakeTimer = window.setInterval(ping, 500);
  }

  window.addEventListener('message', e => {
    if (P.kind !== 'youtube' || !slot) return;
    const frame = slot.querySelector('iframe');
    if (!frame || e.source !== frame.contentWindow) return;
    let msg = null;
    try { msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (err) { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.event === 'onReady' || msg.event === 'initialDelivery' || msg.event === 'infoDelivery') {
      ytReady = true;
    }
    if (msg.event === 'infoDelivery' && msg.info && typeof msg.info.currentTime === 'number') {
      mark(msg.info.currentTime);
    }
  });

  function seek(sec) {
    if (resumeToast) resumeToast.hidden = true;
    const whole = Math.floor(sec);
    if (SANDBOXED && embedUrl(whole) && typeof window.textcastHostPlayer === 'function') {
      window.textcastHostPlayer({ kind: P.kind, id: P.id, page: P.page || 1, start: whole });
      mark(sec);
      return;
    }
    if ((P.kind === 'youtube' && location.protocol === 'file:') || (SANDBOXED && watchUrl(whole))) {
      window.open(watchUrl(whole), 'textcast-player');
      mark(sec);
      return;
    }
    if (!dock || !slot) return;
    dock.hidden = false;
    if (P.kind === 'video' || P.kind === 'audio') {
      failed = false;
      if (!media) {
        media = document.createElement(P.kind);
        media.src = P.src;
        media.controls = true;
        media.preload = 'metadata';
        if (P.kind === 'video') media.className = 'player-frame';
        for (const event of ['timeupdate', 'pause', 'ended', 'error', 'waiting']) {
          media.addEventListener(event, updateMedia);
        }
        media.addEventListener('playing', () => { failed = false; updateMedia(); });
        slot.appendChild(media);
      }
      if (media.error) media.load();
      media.currentTime = sec;
      media.play().catch(e => {
        if (e.name !== 'AbortError' && media.paused) { failed = true; updateMedia(); }
      });
      updateMedia();
      // Make room once after an explicit seek. Normal playback never pulls the reader away.
      if (innerWidth <= 640) requestAnimationFrame(() => {
        if (dock.hidden || media.error) return;
        const target = visibleSeg(DATA.times.findIndex(t => t[0] === sec));
        if (!target) return;
        const rect = target.getBoundingClientRect();
        const bottom = innerHeight - dockHeight() - 18;
        const top = barHeight() + 12;
        if (rect.top >= top && rect.bottom > bottom && bottom > top) {
          window.scrollBy({ top: Math.min(rect.top - top, rect.bottom - bottom), behavior: 'instant' });
        }
      });
      return;
    }
    let frame = slot.querySelector('iframe');
    if (frame && P.kind === 'youtube' && ytReady) {
      postYt(frame, { event: 'command', func: 'seekTo', args: [sec, true] });
      postYt(frame, { event: 'command', func: 'playVideo', args: [] });
      mark(sec);
      return;
    }
    if (!frame) {
      frame = document.createElement('iframe');
      frame.className = 'player-frame';
      frame.title = playingLabel;
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.allowFullscreen = true;
      frame.addEventListener('load', () => {
        if (P.kind === 'youtube') startYtListening(frame);
      });
      slot.appendChild(frame);
    }
    ytReady = false;
    frame.src = embedUrl(whole);
    mark(sec);
  }

  const closeBtn = document.getElementById('player-close');
  if (closeBtn && dock && slot) {
    closeBtn.addEventListener('click', () => {
      dock.hidden = true;
      clearInterval(ytHandshakeTimer);
      ytReady = false;
      if (media) media.pause();
      const f = slot.querySelector('iframe');
      if (f) f.remove();
      clearPlayingMark();
    });
  }

  // Drag the in-page player dock by its header bar
  if (dock) {
    const POS_KEY = 'textcast_player_pos';
    const bar = dock.querySelector('.player-bar');
    const narrow = () => window.matchMedia('(max-width: 640px)').matches;
    function placeDock(x, y) {
      const w = dock.offsetWidth, h = dock.offsetHeight, m = 8;
      x = Math.min(Math.max(m, x), Math.max(m, innerWidth - w - m));
      y = Math.min(Math.max(m, y), Math.max(m, innerHeight - h - m));
      Object.assign(dock.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto', insetInlineEnd: 'auto' });
      return { x, y };
    }
    function restoreDock() {
      if (dock.hidden) return;
      if (narrow()) { dock.removeAttribute('style'); return; }
      let pos = null;
      try { pos = JSON.parse(safeGet(POS_KEY) || 'null'); } catch (e) {}
      if (pos && isFinite(pos.x) && isFinite(pos.y)) placeDock(pos.x, pos.y);
    }
    if (bar) {
      let drag = null;
      bar.addEventListener('pointerdown', e => {
        if (e.button || e.target.closest('button') || narrow()) return;
        const r = dock.getBoundingClientRect();
        drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top };
        bar.setPointerCapture(e.pointerId);
        dock.classList.add('dragging');
        e.preventDefault();
      });
      bar.addEventListener('pointermove', e => {
        if (drag && e.pointerId === drag.id) placeDock(e.clientX - drag.dx, e.clientY - drag.dy);
      });
      const endDrag = e => {
        if (!drag || e.pointerId !== drag.id) return;
        drag = null;
        dock.classList.remove('dragging');
        const r = dock.getBoundingClientRect();
        safeSet(POS_KEY, JSON.stringify({ x: Math.round(r.left), y: Math.round(r.top) }));
      };
      bar.addEventListener('pointerup', endDrag);
      bar.addEventListener('pointercancel', endDrag);
      window.addEventListener('resize', restoreDock);
      new MutationObserver(restoreDock).observe(dock, { attributes: true, attributeFilter: ['hidden'] });
    }
  }

  // Intentional seek triggers only: gutter timestamp click, or Alt+Click on a sentence
  document.addEventListener('click', e => {
    const ts = e.target.closest('[data-seek]');
    if (ts) { e.preventDefault(); seek(+ts.dataset.seek); return; }
    if (e.altKey) {
      const seg = e.target.closest('.seg');
      if (seg && !e.target.closest('a')) {
        const t = DATA.times[+seg.dataset.seg];
        if (t) { e.preventDefault(); seek(t[0]); }
      }
    }
  });
})();
