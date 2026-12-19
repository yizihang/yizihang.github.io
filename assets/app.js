/* ==========================================================================
   次元雷达 · ACG NEWS RADAR — App
   纯原生 JS，无框架、无构建步骤。数据来自 ../data/news.json（由聚合脚本生成）。
   ========================================================================== */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const PAGE_SIZE = 12;
  const AUTO_CHECK_MS = 60 * 1000;
  const STALE_MS = 20 * 60 * 1000; // 超过 20 分钟未更新则提示“可能延迟”
  const VALID_KINDS = ['all', 'official', 'media'];
  const VALID_CATS = ['all', '版本', '活动', '角色', '公告', '资讯', '媒体'];
  const VALID_TIMES = ['all', '1', '3', '7', '30'];
  const VALID_SORTS = ['latest', 'important'];
  const KIND_LABEL = { official: '官方频道', media: '行业媒体' };

  const GAME_META = {
    '原神': { short: '原神', en: 'GENSHIN IMPACT', color: '#5b9dff' },
    '崩坏：星穹铁道': { short: '星铁', en: 'HONKAI: STAR RAIL', color: '#9a8bff' },
    '绝区零': { short: '绝区零', en: 'ZENLESS ZONE ZERO', color: '#ccff4d' },
    '崩坏3': { short: '崩坏3', en: 'HONKAI IMPACT 3RD', color: '#ff6b7a' },
    '未定事件簿': { short: '未定', en: 'TEARS OF THEMIS', color: '#f2b8c6' },
    '鸣潮': { short: '鸣潮', en: 'WUTHERING WAVES', color: '#42d6c8' },
    '战双帕弥什': { short: '战双', en: 'PUNISHING: GRAY RAVEN', color: '#ff8a5b' },
    '明日方舟': { short: '方舟', en: 'ARKNIGHTS', color: '#e8e4d8' },
    '重返未来：1999': { short: '1999', en: 'REVERSE: 1999', color: '#c7a6ff' },
    '阴阳师': { short: '阴阳师', en: 'ONMYOJI', color: '#ffc857' },
    '幻塔': { short: '幻塔', en: 'TOWER OF FANTASY', color: '#6fe7ff' },
    '行业': { short: 'ACG', en: 'INDUSTRY WATCH', color: '#ff6f59' }
  };
  const FALLBACK_GAME_META = { short: 'ACG', en: 'ANIME GAME NEWS', color: '#ccff4d' };

  const TAG_ACTION = {
    '版本更新': { cat: '版本' },
    '新角色': { cat: '角色' },
    '活动福利': { cat: '活动' },
    '版本PV': { cat: '角色' },
    '更新维护': { cat: '版本' },
    '官方公告': { cat: '公告' },
    '行业观察': { kind: 'media' }
  };

  const ICON = {
    bookmark: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6.5 4.5h11a1 1 0 0 1 1 1v14l-6.5-4-6.5 4v-14a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    external: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M13 5h6v6M19 5l-8 8M11 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="8" y="8" width="11" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
  };

  const dom = {};
  const state = {
    data: null,
    itemsById: new Map(),
    sourceMap: new Map(),
    query: '',
    kind: 'all',
    cat: 'all',
    company: 'all',
    game: 'all',
    time: 'all',
    sort: 'latest',
    bookmarkedOnly: false,
    page: 1,
    bookmarks: new Set(),
    modalId: null,
    lastFocus: null,
    nextCheckAt: 0,
    lastAttemptAt: 0,
    loadInFlight: false,
    rawProbeInFlight: false,
    loadError: null,
    urlHydrated: false,
    suppressAnim: false,
    tickCount: 0,
    countdownTriggered: false
  };

  /* ------------------------------------------------------------------ utils */
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function safeUrl(u) {
    const s = String(u || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }
  function normText(s) {
    return String(s || '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();
  }
  function gameMeta(game) { return GAME_META[game] || FALLBACK_GAME_META; }
  function sourceColor(item) {
    const src = state.sourceMap.get(item.sourceId);
    return (src && src.color) || gameMeta(item.game).color;
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function clockOf(ts) {
    const d = new Date(ts);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
  function fullTime(ts, withYear = true) {
    const d = new Date(ts);
    const date = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    return withYear ? `${d.getFullYear()}-${date}` : date;
  }
  function timeAgo(ts) {
    const diff = Date.now() - Number(ts || 0);
    if (!Number.isFinite(diff)) return '';
    if (diff < 60 * 1000) return diff < 0 ? '刚刚' : '刚刚';
    const min = Math.floor(diff / 60000);
    if (min < 60) return `${min} 分钟前`;
    const hours = Math.floor(min / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} 天前`;
    const d = new Date(Number(ts));
    const now = new Date();
    return `${d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '年'}${pad2(d.getMonth() + 1)}月${pad2(d.getDate())}日`;
  }
  function syncAgeText(ts) {
    const diff = Math.max(0, Date.now() - Number(ts || 0));
    if (diff < 60 * 1000) return '刚刚同步';
    const min = Math.floor(diff / 60000);
    if (min < 60) return `${min} 分钟前同步`;
    const hours = Math.floor(min / 60);
    if (hours < 24) return `${hours} 小时前同步`;
    return `${Math.floor(hours / 24)} 天前同步`;
  }
  function debounce(fn, wait) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  }
  function highlight(text) {
    const raw = String(text || '');
    const q = state.query.trim();
    if (!q) return esc(raw);
    const tokens = Array.from(new Set(q.split(/\s+/).filter(Boolean))).sort((a, b) => b.length - a.length);
    if (!tokens.length) return esc(raw);
    const re = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi');
    const lower = new Set(tokens.map((t) => t.toLowerCase()));
    return raw.split(re).map((part) => (lower.has(part.toLowerCase()) ? `<mark class="hl">${esc(part)}</mark>` : esc(part))).join('');
  }
  function toast(message) {
    if (!dom.toastStack || !message) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    dom.toastStack.appendChild(el);
    setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 280);
    }, 2600);
  }
  function displaySummary(item, short = false) {
    const s = String(item.summary || '').trim();
    if (s && normText(s) !== normText(item.title) && s.length >= 6) return s;
    if (short) return `${item.company} · ${item.game}｜${item.category}资讯，点击查看原始发布页。`;
    return '来源页仅提供标题，未附带摘要。本站只做聚合与跳转，完整内容请前往原始发布页查看。';
  }

  /* ------------------------------------------------------------------ theme */
  function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem('acg-theme'); } catch (e) { /* ignore */ }
    if (saved === 'light') document.documentElement.dataset.theme = 'light';
    syncThemeColor();
  }
  function syncThemeColor() {
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', document.documentElement.dataset.theme === 'light' ? '#f2eee3' : '#070a12');
  }
  function toggleTheme() {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('acg-theme', next); } catch (e) { /* ignore */ }
    syncThemeColor();
  }

  /* ------------------------------------------------------------------ bookmarks */
  function loadBookmarks() {
    try {
      const arr = JSON.parse(localStorage.getItem('acg-bookmarks') || '[]');
      if (Array.isArray(arr)) state.bookmarks = new Set(arr.filter((x) => typeof x === 'string'));
    } catch (e) { state.bookmarks = new Set(); }
  }
  function saveBookmarks() {
    try { localStorage.setItem('acg-bookmarks', JSON.stringify(Array.from(state.bookmarks))); } catch (e) { /* ignore */ }
  }
  function syncBookmarkButtons(id) {
    const on = state.bookmarks.has(id);
    $$('[data-bookmark-id]').forEach((btn) => {
      if (btn.getAttribute('data-bookmark-id') !== id) return;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (btn.classList.contains('card__bookmark')) {
        btn.setAttribute('aria-label', on ? '取消收藏' : '收藏');
        btn.title = on ? '取消收藏' : '收藏';
      }
      const label = btn.querySelector('[data-bookmark-label]');
      if (label) label.textContent = on ? '已收藏' : '收藏';
    });
    const modalBtnLabel = $('#modalBookmarkLabel');
    if (modalBtnLabel) modalBtnLabel.textContent = on ? '已收藏' : '收藏';
    const modalBtn = $('[data-bookmark-id]', dom.modalBody);
    if (modalBtn) modalBtn.classList.toggle('is-active', on);
  }
  function toggleBookmark(id) {
    const on = !state.bookmarks.has(id);
    if (on) state.bookmarks.add(id); else state.bookmarks.delete(id);
    saveBookmarks();
    syncBookmarkButtons(id);
    dom.bookmarkCount.textContent = String(state.bookmarks.size);
    updateBookmarkFilterUI();
    if (state.bookmarkedOnly) {
      state.page = 1;
      renderFeed();
    }
    toast(on ? '已加入稍后读' : '已取消收藏');
  }
  function updateBookmarkFilterUI() {
    dom.bookmarkFilterBtn.classList.toggle('is-active', state.bookmarkedOnly);
    dom.bookmarkFilterBtn.setAttribute('aria-pressed', state.bookmarkedOnly ? 'true' : 'false');
  }

  /* ------------------------------------------------------------------ URL state */
  function syncURL() {
    const p = new URLSearchParams();
    if (state.query) p.set('q', state.query);
    if (state.kind !== 'all') p.set('kind', state.kind);
    if (state.cat !== 'all') p.set('cat', state.cat);
    if (state.company !== 'all') p.set('company', state.company);
    if (state.game !== 'all') p.set('game', state.game);
    if (state.time !== 'all') p.set('time', state.time);
    if (state.sort !== 'latest') p.set('sort', state.sort);
    if (state.bookmarkedOnly) p.set('bookmarks', '1');
    if (state.modalId) p.set('article', state.modalId);
    const qs = p.toString();
    try {
      history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : ''));
    } catch (e) { /* ignore */ }
  }
  function hydrateFromURL() {
    const p = new URLSearchParams(location.search);
    const q = p.get('q') || '';
    const kind = p.get('kind');
    const cat = p.get('cat');
    const company = p.get('company');
    const game = p.get('game');
    const time = p.get('time');
    const sort = p.get('sort');
    state.query = q.slice(0, 80);
    state.kind = VALID_KINDS.includes(kind) ? kind : 'all';
    state.cat = VALID_CATS.includes(cat) ? cat : 'all';
    state.time = VALID_TIMES.includes(time) ? time : 'all';
    state.sort = VALID_SORTS.includes(sort) ? sort : 'latest';
    state.bookmarkedOnly = p.get('bookmarks') === '1';
    const companyExists = $$('option', dom.companySelect).some((o) => o.value === company);
    const gameExists = $$('option', dom.gameSelect).some((o) => o.value === game);
    state.company = company && companyExists ? company : 'all';
    state.game = game && gameExists ? game : 'all';
    dom.heroSearchInput.value = state.query;
    state.urlHydrated = true;
    return p.get('article') || '';
  }

  /* ------------------------------------------------------------------ data loading */
  function applyData(data, { silent = false } = {}) {
    const prevIds = state.data ? new Set(state.data.items.map((x) => x.id)) : new Set();
    state.suppressAnim = Boolean(silent && state.data);
    state.data = data;
    state.itemsById = new Map(data.items.map((x) => [x.id, x]));
    state.sourceMap = new Map((data.meta.sources || []).map((s) => [s.id, s]));

    populateSelects();

    let articleParam = '';
    if (!state.urlHydrated) {
      articleParam = hydrateFromURL();
    }

    renderAll();
    state.addedOnLastApply = state.suppressAnim ? data.items.filter((x) => !prevIds.has(x.id)).length : 0;

    if (articleParam) {
      setTimeout(() => openArticle(articleParam, { fromInit: true }), 160);
    }
    state.suppressAnim = false;
  }

  const IS_GITHUB_PAGES = /(^|\.)github\.io$/i.test(location.hostname);
  const RAW_DATA_URL = 'https://raw.githubusercontent.com/yizihang/yizihang.github.io/main/data/news.json';

  async function fetchJson(url, timeoutMs = 10000, retries = 2) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (err) {
        lastErr = err;
        if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr;
  }

  // 将一份已校验的数据合并进页面状态；返回是否发生了更新
  function acceptIncoming(data, { manual = false, silent = false, probe = false } = {}) {
    if (!data || !data.meta || !Array.isArray(data.items)) throw new Error('数据格式异常');
    const hadData = Boolean(state.data);
    const prevTs = hadData ? state.data.meta.generatedTs : 0;
    if (probe && hadData && !(Number(data.meta.generatedTs) > Number(prevTs))) return false;
    const prevIds = hadData ? new Set(state.data.items.map((x) => x.id)) : new Set();
    const changed = !hadData || data.meta.generatedAt !== state.data.meta.generatedAt;
    state.loadError = null;
    if (changed) {
      const added = prevTs ? data.items.filter((x) => !prevIds.has(x.id) && x.publishedTs > prevTs).length : 0;
      applyData(data, { silent: silent || hadData });
      if (manual) {
        toast(prevTs && added > 0 ? `已同步 ${added} 条新资讯` : '已是最新数据');
      } else if (silent && added > 0) {
        toast(`发现 ${added} 条新资讯，已更新`);
      }
      return true;
    }
    renderStats();
    if (manual) toast('已是最新数据');
    return false;
  }

  // GitHub Pages 的静态文件有约 10 分钟 CDN 缓存；在后台对比 raw 源，若更新则热替换
  async function probeRawData() {
    if (state.rawProbeInFlight || !IS_GITHUB_PAGES) return;
    state.rawProbeInFlight = true;
    try {
      const data = await fetchJson(`${RAW_DATA_URL}?t=${Date.now()}`, 8000, 1);
      if (data && data.meta && Array.isArray(data.items) && state.data &&
          Number(data.meta.generatedTs) > Number(state.data.meta.generatedTs)) {
        if (acceptIncoming(data, { silent: true, probe: true })) {
          toast('已获取刚刚更新的资讯');
        }
      }
    } catch (_) {
      /* raw 源不可达时静默忽略，页面继续使用 Pages 上的数据 */
    } finally {
      state.rawProbeInFlight = false;
    }
  }

  async function loadData({ manual = false, silent = false } = {}) {
    if (state.loadInFlight) return;
    state.loadInFlight = true;
    state.lastAttemptAt = Date.now();
    state.countdownTriggered = false;
    if (manual) {
      dom.refreshBtn.classList.add('is-loading');
      dom.refreshBtn.disabled = true;
    }
    try {
      let data;
      try {
        data = await fetchJson(`data/news.json?t=${Date.now()}`, 9000, 2);
      } catch (localErr) {
        // Pages 数据暂时取不到时，尝试从仓库 raw 源兜底
        if (!state.data && IS_GITHUB_PAGES) {
          data = await fetchJson(`${RAW_DATA_URL}?t=${Date.now()}`, 8000, 1);
        } else {
          throw localErr;
        }
      }
      acceptIncoming(data, { manual, silent });
      if (IS_GITHUB_PAGES) probeRawData();
    } catch (err) {
      console.error('[ACG Radar] 数据加载失败：', err);
      state.loadError = (err && err.message) || '网络错误';
      if (!state.data) {
        renderLoadError();
      } else if (manual) {
        toast('刷新失败，请稍后再试');
      }
    } finally {
      state.loadInFlight = false;
      state.nextCheckAt = Date.now() + AUTO_CHECK_MS;
      if (manual) {
        dom.refreshBtn.classList.remove('is-loading');
        dom.refreshBtn.disabled = false;
      }
      renderStatusTexts();
    }
  }

  function checkForUpdates() {
    if (state.loadInFlight) return;
    state.nextCheckAt = Date.now() + AUTO_CHECK_MS;
    loadData({ silent: true });
  }

  /* ------------------------------------------------------------------ filter building */
  function populateSelects() {
    if (!state.data) return;
    const meta = state.data.meta;
    const companies = (meta.companies || []).slice().sort((a, b) => b.count - a.count);
    const countByGame = new Map();
    state.data.items.forEach((it) => countByGame.set(it.game, (countByGame.get(it.game) || 0) + 1));
    const games = (meta.games || Array.from(countByGame.keys())).map((g) => ({ name: g, count: countByGame.get(g) || 0 }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'));

    dom.companySelect.innerHTML = '<option value="all">全部厂商</option>' + companies
      .map((c) => `<option value="${esc(c.name)}">${esc(c.name)}（${c.count}）</option>`).join('');
    dom.gameSelect.innerHTML = '<option value="all">全部游戏</option>' + games
      .map((g) => `<option value="${esc(g.name)}">${esc(g.name)}（${g.count}）</option>`).join('');

    if (state.company !== 'all' && !companies.some((c) => c.name === state.company)) state.company = 'all';
    if (state.game !== 'all' && !games.some((g) => g.name === state.game)) state.game = 'all';
    dom.companySelect.value = state.company;
    dom.gameSelect.value = state.game;
  }

  function hasActiveFilters() {
    return Boolean(state.query) || state.kind !== 'all' || state.cat !== 'all' || state.company !== 'all' ||
      state.game !== 'all' || state.time !== 'all' || state.sort !== 'latest' || state.bookmarkedOnly;
  }

  function renderControls({ updateSearch = false } = {}) {
    if (updateSearch) dom.heroSearchInput.value = state.query;
    $$('#kindTabs .seg-btn').forEach((btn) => {
      const on = btn.dataset.kind === state.kind;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#catTabs .chip').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.cat === state.cat));
    dom.companySelect.value = state.company;
    dom.gameSelect.value = state.game;
    dom.timeSelect.value = state.time;
    dom.sortSelect.value = state.sort;
    updateBookmarkFilterUI();
    dom.bookmarkCount.textContent = String(state.bookmarks.size);
    dom.clearFilters.hidden = !hasActiveFilters();

    const tokens = [];
    const add = (key, label, value) => tokens.push({ key, label, value });
    if (state.query) add('query', '关键词', `“${state.query}”`);
    if (state.kind !== 'all') add('kind', '来源', KIND_LABEL[state.kind]);
    if (state.cat !== 'all') add('cat', '频道', state.cat);
    if (state.company !== 'all') add('company', '厂商', state.company);
    if (state.game !== 'all') add('game', '游戏', state.game);
    if (state.time !== 'all') {
      const map = { '1': '24 小时内', '3': '3 天内', '7': '7 天内', '30': '30 天内' };
      add('time', '时间', map[state.time] || state.time);
    }
    if (state.sort !== 'latest') add('sort', '排序', '重要优先');
    if (state.bookmarkedOnly) add('bookmarkedOnly', '范围', '只看收藏');
    dom.activeFilters.hidden = tokens.length === 0;
    dom.activeFilters.innerHTML = tokens.map((t) =>
      `<span class="filter-token"><span>${esc(t.label)}</span><strong>${esc(t.value)}</strong><button type="button" data-clear-filter="${esc(t.key)}" aria-label="移除${esc(t.label)}筛选">×</button></span>`
    ).join('');
  }

  function setFilter(patch, { scroll = false, updateSearch = false } = {}) {
    Object.assign(state, patch);
    state.page = 1;
    syncURL();
    renderControls({ updateSearch });
    renderFeed();
    if (scroll) {
      const el = $('#feed');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function clearFilters({ scroll = false } = {}) {
    if (state.loadError && !state.data) {
      loadData({ manual: true });
      return;
    }
    Object.assign(state, {
      query: '', kind: 'all', cat: 'all', company: 'all', game: 'all', time: 'all', sort: 'latest', bookmarkedOnly: false, page: 1
    });
    dom.heroSearchInput.value = '';
    syncURL();
    renderControls({ updateSearch: true });
    renderFeed();
    if (scroll) {
      const el = $('#feed');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function clearOneFilter(key) {
    const defaults = { query: '', kind: 'all', cat: 'all', company: 'all', game: 'all', time: 'all', sort: 'latest', bookmarkedOnly: false };
    if (!(key in defaults)) return;
    setFilter({ [key]: defaults[key] }, { updateSearch: key === 'query' });
  }

  function getFiltered() {
    if (!state.data) return [];
    let arr = state.data.items.slice();
    if (state.bookmarkedOnly) arr = arr.filter((x) => state.bookmarks.has(x.id));
    if (state.kind !== 'all') arr = arr.filter((x) => x.kind === state.kind);
    if (state.cat !== 'all') arr = arr.filter((x) => x.category === state.cat);
    if (state.company !== 'all') arr = arr.filter((x) => x.company === state.company);
    if (state.game !== 'all') arr = arr.filter((x) => x.game === state.game);
    if (state.time !== 'all') {
      const days = Number(state.time);
      const cutoff = Date.now() - days * 86400000;
      arr = arr.filter((x) => x.publishedTs >= cutoff);
    }
    if (state.query.trim()) {
      const tokens = state.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
      arr = arr.filter((x) => {
        const hay = `${x.title} ${x.summary} ${x.source} ${x.game} ${x.company} ${x.category} ${(x.tags || []).join(' ')} ${(x.tags || []).map((t) => '#' + t).join(' ')}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      });
    }
    if (state.sort === 'important') {
      arr.sort((a, b) => (b.score || 0) - (a.score || 0) || b.publishedTs - a.publishedTs);
    } else {
      arr.sort((a, b) => b.publishedTs - a.publishedTs || (b.score || 0) - (a.score || 0));
    }
    return arr;
  }

  /* ------------------------------------------------------------------ rendering */
  function renderStats() {
    if (!state.data) return;
    const meta = state.data.meta;
    const sources = meta.sources || [];
    const active = sources.filter((s) => s.ok && !s.stale).length;
    dom.statTotal.textContent = String(meta.total);
    dom.statGames.textContent = String((meta.games || []).length);
    dom.statSources.textContent = String(active);
    dom.heroSourceCount.textContent = String(sources.length);
    dom.radarCount.textContent = String(meta.total);
    dom.footerYear.textContent = String(new Date().getFullYear());
    dom.footerUpdated.textContent = `数据更新于 ${fullTime(meta.generatedTs)} · 每 5 分钟巡检 · 纯聚合`;
    if (dom.sourceHealth) {
      dom.sourceHealth.textContent = `${active} / ${sources.length}`;
      dom.sourceHealth.classList.toggle('is-warn', active < sources.length);
    }
  }

  function renderAll() {
    renderTicker();
    renderRadarFeed();
    renderHeadlines();
    renderControls();
    renderFeed();
    renderSources();
    renderTagCloud();
    renderStats();
    renderStatusTexts();
  }

  function renderTicker() {
    if (!state.data) return;
    const items = state.data.items.slice().sort((a, b) => b.publishedTs - a.publishedTs).slice(0, 9);
    if (!items.length) {
      dom.tickerTrack.innerHTML = '<span class="ticker__placeholder">暂时没有可展示的资讯</span>';
      return;
    }
    const html = items.map((it) =>
      `<button type="button" class="ticker__item" data-open-id="${esc(it.id)}" title="${esc(it.title)}"><i style="--dot:${esc(gameMeta(it.game).color)}"></i><span>${esc(it.title)}</span></button>`
    ).join('');
    dom.tickerTrack.innerHTML = `<div class="ticker__group">${html}</div><div class="ticker__group" aria-hidden="true">${html}</div>`;
  }

  function renderRadarFeed() {
    if (!state.data) return;
    const items = state.data.items.slice().sort((a, b) => b.publishedTs - a.publishedTs).slice(0, 4);
    dom.radarFeed.innerHTML = items.map((it) =>
      `<button type="button" class="radar-feed-item" data-open-id="${esc(it.id)}" title="${esc(it.title)}"><time datetime="${esc(it.publishedAt)}" data-ts="${it.publishedTs}">${esc(timeAgo(it.publishedTs))}</time><span>${esc(it.title)}</span></button>`
    ).join('');
  }

  function renderHeadlines() {
    if (!state.data) return;
    const items = state.data.items;
    const byId = state.itemsById;
    let picks = (state.data.meta.headlineIds || []).map((id) => byId.get(id)).filter(Boolean);
    if (picks.length < 3) {
      const used = new Set(picks.map((x) => x.id));
      const pool = items.filter((x) => x.kind === 'official' && !used.has(x.id)).sort((a, b) => (b.score || 0) - (a.score || 0) || b.publishedTs - a.publishedTs);
      picks = picks.concat(pool.slice(0, 3 - picks.length));
    }
    picks = picks.slice(0, 3);
    if (!picks.length) {
      dom.headlinesGrid.innerHTML = '<div class="headline-skeleton"><div class="sk sk--line sk--w70"></div><div class="sk sk--line sk--w50"></div></div>';
      return;
    }
    const main = picks[0];
    const gm = gameMeta(main.game);
    const mainImage = safeUrl(main.image);
    const mainTitle = esc(main.title);
    const mainHtml = `
      <article class="hero-story" data-open-id="${esc(main.id)}" tabindex="0" role="button" aria-label="查看头条详情：${esc(main.title)}">
        <div class="hero-story__media" style="--gc:${esc(gm.color)}">
          <div class="cover-fallback" style="--gc:${esc(gm.color)}">
            <span class="cover-fallback__en" style="left:22px;top:24px">${esc(gm.en)}</span>
            <span class="cover-fallback__game" style="left:22px;bottom:16px;font-size:clamp(42px,6vw,72px)">${esc(gm.short)}</span>
          </div>
          ${mainImage ? `<img src="${esc(mainImage)}" alt="" referrerpolicy="no-referrer">` : ''}
        </div>
        <div class="hero-story__badges"><span class="badge badge--${esc(main.category)}">${esc(main.category)}</span>${main.kind === 'official' ? '<span class="media-badge">官方频道</span>' : '<span class="media-badge">行业媒体</span>'}</div>
        <span class="hero-story__index">01 / TOP</span>
        <div class="hero-story__body">
          <div class="story-meta" style="--sc:${esc(sourceColor(main))}">
            <span class="dot"></span><span>${esc(main.source)}</span><span class="sep">/</span><span>${esc(main.company)}</span><span class="sep">/</span>
            <time datetime="${esc(main.publishedAt)}" data-ts="${main.publishedTs}" title="${esc(fullTime(main.publishedTs))}">${esc(timeAgo(main.publishedTs))}</time>
          </div>
          <h3>${mainTitle}</h3>
          <p class="hero-story__summary">${highlight(displaySummary(main, true))}</p>
          <div class="hero-story__foot">
            <div class="modal__tags" style="margin:0">${(main.tags || []).slice(0, 3).map((t) => `<span class="modal__tag">#${esc(t)}</span>`).join('')}</div>
            <span class="read-link">阅读详情 ${ICON.arrow}</span>
          </div>
        </div>
      </article>`;

    const sideHtml = picks.slice(1).map((it, idx) => {
      const g = gameMeta(it.game);
      return `
        <article class="side-story" data-open-id="${esc(it.id)}" tabindex="0" role="button" aria-label="查看速报详情：${esc(it.title)}" style="--sc:${esc(g.color)}">
          <div class="side-story__top">
            <div class="story-meta" style="--sc:${esc(sourceColor(it))}"><span class="dot"></span><span>${esc(it.source)}</span><span class="sep">/</span><time datetime="${esc(it.publishedAt)}" data-ts="${it.publishedTs}" title="${esc(fullTime(it.publishedTs))}">${esc(timeAgo(it.publishedTs))}</time></div>
            <span class="side-story__num">0${idx + 2}</span>
          </div>
          <div class="modal__tags" style="margin:0"><span class="badge badge--${esc(it.category)}">${esc(it.category)}</span></div>
          <h3>${highlight(it.title)}</h3>
          <p class="side-story__summary">${highlight(displaySummary(it, true))}</p>
          <div class="side-story__foot">
            <span class="game-pill"><span style="width:5px;height:5px;border-radius:50%;background:${esc(g.color)};flex:none"></span>${esc(it.game)}</span>
            <span class="read-link">阅读详情 ${ICON.arrow}</span>
          </div>
        </article>`;
    }).join('');

    dom.headlinesGrid.innerHTML = mainHtml + `<div class="side-stories">${sideHtml}</div>`;
    initImages(dom.headlinesGrid);
  }

  function cardHtml(it, index) {
    const gm = gameMeta(it.game);
    const img = safeUrl(it.image);
    const on = state.bookmarks.has(it.id);
    const summary = displaySummary(it, true);
    const tag = (it.tags || []).find((t) => t !== it.category) || (it.tags || [])[0] || '';
    return `
      <article class="news-card" data-open-id="${esc(it.id)}" tabindex="0" role="button" aria-label="查看详情：${esc(it.title)}" style="--i:${Math.min(index, 11)};--gc:${esc(gm.color)}">
        <div class="card__cover">
          <div class="cover-fallback" style="--gc:${esc(gm.color)}">
            <span class="cover-fallback__en">${esc(gm.en)}</span>
            <span class="cover-fallback__game">${esc(gm.short)}</span>
          </div>
          ${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
          <div class="card__badges">
            <span class="badge badge--${esc(it.category)}">${esc(it.category)}</span>
            <span class="kind-badge kind-badge--${esc(it.kind === 'official' ? 'official' : 'media')}">${esc(KIND_LABEL[it.kind] || '资讯')}</span>
          </div>
        </div>
        <div class="card__body">
          <div class="card__meta">
            <span class="card__source" style="--sc:${esc(sourceColor(it))}"><i></i>${esc(it.source)}</span>
            <span class="sep">·</span>
            <time class="card__time" datetime="${esc(it.publishedAt)}" data-ts="${it.publishedTs}" title="${esc(fullTime(it.publishedTs))}">${esc(timeAgo(it.publishedTs))}</time>
          </div>
          <h3 class="card__title">${highlight(it.title)}</h3>
          <p class="card__summary">${highlight(summary)}</p>
          <div class="card__foot">
            <span class="game-pill"><span style="width:5px;height:5px;border-radius:50%;background:${esc(gm.color)};flex:none"></span>${esc(it.game)}</span>
            ${tag ? `<span class="mini-tag">#${esc(tag)}</span>` : ''}
            <button type="button" class="card__bookmark${on ? ' is-active' : ''}" data-bookmark-id="${esc(it.id)}" aria-label="${on ? '取消收藏' : '收藏'}" aria-pressed="${on ? 'true' : 'false'}" title="${on ? '取消收藏' : '收藏'}">${ICON.bookmark}</button>
          </div>
        </div>
      </article>`;
  }

  function renderFeed() {
    if (!state.data) return;
    const filtered = getFiltered();
    const shown = filtered.slice(0, state.page * PAGE_SIZE);
    dom.newsGrid.classList.toggle('no-anim', state.suppressAnim);
    dom.newsGrid.innerHTML = shown.map(cardHtml).join('');
    initImages(dom.newsGrid);

    const empty = filtered.length === 0;
    dom.newsGrid.hidden = empty;
    dom.emptyState.hidden = !empty;
    if (empty) {
      if (state.bookmarkedOnly && state.bookmarks.size === 0) {
        dom.emptyTitle.textContent = '还没有收藏任何资讯';
        dom.emptyText.textContent = '在资讯卡片右下角点一下书签，喜欢的资讯就会留在这里，方便稍后阅读。';
      } else if (state.query) {
        dom.emptyTitle.textContent = `没有找到“${state.query}”相关的资讯`;
        dom.emptyText.textContent = '换个更短的关键词，或者试试游戏名、版本号、角色名。';
      } else {
        dom.emptyTitle.textContent = '没有符合当前筛选的资讯';
        dom.emptyText.textContent = '把时间范围放宽一点，或者清除几个筛选条件再看看。';
      }
      dom.emptyResetBtn.textContent = state.query ? '清除搜索与筛选' : '重置全部筛选';
    }

    const remaining = filtered.length - shown.length;
    dom.resultCount.textContent = `${filtered.length} 条资讯`;
    dom.loadMoreBtn.hidden = remaining <= 0;
    dom.loadMoreCount.textContent = remaining > 0 ? `还有 ${remaining} 条` : '';
    dom.feedEnd.hidden = !(filtered.length > 0 && remaining <= 0);
  }

  function initImages(root) {
    $$('img', root).forEach((img) => {
      const mark = () => img.classList.add('is-loaded');
      const fail = () => img.remove();
      if (img.complete) {
        if (img.naturalWidth > 0) mark(); else fail();
        return;
      }
      img.addEventListener('load', mark, { once: true });
      img.addEventListener('error', fail, { once: true });
    });
  }

  function renderSources() {
    if (!state.data) return;
    const sources = state.data.meta.sources || [];
    const official = sources.filter((s) => s.kind === 'official');
    const media = sources.filter((s) => s.kind !== 'official');
    const rowHtml = (s) => {
      const cls = !s.ok ? 'is-down' : s.stale ? 'is-stale' : '';
      const stateText = !s.ok ? '连接失败' : s.stale ? '沿用缓存' : '正常';
      const sub = `${s.company} · ${s.game}`;
      return `
        <a class="source-row ${cls}" href="${esc(safeUrl(s.home) || '#')}" target="_blank" rel="noopener noreferrer" style="--sc:${esc(s.color || '#ccff4d')}" title="${esc(s.name)} · ${esc(sub)}">
          <span class="source-row__dot" aria-hidden="true"></span>
          <span class="source-row__text"><span class="source-row__name">${esc(s.name)}</span><span class="source-row__sub">${esc(sub)}</span></span>
          <span class="source-row__right"><span class="source-row__count">${Number(s.count) || 0} 条</span><span class="source-row__state">${stateText}</span></span>
        </a>`;
    };
    dom.sourceList.innerHTML =
      `<div class="source-group-label">OFFICIAL · 官方频道</div>${official.map(rowHtml).join('')}` +
      `<div class="source-group-label">MEDIA · 行业媒体</div>${media.map(rowHtml).join('')}`;
  }

  function renderTagCloud() {
    if (!state.data) return;
    const counts = new Map();
    state.data.items.forEach((it) => (it.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
    const list = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 14);
    dom.tagCloud.innerHTML = list.map(([tag, n], i) => {
      const action = TAG_ACTION[tag] || {};
      const attrs = action.cat ? `data-tag-cat="${esc(action.cat)}"` : action.kind ? `data-tag-kind="${esc(action.kind)}"` : `data-tag-query="${esc(tag)}"`;
      const size = i < 2 ? 'tag-btn--xl' : i < 6 ? 'tag-btn--lg' : '';
      return `<button type="button" class="tag-btn ${size}" ${attrs} data-tag-name="${esc(tag)}">#${esc(tag)}<b>${n}</b></button>`;
    }).join('');
  }

  function renderStatusTexts() {
    if (!state.data) return;
    const ts = state.data.meta.generatedTs;
    const age = Math.max(0, Date.now() - ts);
    const stale = age > STALE_MS;
    const ageText = syncAgeText(ts);
    const clock = clockOf(ts);

    dom.tickerUpdated.textContent = `同步于 ${clock} · ${ageText}`;
    dom.ticker.classList.toggle('is-stale', stale);
    if (stale && !state.loadInFlight) dom.tickerUpdated.textContent = `更新于 ${clock} · ${ageText.replace('同步', '')} · 正在重试`;

    dom.radarUpdated.textContent = `${clock} · ${ageText.replace('同步', '')}`;
    dom.radarStatus.classList.toggle('is-stale', stale);
    const statusLabel = $('span', dom.radarStatus);
    if (statusLabel) statusLabel.textContent = stale ? '可能延迟' : (state.loadInFlight ? '检查中' : '在线');

    if (state.data) {
      dom.footerUpdated.textContent = `数据更新于 ${fullTime(ts)} · 每 5 分钟巡检 · 纯聚合`;
    }
    updateCountdown();
  }

  function updateCountdown() {
    if (!dom.radarNext) return;
    if (state.loadInFlight) {
      dom.radarNext.textContent = '正在检查…';
      return;
    }
    if (!state.nextCheckAt) {
      dom.radarNext.textContent = '—';
      return;
    }
    const sec = Math.max(0, Math.ceil((state.nextCheckAt - Date.now()) / 1000));
    dom.radarNext.textContent = `${sec} 秒后`;
  }

  function updateTimeLabels() {
    $$('time[data-ts]').forEach((el) => {
      const ts = Number(el.getAttribute('data-ts'));
      if (Number.isFinite(ts)) el.textContent = timeAgo(ts);
    });
  }

  function renderLoadError() {
    dom.newsGrid.hidden = true;
    dom.emptyState.hidden = false;
    dom.emptyTitle.textContent = '资讯暂时没有加载出来';
    dom.emptyText.textContent = '可能是网络波动，或者数据文件还没来得及生成。稍等几秒再试一次。';
    dom.emptyResetBtn.textContent = '重新加载';
    dom.resultCount.textContent = '加载失败';
    dom.loadMoreBtn.hidden = true;
    dom.feedEnd.hidden = true;
    dom.headlinesGrid.innerHTML = '<div class="headline-skeleton"><div class="sk sk--line sk--w70"></div><div class="sk sk--line sk--w50"></div><div class="sk sk--line sk--w90" style="margin-top:18px"></div><div class="sk sk--line sk--w60"></div></div>';
    dom.tickerTrack.innerHTML = '<span class="ticker__placeholder">暂时无法连接数据源，请稍后刷新重试</span>';
    dom.tickerUpdated.textContent = '连接失败';
    dom.ticker.classList.add('is-stale');
  }

  /* ------------------------------------------------------------------ modal */
  function openArticle(id, { fromInit = false, fromRelated = false } = {}) {
    const item = state.itemsById.get(id);
    if (!item) {
      if (!fromInit) toast('这条资讯已不在当前列表中');
      return;
    }
    if (!state.modalId) state.lastFocus = document.activeElement;
    state.modalId = id;
    const gm = gameMeta(item.game);
    const srcColor = sourceColor(item);
    const img = safeUrl(item.image);
    const on = state.bookmarks.has(item.id);
    const summary = displaySummary(item, false);
    const related = state.data.items
      .filter((x) => x.id !== item.id && (x.game === item.game || x.company === item.company))
      .sort((a, b) => b.publishedTs - a.publishedTs)
      .slice(0, 4);
    const tags = Array.from(new Set([item.game, item.company, ...(item.tags || [])])).slice(0, 7);
    const url = safeUrl(item.url) || '#';

    dom.modalBody.innerHTML = `
      <div class="modal__hero" style="--gc:${esc(gm.color)}">
        <div class="cover-fallback" style="--gc:${esc(gm.color)}">
          <span class="cover-fallback__en" style="left:24px;top:56px">${esc(gm.en)}</span>
          <span class="cover-fallback__game" style="left:24px;bottom:20px;font-size:clamp(44px,7vw,76px)">${esc(gm.short)}</span>
        </div>
        ${img ? `<img src="${esc(img)}" alt="" referrerpolicy="no-referrer">` : ''}
        <div class="modal__hero-badges"><span class="badge badge--${esc(item.category)}">${esc(item.category)}</span><span class="media-badge">${esc(KIND_LABEL[item.kind] || '资讯')}</span></div>
      </div>
      <div class="modal__body">
        <div class="story-meta" style="--sc:${esc(srcColor)}">
          <span class="dot"></span><span>${esc(item.source)}</span><span class="sep">/</span><span>${esc(item.company)}</span><span class="sep">/</span>
          <time datetime="${esc(item.publishedAt)}">${esc(fullTime(item.publishedTs))}</time>
          <span class="sep">/</span><span>${esc(timeAgo(item.publishedTs))}</span>
        </div>
        <h2 class="modal__title" id="modalTitle">${highlight(item.title)}</h2>
        <p class="modal__summary">${highlight(summary)}</p>
        <div class="modal__tags">${tags.map((t) => `<span class="modal__tag">#${esc(t)}</span>`).join('')}</div>
        <div class="modal__actions">
          <a class="btn btn--primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">阅读原文 ${ICON.external}</a>
          <button type="button" class="btn btn--outline${on ? ' is-active' : ''}" data-bookmark-id="${esc(item.id)}" aria-pressed="${on ? 'true' : 'false'}">${ICON.bookmark}<span data-bookmark-label>${on ? '已收藏' : '收藏'}</span></button>
          <button type="button" class="btn btn--outline" data-copy-link="${esc(item.id)}">${ICON.copy}<span>复制链接</span></button>
        </div>
        <p class="modal__hint">本站不存储原文，也不对内容做生成式改写。标题、摘要与配图来自来源页公开数据，点击“阅读原文”可直达发布方页面。</p>
        ${related.length ? `<div class="modal__related"><div class="modal__related-title">RELATED · 同作品 / 同厂商更多资讯</div>${related.map((r) => `<button type="button" class="related-item" data-open-id="${esc(r.id)}"><span>${esc(r.title)}</span><time datetime="${esc(r.publishedAt)}">${esc(timeAgo(r.publishedTs))}</time></button>`).join('')}</div>` : ''}
      </div>`;

    dom.modal.hidden = false;
    document.body.classList.add('modal-open');
    initImages(dom.modalBody);
    const dialog = $('.modal__dialog', dom.modal);
    if (dialog) dialog.scrollTop = 0;
    syncURL();
    if (!fromRelated) {
      requestAnimationFrame(() => {
        if (dialog) dialog.focus({ preventScroll: true });
      });
    }
  }

  function closeModal() {
    if (dom.modal.hidden) return;
    dom.modal.hidden = true;
    dom.modalBody.innerHTML = '';
    state.modalId = null;
    document.body.classList.remove('modal-open');
    syncURL();
    if (state.lastFocus && typeof state.lastFocus.focus === 'function') {
      try { state.lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
    state.lastFocus = null;
  }

  async function copyArticleLink(id) {
    const url = new URL(location.href);
    url.searchParams.set('article', id);
    const text = url.toString();
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (e) { ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch (e) { ok = false; }
    }
    toast(ok ? '文章链接已复制，可以直接分享给朋友' : '复制失败，请手动复制浏览器地址栏链接');
  }

  function trapFocus(e) {
    if (dom.modal.hidden || e.key !== 'Tab') return;
    const dialog = $('.modal__dialog', dom.modal);
    if (!dialog) return;
    const focusables = $$('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])', dialog)
      .filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  /* ------------------------------------------------------------------ events */
  function bindEvents() {
    window.addEventListener('scroll', () => {
      const y = window.scrollY || window.pageYOffset || 0;
      dom.header.classList.toggle('is-scrolled', y > 8);
      dom.backToTop.hidden = y < 700;
    }, { passive: true });

    dom.backToTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    dom.themeToggle.addEventListener('click', toggleTheme);
    dom.refreshBtn.addEventListener('click', () => loadData({ manual: true }));
    dom.modalClose.addEventListener('click', closeModal);

    dom.heroSearch.addEventListener('submit', (e) => {
      e.preventDefault();
      setFilter({ query: dom.heroSearchInput.value.trim().slice(0, 80) }, { scroll: true });
    });

    const liveSearch = debounce(() => {
      const q = dom.heroSearchInput.value.trim().slice(0, 80);
      if (q === state.query) return;
      setFilter({ query: q });
    }, 160);
    dom.heroSearchInput.addEventListener('input', liveSearch);

    dom.hotKeywords.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-q]');
      if (!btn) return;
      const q = btn.dataset.q || '';
      dom.heroSearchInput.value = q;
      setFilter({ query: q }, { scroll: true });
    });

    dom.kindTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || !VALID_KINDS.includes(btn.dataset.kind)) return;
      setFilter({ kind: btn.dataset.kind });
    });
    dom.catTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn || !VALID_CATS.includes(btn.dataset.cat)) return;
      setFilter({ cat: btn.dataset.cat });
    });
    dom.companySelect.addEventListener('change', () => setFilter({ company: dom.companySelect.value }));
    dom.gameSelect.addEventListener('change', () => setFilter({ game: dom.gameSelect.value }));
    dom.timeSelect.addEventListener('change', () => setFilter({ time: dom.timeSelect.value }));
    dom.sortSelect.addEventListener('change', () => setFilter({ sort: dom.sortSelect.value }));
    dom.bookmarkFilterBtn.addEventListener('click', () => {
      const next = !state.bookmarkedOnly;
      if (next && state.bookmarks.size === 0) {
        state.bookmarkedOnly = true;
        state.page = 1;
        syncURL();
        renderControls();
        renderFeed();
        toast('还没有收藏，先点卡片右下角的书签收藏几条吧');
        return;
      }
      setFilter({ bookmarkedOnly: next });
    });
    dom.clearFilters.addEventListener('click', () => clearFilters());
    dom.emptyResetBtn.addEventListener('click', () => clearFilters({ scroll: false }));
    dom.loadMoreBtn.addEventListener('click', () => {
      state.page += 1;
      renderFeed();
    });
    dom.activeFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-clear-filter]');
      if (btn) clearOneFilter(btn.dataset.clearFilter);
    });
    dom.tagCloud.addEventListener('click', (e) => {
      const btn = e.target.closest('.tag-btn');
      if (!btn) return;
      if (btn.dataset.tagCat) setFilter({ cat: btn.dataset.tagCat }, { scroll: true });
      else if (btn.dataset.tagKind) setFilter({ kind: btn.dataset.tagKind, cat: 'all' }, { scroll: true });
      else if (btn.dataset.tagQuery) setFilter({ query: btn.dataset.tagQuery }, { scroll: true, updateSearch: true });
    });

    document.addEventListener('click', (e) => {
      const bm = e.target.closest('[data-bookmark-id]');
      if (bm) {
        e.preventDefault();
        e.stopPropagation();
        toggleBookmark(bm.getAttribute('data-bookmark-id'));
        return;
      }
      const copy = e.target.closest('[data-copy-link]');
      if (copy) {
        e.preventDefault();
        copyArticleLink(copy.getAttribute('data-copy-link'));
        return;
      }
      if (e.target.closest('[data-close]')) {
        closeModal();
        return;
      }
      const opener = e.target.closest('[data-open-id]');
      if (opener) {
        e.preventDefault();
        const inModal = Boolean(e.target.closest('#articleModal'));
        openArticle(opener.getAttribute('data-open-id'), { fromRelated: inModal });
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!dom.modal.hidden) {
          closeModal();
          return;
        }
        if (document.activeElement === dom.heroSearchInput) {
          if (dom.heroSearchInput.value) {
            dom.heroSearchInput.value = '';
            setFilter({ query: '' });
          } else {
            dom.heroSearchInput.blur();
          }
        }
        return;
      }
      if (e.key === '/' && dom.modal.hidden) {
        const t = e.target;
        const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
        if (!typing) {
          e.preventDefault();
          dom.heroSearchInput.focus();
          dom.heroSearchInput.select();
        }
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && dom.modal.hidden) {
        const t = e.target;
        if (t && t.matches && t.matches('[data-open-id]') && !t.matches('button, a, input, select, textarea')) {
          e.preventDefault();
          t.click();
        }
      }
      trapFocus(e);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !state.loadInFlight) {
        if (!state.data || Date.now() - state.lastAttemptAt > AUTO_CHECK_MS) checkForUpdates();
      }
    });
  }

  function startTicker() {
    setInterval(() => {
      state.tickCount += 1;
      // 倒计时 + 自动巡检
      if (!state.loadInFlight && state.nextCheckAt && Date.now() >= state.nextCheckAt) {
        if (!state.countdownTriggered) {
          state.countdownTriggered = true;
          if (!document.hidden) checkForUpdates();
          else state.nextCheckAt = Date.now() + 15000;
        }
      }
      updateCountdown();
      if (state.tickCount % 10 === 0) {
        updateTimeLabels();
        renderStatusTexts();
      }
    }, 1000);
  }

  function cacheDom() {
    dom.ticker = $('#ticker');
    dom.tickerTrack = $('#tickerTrack');
    dom.tickerUpdated = $('#tickerUpdated');
    dom.header = $('#siteHeader');
    dom.themeToggle = $('#themeToggle');
    dom.refreshBtn = $('#refreshBtn');
    dom.heroSearch = $('#heroSearch');
    dom.heroSearchInput = $('#heroSearchInput');
    dom.hotKeywords = $('#hotKeywords');
    dom.heroSourceCount = $('#heroSourceCount');
    dom.statTotal = $('#statTotal');
    dom.statGames = $('#statGames');
    dom.statSources = $('#statSources');
    dom.radarCount = $('#radarCount');
    dom.radarUpdated = $('#radarUpdated');
    dom.radarNext = $('#radarNext');
    dom.radarStatus = $('#radarStatus');
    dom.radarFeed = $('#radarFeed');
    dom.headlinesGrid = $('#headlinesGrid');
    dom.resultCount = $('#resultCount');
    dom.kindTabs = $('#kindTabs');
    dom.catTabs = $('#catTabs');
    dom.companySelect = $('#companySelect');
    dom.gameSelect = $('#gameSelect');
    dom.timeSelect = $('#timeSelect');
    dom.sortSelect = $('#sortSelect');
    dom.bookmarkFilterBtn = $('#bookmarkFilterBtn');
    dom.bookmarkCount = $('#bookmarkCount');
    dom.clearFilters = $('#clearFilters');
    dom.activeFilters = $('#activeFilters');
    dom.newsGrid = $('#newsGrid');
    dom.emptyState = $('#emptyState');
    dom.emptyTitle = $('#emptyTitle');
    dom.emptyText = $('#emptyText');
    dom.emptyResetBtn = $('#emptyResetBtn');
    dom.loadMoreBtn = $('#loadMoreBtn');
    dom.loadMoreCount = $('#loadMoreCount');
    dom.feedEnd = $('#feedEnd');
    dom.sourceHealth = $('#sourceHealth');
    dom.sourceList = $('#sourceList');
    dom.tagCloud = $('#tagCloud');
    dom.footerYear = $('#footerYear');
    dom.footerUpdated = $('#footerUpdated');
    dom.modal = $('#articleModal');
    dom.modalBody = $('#modalBody');
    dom.modalClose = $('#modalClose');
    dom.toastStack = $('#toastStack');
    dom.backToTop = $('#backToTop');
  }

  function init() {
    cacheDom();
    initTheme();
    loadBookmarks();
    bindEvents();
    state.nextCheckAt = Date.now() + AUTO_CHECK_MS;
    renderControls();
    loadData();
    startTicker();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();