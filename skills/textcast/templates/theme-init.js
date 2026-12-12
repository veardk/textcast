// Shared by the pre-paint setup and the Aa panel. Sandboxed readers may block storage.
const textcastAppearance = (() => {
  const root = document.documentElement;
  const fonts = { light: 'serif', snow: 'sans', sepia: 'kai', rose: 'serif', dark: 'serif', midnight: 'sans' };
  const themes = Object.keys(fonts);
  const fontKey = name => name === 'light' ? 'textcast_font' : 'textcast_font:' + name;

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, value); } catch {}
  }

  for (const theme of themes) {
    const font = read(fontKey(theme));
    if (['serif', 'sans', 'kai'].includes(font)) fonts[theme] = font;
  }

  function apply(theme) {
    root.dataset.theme = theme;
    root.dataset.font = fonts[theme];
  }

  const requested = new URLSearchParams(location.search).get('textcast_theme');
  const saved = read('textcast_theme');
  const size = read('textcast_size');
  apply(themes.includes(requested) ? requested : themes.includes(saved) ? saved : 'light');
  root.dataset.size = ['sm', 'lg'].includes(size) ? size : 'md';

  return {
    themes, fonts,
    setTheme(name) {
      apply(name);
      write('textcast_theme', name);
    },
    setFont(font) {
      const theme = root.dataset.theme;
      fonts[theme] = root.dataset.font = font;
      write(fontKey(theme), font);
    },
  };
})();
