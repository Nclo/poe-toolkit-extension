/**
 * Poe Toolkit 攻略翻译层（Phase 1）
 * ------------------------------------------------------------
 * 适用站点：mobalytics.gg / maxroll.gg / poe.ninja / pobb.in
 * 翻译优先级：
 *   L1 物品/技能链接直查（术语层 poe-terms，精确命中才改写）
 *   L2 自建词表整句精确命中（lang-sc/tc.json）
 *   L3 {0} 模板匹配（词缀句主力，来自 core.js）
 *   L4 在线翻译服务（整句送翻，⟪T⟫ 术语保护）
 *   L5 保留原文
 * 说明：≥8 词长句禁走「剥洋葱」局部匹配，避免碎片化半翻译。
 */
(function () {
  'use strict';
  if (window.__poewaGuide) return;
  window.__poewaGuide = true;

  const BUILD = '2026-12-10l';
  const HOST = location.hostname;
  const IS_MOB = /(^|\.)mobalytics\.gg$/i.test(HOST);
  const IS_MAX = /(^|\.)maxroll\.gg$/i.test(HOST);
  const IS_NINJA = /(^|\.)poe\.ninja$/i.test(HOST);
  const IS_POBB = /(^|\.)pobb\.in$/i.test(HOST);
  const IS_COE = /(^|\.)craftofexile\.com$/i.test(HOST);
  const IS_FB = /(^|\.)filterblade\.xyz$/i.test(HOST);
  const IS_WIKI = /(^|\.)poewiki\.net$/i.test(HOST) || /(^|\.)poe2wiki\.net$/i.test(HOST);
  const SITE = IS_MOB ? 'mobalytics' : IS_MAX ? 'maxroll' : IS_NINJA ? 'ninja' : IS_COE ? 'craft' : IS_FB ? 'filterblade' : IS_WIKI ? 'wiki' : 'pobb';
  if (!IS_MOB && !IS_MAX && !IS_NINJA && !IS_POBB && !IS_COE && !IS_FB && !IS_WIKI) return;

  const LANG_TARGET = { sc: 'zh-Hans', tc: 'zh-Hant' };
  const LANG_NAME = { sc: '简', tc: '繁' };
  const CACHE_PREFIX = 'poewa:';
  const TERMV_KEY = 'poewa_termv';
  const MAX_UNIT = 3000;

  // BUILD 变化时清理旧译文缓存（避免旧版占位符残留等问题继续命中）
  try {
    const BK = 'poewa_build';
    if (localStorage.getItem(BK) !== BUILD) {
      const dels = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(CACHE_PREFIX) === 0 && k.indexOf(':zh') > 0) dels.push(k);
      }
      dels.forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(BK, BUILD);
      if (dels.length) log('译文缓存已清理', dels.length);
    }
  } catch (_) {}

  // 跳过区域：脚本/样式/代码/输入/编辑器/自绘 UI
  const SKIP_SEL = [
    'script', 'style', 'noscript', 'code', 'pre', 'kbd', 'samp', 'textarea',
    'svg', 'canvas', 'iframe', 'select', 'option',
    '[contenteditable=""]', '[contenteditable="true"]', '[role="textbox"]',
    '.poewa-bar', '[data-poewa-skip]',
  ].join(',');

  function log() {
    try { console.log.apply(console, ['[Poe Toolkit]'].concat([].slice.call(arguments))); } catch (_) {}
  }

  // ---------------- 状态 ----------------
  let lang = null;            // 'sc' | null(关闭)；正文与术语随 termsLang 切换
  let sites = {
    ninja: true, mobalytics: true, maxroll: true, pobb: true,
    filterblade: true, craft: true, poewiki: true, poe2wiki: true,
  };
  let termsLang = 'tc';       // 译文语言：'sc' 简 | 'tc' 繁 | 'en' 英文（首次安装默认繁體）
  let bodyOriginal = false;   // true = 正文显示原版英文（EN 档），不翻译
  let mtProvider = 'microsoft'; // 机翻服务：microsoft | google | tencent | yandex | volcengine | mymemory | deepl | ai | anthropic | custom
  let modules = { builds: true, economy: true };
  const dicts = { sc: null, tc: null };   // 自建词表（简/繁各一套，预加载以便即时切换）
  const dictLoading = {};
  let termMap = null;         // en(小写) -> {en, sc, tc}
  let termMaxWords = 6;
  let busy = false;
  let pending = false;
  let mtFailLogged = false;
  let mtFailLogged2 = false;
  let observer = null;
  let debounceTimer = null;
  let origs = new WeakMap();     // 文本节点 -> 原文
  const touched = new Set();     // 已写入译文的文本节点
  const viaDict = new WeakSet(); // 其中来自词典（术语），切换术语语言时需重写
  const mtMeta = new WeakMap();  // 机翻节点 -> { body(含占位符), list(术语对象) }
  const itemTextNodes = new Set(); // maxroll 嵌套名称文本节点
  const cache = new Map();       // 文本 -> 译文（内存）

  // ---------------- 设置 ----------------
  const store = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local)
    ? chrome.storage.local : null;

  function loadSettings() {
    return new Promise((resolve) => {
      if (!store) {
        let v = null; try { v = localStorage.getItem('poewa_guide'); } catch (_) {}
        resolve(v ? JSON.parse(v) : { lang: 'sc', termsLang: 'tc' });
        return;
      }
      try {
        store.get(['poewaGuide', 'poeWaGuide'], (r) => {
          const g = r && (r.poewaGuide || r.poeWaGuide);
          resolve({
            lang: (g && g.lang) || 'sc',
            sites: Object.assign({}, sites, (g && g.sites) || {}),
            termsLang: g && (g.termsLang === 'sc' || g.termsLang === 'en') ? g.termsLang : 'tc',
            mtProvider: g && /^(microsoft|google|tencent|yandex|volcengine|mymemory|deepl|ai|anthropic|custom)$/.test(g.mtProvider) ? g.mtProvider : 'microsoft',
            modules: Object.assign({}, modules, (g && g.modules) || {}),
          });
        });
      } catch (_) { resolve({ lang: 'sc', termsLang: 'tc' }); }
    });
  }
  function saveSettings(v) {
    try {
      if (!store) { localStorage.setItem('poewa_guide', JSON.stringify(v)); return; }
      store.get(['poewaGuide', 'poeWaGuide'], (r) => {
        const cur = (r && (r.poewaGuide || r.poeWaGuide)) || {};
        store.set({ poewaGuide: Object.assign({}, cur, { sites: sites }, v) });
      });
    } catch (_) {}
  }

  function siteKey() {
    if (IS_WIKI) return /poe2wiki\.net$/i.test(HOST) ? 'poe2wiki' : 'poewiki';
    return SITE;
  }

  function siteEnabled() {
    if (sites[siteKey()] === false) return false;
    if (IS_NINJA) {
      const p = location.pathname;
      if (/\/builds(\/|$)/.test(p) && modules.builds === false) return false;
      if (/\/economy(\/|$)/.test(p) && modules.economy === false) return false;
    }
    return true;
  }

  // ---------------- 词典 ----------------
  function resource(name) {
    try { return chrome.runtime.getURL(name); } catch (_) { return name; }
  }

  async function loadDict(target) {
    if (dicts[target]) return dicts[target];
    if (!dictLoading[target]) {
      dictLoading[target] = (async () => {
        const url = resource('guide-translate/dict/lang-' + target + '.json');
        const res = await fetch(url);
        if (!res.ok) throw new Error('dict http ' + res.status);
        const obj = await res.json();
        dicts[target] = obj;
        log('dict loaded', target, Object.keys(obj).length);
        return obj;
      })();
      dictLoading[target].catch(() => { delete dictLoading[target]; });
    }
    return dictLoading[target];
  }

  async function loadTerms() {
    if (termMap) return termMap;
    const url = resource('guide-translate/dict-src/poe-terms.json');
    const res = await fetch(url);
    if (!res.ok) throw new Error('terms http ' + res.status);
    const j = await res.json();
    termMap = Object.create(null);
    for (const k in j.terms) {
      const t = j.terms[k];
      if (!t || !t.sc) continue;
      termMap[String(t.en || k).trim().toLowerCase()] = t;
    }
    termMaxWords = j.maxWords || 6;
    // 词表版本变化 → 清旧译文缓存
    try {
      const v = j.v || '0';
      if (localStorage.getItem(TERMV_KEY) !== v) {
        const del = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.indexOf(CACHE_PREFIX) === 0) del.push(k);
        }
        del.forEach((k) => localStorage.removeItem(k));
        localStorage.setItem(TERMV_KEY, v);
        log('terms cache purge', del.length);
      }
    } catch (_) {}
    log('terms loaded', Object.keys(termMap).length);
    return termMap;
  }

  // ---------------- 译文缓存 ----------------
  function cacheKey(t) {
    const tg = termsLang === 'tc' ? 'zht' : 'zhs';
    return CACHE_PREFIX + tg + ':' + t.length + ':' + t.slice(0, 120);
  }

  function cacheGet(t) {
    let rec = cache.has(t) ? cache.get(t) : null;
    if (!rec) {
      try {
        const s = localStorage.getItem(cacheKey(t));
        if (s) {
          try { rec = JSON.parse(s); } catch (_) { rec = { o: s }; }
          cache.set(t, rec);
        }
      } catch (_) {}
    }
    if (!rec) return null;
    if (typeof rec === 'string') rec = { o: rec };
    return { out: rec.o, mt: rec.b ? { body: rec.b, list: rec.l || [] } : null };
  }
  function cacheSet(t, out, mt) {
    const rec = mt ? { o: out, b: mt.body, l: mt.list } : { o: out };
    cache.set(t, rec);
    try { localStorage.setItem(cacheKey(t), JSON.stringify(rec)); } catch (_) {}
  }

  // ---------------- 术语保护 ----------------
  // 机翻可能改写占位符大小写（⟪T0⟫ → ⟪t0⟫），匹配必须忽略大小写
  const T_RE = /⟪\s*[tT]\s*(\d+)\s*⟫/g;
  // 机翻改形后残留的占位符（含括号本身），统一清除，避免符号上屏
  const T_JUNK = /⟪[^⟫]{0,12}⟫|⟪|⟫/g;
  function protectTerms(text) {
    if (!termMap) return { text: text, list: [] };
    const list = [];
    const words = text.split(/\s+/);
    const parts = [];
    let i = 0;
    while (i < words.length) {
      let hit = null;
      for (let n = Math.min(termMaxWords, words.length - i); n >= 1; n--) {
        const phrase = words.slice(i, i + n).join(' ').replace(/^[^\w]+|[^\w]+$/g, '').toLowerCase();
        if (phrase && termMap[phrase]) { hit = phrase; break; }
      }
      if (hit) {
        const n = hit.split(' ').length;
        const t = termMap[hit];
        const id = list.length;
        list.push(t);
        parts.push('⟪T' + id + '⟫');
        i += n;
      } else {
        parts.push(words[i]);
        i++;
      }
    }
    if (!list.length) return { text: text, list: [] };
    return { text: parts.join(' '), list: list };
  }

  function restoreTerms(text, list, code) {
    if (!list.length) return text;
    const c = code || termsLang;
    const out = text.replace(T_RE, (m, id) => {
      const t = list[+id];
      if (!t) return '';
      if (c === 'en') return t.en || '';
      return (c === 'tc' ? t.tc : t.sc) || t.en || '';
    });
    return out.replace(T_JUNK, '');   // 清除机翻改形残留的占位符
  }

  // 正文长句内术语与正文语言保持一致
  function bodyTermCode() { return termsLang === 'en' ? 'sc' : termsLang; }

  // Craft of Exile 自带语言选项（cn/tw/us）：插件跟随站点语言，不显示悬浮球
  function coeSiteLang() {
    try {
      const q = new URLSearchParams(location.search).get('language');
      const m = document.cookie.match(/(?:^|;\s*)language=([^;]+)/);
      const v = String(q || (m && m[1]) || 'cn').toLowerCase();
      if (v === 'tw' || v === 'zh-tw' || v === 'cht') return 'tc';
      if (v === 'us' || v === 'en' || v === 'eng') return 'en';
      return 'sc';
    } catch (_) { return 'sc'; }
  }

  // ---------------- 机翻（在线服务；失败回退 Microsoft） ----------------
  let apiFailLogged = false;
  const mtStat = { calls: 0, ok: 0, empty: 0, fail: 0, err: '', sample: '' };
  const br = { cache: 0, dict: 0, dictNull: 0, short: 0, mt: 0 };

  // 在线服务：交给后台 service worker 代发请求（规避页面 CORS）
  function apiTranslate(text, provider) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({
          __poewa: 'mtapi',
          provider: provider || mtProvider,
          text: text,
          target: LANG_TARGET[termsLang] || 'zh-Hans',
        }, (r) => {
          const err = chrome.runtime.lastError;
          if (err) return reject(new Error(err.message));
          if (!r) return reject(new Error('no-response'));
          if (!r.ok) return reject(new Error(r.error || 'api'));
          resolve(r.text);
        });
      } catch (e) { reject(e); }
    });
  }

  function trackMT(p) {
    return p.then(
      (v) => {
        if (v && String(v).trim()) mtStat.ok++;
        else { mtStat.empty++; if (!mtStat.sample) mtStat.sample = textSafe(v); }
        return v;
      },
      (e) => {
        mtStat.fail++;
        if (!mtStat.err) mtStat.err = String((e && e.message) || e);
        throw e;
      }
    );
  }
  function textSafe(v) { return v == null ? '' : String(v).slice(0, 50); }

  function mtTranslate(text) {
    mtStat.calls++;
    // 在线服务可并发，不走串行队列；主服务失败时回退 Microsoft
    return trackMT(apiTranslate(text).catch((e) => {
      if (mtProvider !== 'microsoft') {
        if (!apiFailLogged) {
          apiFailLogged = true;
          log('翻译服务失败，回退 Microsoft：', e && e.message);
          setBar('翻译服务不可用，已回退 Microsoft');
        }
        return apiTranslate(text, 'microsoft');
      }
      throw e;
    }));
  }

  function withTimeout(p, ms, tag) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout:' + tag)), ms);
      try {
        p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
      } catch (e) { clearTimeout(t); reject(e); }
    });
  }

  // ---------------- 翻译文本 ----------------
  const CN_RE = /[\u4e00-\u9fff]/;

  function dictLookup(text, code) {
    const d = dicts[code || termsLang];
    if (!d) return null;
    const core = window.EasyTransTranslation;
    if (core) {
      const r = core.matchWhole(text, d);
      if (r) return r;
    }
    const k = text.replace(/\s+/g, ' ').trim().toLowerCase();
    return d[k] || null;
  }

  function dictHas(text) {
    return !!(dictLookup(text, 'sc') || dictLookup(text, 'tc'));
  }

  async function translateText(text) {
    const cached = cacheGet(text);
    if (cached) { br.cache++; return cached; }

    // L2/L3：词典（仅短文本；命中但无有效译文时不拦截，继续走机翻）
    const words = text.split(/\s+/).length;
    if (words <= 8) {
      try {
        if (dictHas(text)) {
          if (termsLang === 'en') { br.dictNull++; return { out: null }; }
          const hit = dictLookup(text, bodyTermCode());
          if (hit && hit !== text) { br.dict++; return { out: hit, dict: true }; }
        }
      } catch (_) {}
    }

    // 整词命中术语表（如 ILvl）：直接取当前正文术语译名
    try {
      const tv = termMap && termMap[text.trim().toLowerCase()];
      if (tv) {
        const tr = bodyTermCode() === 'tc' ? tv.tc : tv.sc;
        if (tr && tr !== text) { br.dict++; return { out: tr }; }
      }
    } catch (_) {}

    // CoE 繁体模式：站点本身已是繁体，且繁体语言包需手势下载，不再机翻，保持纯繁体页面
    if (IS_COE && termsLang === 'tc') { br.short++; return { out: null }; }

    // L4：机翻（在线服务，worker 并发 3）
    // Craft of Exile 的 UI 大量为单词标签（Basics/Calculator 等），允许单词机翻
    const singleOk = (IS_COE || IS_FB || IS_WIKI) && /^[A-Za-z][A-Za-z'’\-]{3,}[.!?:]?$/.test(text.trim());
    if (words < 2 && !singleOk) { br.short++; return { out: null }; }
    br.mt++;
    const p = protectTerms(text);
    const body = p.text.slice(0, MAX_UNIT);
    let out = null;
    try {
      out = await withTimeout(mtTranslate(body), 20000, 'mt');
    } catch (e) {
      if (!mtFailLogged) {
        mtFailLogged = true;
        log('机翻失败', e && e.message);
        setBar('机翻不可用');
      }
    }
    if (out) {
      const restored = restoreTerms(out, p.list);
      if (restored && restored !== text) {
        const mt = { body: out, list: p.list };
        cacheSet(text, restored, mt);
        // body 为含占位符的机翻结果，切换术语语言时可原地回填，无需重新机翻
        return { out: restored, mt: mt };
      }
    }
    return { out: null };   // L5 原文
  }

  // ---------------- 物品链接直查 ----------------
  function lookupTerm(en) {
    if (!termMap) return null;
    const k = String(en || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!k) return null;
    const t = termMap[k];
    if (!t) return null;
    if (termsLang === 'en') return null;                 // 术语显示英文：保留原文
    return (termsLang === 'tc' ? t.tc : t.sc) || null;
  }

  function decorateItems() {
    if (!termMap) return 0;
    let n = 0;
    if (IS_MOB) {
      const spans = document.querySelectorAll('[data-lexical-decorator] span');
      for (const sp of spans) {
        if (sp.firstElementChild) continue;              // 只改叶 span（名称）
        const txt = (sp.textContent || '').trim();
        if (!txt || CN_RE.test(txt) || txt.length > 60) continue;
        const cn = lookupTerm(txt);
        if (!cn || cn === txt) continue;
        sp.setAttribute('data-poewa-en', txt);
        sp.textContent = cn;
        n++;
      }
    }
    if (IS_MAX) {
      const items = document.querySelectorAll('article .poe-item, .poe-item');
      for (const it of items) {
        const enName = it.getAttribute('data-poe-text')
          || (it.querySelector('.poe-gametip') ? it.textContent : '');
        const txt = String(enName || '').trim();
        if (!txt || CN_RE.test(txt)) continue;
        const cn = lookupTerm(txt);
        if (!cn) continue;
        if (!it.firstElementChild) {                     // 叶节点：整体替换
          it.setAttribute('data-poewa-en', txt);
          it.textContent = cn;
          n++;
        } else {                                          // 嵌套：只改名字文本节点
          const walker = document.createTreeWalker(it, NodeFilter.SHOW_TEXT);
          let node;
          while ((node = walker.nextNode())) {
            const t = (node.nodeValue || '').trim();
            if (!t || CN_RE.test(t)) continue;
            if (t.toLowerCase() === txt.toLowerCase()) {
              if (node.__poewaOrig == null) node.__poewaOrig = node.nodeValue;
              node.nodeValue = node.nodeValue.replace(t, cn);
              itemTextNodes.add(node);
              n++;
              break;
            }
          }
        }
      }
    }
    return n;
  }

  function revertItems() {
    const els = document.querySelectorAll('[data-poewa-en]');
    for (const el of els) {
      const en = el.getAttribute('data-poewa-en');
      if (en) el.textContent = en;
      el.removeAttribute('data-poewa-en');
    }
    itemTextNodes.forEach((nd) => {
      if (!nd.isConnected) { itemTextNodes.delete(nd); return; }
      if (nd.__poewaOrig != null) nd.nodeValue = nd.__poewaOrig;
    });
  }

  // ---------------- DOM 遍历 ----------------
  function shouldSkip(node) {
    const p = node.parentElement;
    if (!p) return true;
    try { if (p.closest(SKIP_SEL)) return true; } catch (_) { return true; }
    return false;
  }

  function collectUnits(root) {
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (shouldSkip(node)) continue;
      const txt = node.nodeValue;
      if (!txt) continue;
      const t = txt.trim();
      if (!t || t.length < 2) continue;
      if (CN_RE.test(t)) continue;               // 已是中文
      if (!/[A-Za-z]{2}/.test(t)) continue;       // 无英文
      if (origs.has(node)) continue;              // 已处理
      out.push(node);
    }
    return out;
  }

  async function runPass(root) {
    if (!lang || bodyOriginal) return;   // EN 档：显示原版，不翻译
    if (busy) { pending = true; return; }
    busy = true;
    try {
      await loadTerms();
      try { await loadDict('sc'); } catch (e) { log('dict sc 失败', e && e.message); }
      loadDict('tc').catch(() => {});   // 后台预加载繁体词表，供即时切换
      const n = decorateItems();
      if (n) log('items renamed', n);

      const nodes = collectUnits(root || document.body);
      let done = 0, total = nodes.length;
      const queue = nodes.slice();
      const CONC = 3;

      async function worker() {
        while (queue.length) {
          const node = queue.shift();
          if (!node.isConnected || !lang) return;
          const raw = node.nodeValue;
          const t = raw.trim();
          if (!t) continue;
          const lead = raw.match(/^\s*/)[0];
          const tail = raw.match(/\s*$/)[0];
          let out = null;
          try {
            const r = await translateText(t);
            out = r && r.out;
            if (r && r.mt) {
              mtMeta.set(node, r.mt);
              out = restoreTerms(r.mt.body, r.mt.list, bodyTermCode());  // 正文术语跟随当前语言
            }
            if (r && r.dict) viaDict.add(node);
          } catch (_) {}
          if (out && node.isConnected && lang) {
            if (!origs.has(node)) origs.set(node, raw);
            node.nodeValue = lead + out + tail;
            touched.add(node);
            done++;
          }
        }
      }
      await Promise.all(Array.from({ length: CONC }, worker));
      if (total) log('translated', done, '/', total, 'lang=' + lang);
    } catch (e) {
      log('pass error', e && e.message);
    } finally {
      busy = false;
      log('branch', JSON.stringify(br), 'mt', JSON.stringify(mtStat));
      if (pending) { pending = false; setTimeout(() => runPass(document.body), 400); }
      updateBar();
    }
  }

  function restoreAll() {
    // 回退文本节点
    const all = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) if (origs.has(node)) all.push(node);
    for (const n of all) {
      try { n.nodeValue = origs.get(n); } catch (_) {}
    }
    origs = new WeakMap();   // 允许切换语言后重新收集并翻译
    touched.clear();
    itemTextNodes.clear();
    revertItems();
    cache.clear();
  }

  // ---------------- 观察者 ----------------
  function armObserver() {
    if (observer) return;
    observer = new MutationObserver(() => {
      if (!lang || bodyOriginal) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (!lang || bodyOriginal) return;
        if (busy) { pending = true; return; }
        runPass(document.body);
      }, 900);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // ---------------- 悬浮球：术语三语切换（右上角，可拖动记忆位置） ----------------
  let bar = null, barInfo = null;
  const barBtns = {};
  const TERM_LABEL = { sc: '简', tc: '繁', en: 'EN' };
  const BAR_GAP = 14;          // 与右侧边界的间隔
  let barRatio = 0.18;         // 纵向相对位置（0~1），随视口高度缩放

  function applyBarPos() {
    if (!bar) return;
    bar.style.right = BAR_GAP + 'px';
    bar.style.left = 'auto';
    const h = bar.offsetHeight || 90;
    const maxTop = Math.max(0, window.innerHeight - h - BAR_GAP);
    const top = Math.min(maxTop, Math.max(0, barRatio * window.innerHeight));
    bar.style.top = Math.round(top) + 'px';
  }

  function loadBarPos() {
    try {
      chrome.storage.local.get(['poeaBarPos'], (r) => {
        const p = r && r.poeaBarPos;
        if (p && typeof p.ratio === 'number') {
          barRatio = Math.min(1, Math.max(0, p.ratio));
        } else if (p && typeof p.top === 'number') {
          barRatio = Math.min(1, Math.max(0, p.top / Math.max(1, window.innerHeight)));
        }
        applyBarPos();
      });
    } catch (_) { applyBarPos(); }
  }

  function bindBarDrag(el, handle) {
    handle.title = '按住可上下拖动（自动贴右）';
    handle.style.cursor = 'grab';
    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const startY = e.clientY;
      const startTop = el.getBoundingClientRect().top;
      let moved = false;
      const move = (ev) => {
        moved = true;
        const maxTop = Math.max(0, window.innerHeight - el.offsetHeight - BAR_GAP);
        const t = Math.min(maxTop, Math.max(0, startTop + ev.clientY - startY));
        el.style.right = BAR_GAP + 'px';
        el.style.left = 'auto';
        el.style.top = Math.round(t) + 'px';
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        if (!moved) return;   // 未拖动视作点击，不改变位置
        const top = el.getBoundingClientRect().top;
        barRatio = Math.min(1, Math.max(0, top / Math.max(1, window.innerHeight)));
        try { chrome.storage.local.set({ poeaBarPos: { ratio: barRatio } }); } catch (_) {}
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  window.addEventListener('resize', () => { applyBarPos(); });

  function buildBar() {
    if (bar) return;
    bar = document.createElement('div');
    bar.className = 'poewa-bar';
    bar.setAttribute('data-poewa-skip', '1');
    Object.assign(bar.style, {
      position: 'fixed', right: '14px', top: '14px', zIndex: '2147483000',
      display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'stretch',
      padding: '7px 7px', borderRadius: '12px', minWidth: '46px',
      background: 'rgba(18,18,24,.88)', color: '#e8e8f0',
      font: '12px/1.4 system-ui,sans-serif', boxShadow: '0 4px 16px rgba(0,0,0,.35)',
      userSelect: 'none',
    });
    const label = document.createElement('span');
    label.textContent = 'Poe\nToolkit';
    label.title = 'Poe Toolkit · 流放之路工具箱';
    label.style.cssText = 'font-weight:700;color:#d9a35f;font-size:10px;line-height:1.2;text-align:center;white-space:pre-line;margin-bottom:1px';
    bar.appendChild(label);
    ['en', 'tc', 'sc'].forEach((mode) => {
      const b = document.createElement('span');
      b.textContent = TERM_LABEL[mode];
      b.style.cssText = 'padding:2px 4px;border-radius:8px;cursor:pointer;font-size:11px;text-align:center;border:1px solid transparent;transition:all .15s';
      b.addEventListener('click', (e) => { e.stopPropagation(); setTerms(mode); });
      bar.appendChild(b);
      barBtns[mode] = b;
    });
    barInfo = document.createElement('span');
    barInfo.style.cssText = 'opacity:.7;font-size:9.5px;text-align:center;line-height:1.3';
    bar.appendChild(barInfo);
    document.documentElement.appendChild(bar);
    loadBarPos();
    bindBarDrag(bar, label);
    updateBar();
  }

  function updateBar() {
    for (const k in barBtns) {
      const b = barBtns[k];
      const on = k === termsLang;
      b.style.color = on ? '#6cc4e6' : '#9a9aa8';
      b.style.background = on ? '#15242c' : 'transparent';
      b.style.borderColor = on ? '#2b4a5c' : 'transparent';
    }
  }
  function setBar(msg) {
    if (!barInfo) return;
    barInfo.textContent = msg || '';
    if (msg) setTimeout(() => { if (barInfo.textContent === msg) barInfo.textContent = ''; }, 4000);
  }

  // 术语语言即时切换：词典命中项 + 物品名 + 机翻节点内术语原地回填（不重新机翻）
  // termsLang='en' 时整页回退为原版英文（正文也还原）
  function applyTerms() {
    try { revertItems(); } catch (_) {}
    if (termsLang !== 'en') decorateItems();   // 按新语言重新装饰物品名

    const showOriginal = termsLang === 'en';
    const stale = [];
    touched.forEach((node) => {
      if (!node.isConnected) { stale.push(node); return; }
      const raw = origs.get(node);
      if (raw == null) return;
      if (showOriginal) { node.nodeValue = raw; return; }   // EN：还原原版
      const t = raw.trim();
      if (!t) return;
      const lead = (raw.match(/^\s*/) || [''])[0];
      const tail = (raw.match(/\s*$/) || [''])[0];

      if (viaDict.has(node)) {
        let hit = null;
        try { hit = dictLookup(t, bodyTermCode()); } catch (_) {}
        node.nodeValue = hit ? lead + hit + tail : raw;
        return;
      }

      // 机翻节点：用缓存中的「含占位符机翻结果」重新回填术语
      const meta = mtMeta.get(node);
      if (!meta) return;
      const next = restoreTerms(meta.body, meta.list, bodyTermCode());
      if (next) node.nodeValue = lead + next + tail;
    });
    stale.forEach((n) => touched.delete(n));
    updateBar();
  }

  // 语言切换：EN 还原原版；简/繁 重新机翻正文（译文缓存按语言分开，切换回来可秒开）
  function setTerms(mode) {
    if (!mode) return;
    const changed = mode !== termsLang;
    termsLang = mode;
    bodyOriginal = mode === 'en';
    if (changed) saveSettings({ termsLang: mode });
    if (bodyOriginal) { applyTerms(); setBar('原版英文'); return; }
    if (changed) { restoreAll(); cache.clear(); }
    applyTerms();
    setBar('已切换');
    runPass(document.body);
  }

  // ---------------- 启动 ----------------
  // 弹窗/悬浮球切换术语语言 / 其他标签页同步
  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.__poewa !== 'setterms') return;
      if (msg.terms === 'sc' || msg.terms === 'tc' || msg.terms === 'en') setTerms(msg.terms);
      if (sendResponse) sendResponse({ ok: true });
    });
  } catch (_) {}
  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      const chg = ch.poewaGuide || ch.poeWaGuide;
      if (!chg) return;
      const nv = chg.newValue || {};
      if (nv.sites) sites = Object.assign({}, sites, nv.sites);
      if (nv.modules) modules = Object.assign({}, modules, nv.modules);
      const termChanged = IS_COE ? false : !!(nv.termsLang && nv.termsLang !== termsLang);
      if (nv.termsLang) termsLang = IS_COE ? coeSiteLang() : nv.termsLang;

      if (!siteEnabled()) { lang = null; restoreAll(); updateBar(); return; }
      if (nv.mtProvider) mtProvider = nv.mtProvider;
      if (termChanged) {
        bodyOriginal = termsLang === 'en';
        if (bodyOriginal) { applyTerms(); return; }
        restoreAll();
        cache.clear();
        applyTerms();
        lang = 'sc';
        runPass(document.body);
        return;
      }
      if (!lang) { lang = 'sc'; runPass(document.body); }
    });
  } catch (_) {}

  async function boot() {
    const cfg = await loadSettings();
    if (cfg) {
      if (cfg.sites) sites = cfg.sites;
      if (cfg.termsLang) termsLang = cfg.termsLang;
      if (cfg.mtProvider) mtProvider = cfg.mtProvider;
      if (cfg.modules) modules = cfg.modules;
    }
    if (!siteEnabled()) {
      log('v' + BUILD + ' site=' + SITE + ' 已在设置中关闭汉化');
      return;
    }
    if (IS_COE) {
      // 跟随站点自带语言选项（页面切换语言会整页刷新，重新执行 boot）
      termsLang = coeSiteLang();
    }
    bodyOriginal = termsLang === 'en';   // 上次选的是 EN / 站点为英文：保持原版英文
    lang = 'sc';
    if (!IS_COE) { buildBar(); updateBar(); }   // Craft of Exile 使用站点语言选项，不显示悬浮球
    log('机翻服务:', mtProvider);
    if (IS_NINJA) {
      // ninja 是 astro-island 水合页：水合完成前不动 island 内节点
      setTimeout(() => runPass(document.body), 3500);
    } else {
      runPass(document.body);
    }
    armObserver();
    log('v' + BUILD + ' ready site=' + SITE + ' terms=' + termsLang + ' mt=' + mtProvider);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
