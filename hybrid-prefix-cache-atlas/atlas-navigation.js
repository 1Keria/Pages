function initAtlasNavigation({ onLeavePage, onThemeChange } = {}) {
  const pages = [
    { id: 'sec-bg', name: '背景与核心现象' },
    { id: 'schemes-engine', name: '引擎自带方案', file: 'engine-schemes.html' },
    { id: 'schemes-papers', name: '论文与模型特化方案', file: 'paper-schemes.html' },
    { id: 'sec-simulator', name: '交互机制实验室' },
    { id: 'sec-memory', name: '显存不对称拆解' },
    { id: 'sec-insights', name: '四大核心 Insight' },
    { id: 'sec-data', name: 'H800 实测与矩阵' }
  ];
  const standalonePage = pages.find(page => page.id === document.body.dataset.page);
  const backgroundAnchors = ['bg-anatomy-part', 'bg-phenomena-part'];
  let currentPage;

  function hrefFor(page) {
    return page.file || `${standalonePage ? 'index.html' : ''}#${page.id}`;
  }

  const topbar = document.querySelector('.topbar');
  topbar.innerHTML = `
    <div class="topbar-inner">
      <a class="brand" href="${hrefFor(pages[0])}">
        <span class="brand-dot">HA</span><span>Hybrid Prefix Cache Atlas</span>
      </a>
      <nav class="nav-links" id="topNavLinks" aria-label="子页面导航">
        ${pages.map((page, index) => `
          <a href="${hrefFor(page)}" data-page-link="${page.id}">${index}. ${page.name}</a>
        `).join('')}
      </nav>
      <button class="theme-btn" id="themeToggle" type="button" title="切换明暗主题">
        <span id="themeIcon"></span><span id="themeLabel"></span>
      </button>
    </div>`;

  function savedTheme() {
    try {
      return localStorage.getItem('hc_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    document.getElementById('themeIcon').textContent = theme === 'dark' ? '☀️' : '🌙';
    document.getElementById('themeLabel').textContent = theme === 'dark' ? '浅色模式' : '深色模式';
  }

  applyTheme(savedTheme());
  document.getElementById('themeToggle').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(theme);
    try { localStorage.setItem('hc_theme', theme); } catch {}
    onThemeChange?.();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && savedTheme() !== document.documentElement.dataset.theme) {
      applyTheme(savedTheme());
      onThemeChange?.();
    }
  });

  function pagerLink(page, index, next) {
    if (!page) return '<span aria-hidden="true"></span>';
    const label = `${index}. ${page.name}`;
    return next
      ? `<a class="pager-btn next" href="${hrefFor(page)}">下一页：${label} →</a>`
      : `<a class="pager-btn" href="${hrefFor(page)}">← 上一页：${label}</a>`;
  }

  function renderRoute(scrollToTop) {
    const hash = window.location.hash.slice(1);
    const hashPage = pages.find(page => page.id === hash);
    if (!standalonePage) {
      const legacyPage = hash === 'sec-schemes' ? pages[1] : hashPage;
      if (legacyPage?.file) {
        window.location.replace(legacyPage.file);
        return;
      }
    }

    const target = standalonePage || hashPage || pages[0];
    if (currentPage && currentPage !== target) onLeavePage?.(currentPage.id);
    currentPage = target;
    if (!standalonePage) {
      document.querySelectorAll('.page-view').forEach(section => {
        section.classList.toggle('active-page', section.id === target.id);
      });
    }
    topbar.querySelectorAll('[data-page-link]').forEach(link => {
      const active = link.dataset.pageLink === target.id;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (!standalonePage) {
      document.title = target === pages[0]
        ? 'Hybrid Prefix Cache Atlas · 异构注意力前缀缓存图解与实证'
        : `${target.name} · Hybrid Prefix Cache Atlas`;
    }
    const pager = document.getElementById('pagePager');
    if (pager) {
      const i = pages.indexOf(target);
      pager.innerHTML = `
        ${pagerLink(pages[i - 1], i - 1, false)}
        <span class="pager-indicator">第 ${i + 1} / ${pages.length} 页 · ${target.name}</span>
        ${pagerLink(pages[i + 1], i + 1, true)}`;
    }

    if (!standalonePage && backgroundAnchors.includes(hash)) {
      document.getElementById(hash).scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (scrollToTop) {
      window.scrollTo(0, 0);
    }
  }

  if (!standalonePage) {
    window.addEventListener('hashchange', () => renderRoute(true));
    window.addEventListener('pagehide', () => {
      if (currentPage) onLeavePage?.(currentPage.id);
    });
  }
  topbar.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (link?.href === window.location.href && !event.ctrlKey && !event.metaKey &&
        !event.shiftKey && !event.altKey && event.button === 0) {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
  renderRoute(false);
}
