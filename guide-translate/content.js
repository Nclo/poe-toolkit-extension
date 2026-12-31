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

  const BUILD = '2026-12-31a';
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

  // 译文缓存「格式」版本：只有格式变化才清缓存。
  // BUILD 变化不再清空 —— 否则每次更新插件都会把全站译文丢掉，翻页/刷新又要重新机翻。
  const CACHE_VER = 'c1';
  const PCACHE_PREFIX = 'poewaCache:';   // chrome.storage.local 持久层前缀（localStorage 不可靠时兜底）

  // 跳过区域：脚本/样式/代码/输入/编辑器/自绘 UI
  // pobb.in：装备卡 / 宝石 / 天赋节点 / 物品摘要 / 概况数值 由官方词表引擎负责，
  // 这里整块跳过，本脚本只补译页面其余文案（导航、按钮、升级路线等），避免两套实现互相覆盖。
  const POBB_OWNED = IS_POBB
    ? '.pob-item, [data-gem-id], [data-node-id], .min-w-48, main [data-route] .inline-block'
    : '';
  const SKIP_SEL = [
    'script', 'style', 'noscript', 'code', 'pre', 'kbd', 'samp', 'textarea',
    'svg', 'canvas', 'iframe', 'select', 'option',
    '[contenteditable=""]', '[contenteditable="true"]', '[role="textbox"]',
    '.poewa-bar', '[data-poewa-skip]', POBB_OWNED,
  ].filter(Boolean).join(',');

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
  let pendingFull = false;        // busy 期间收到「整页重跑」请求（语言切换），本轮结束后补跑
  const extraRoots = new Set();   // 增量待翻译的根节点（新增子树），替代整页重扫
  let mtFailLogged = false;
  let mtFailLogged2 = false;
  let observer = null;
  let debounceTimer = null;
  let origs = new WeakMap();     // 文本节点 -> 原文
  const touched = new Set();     // 已写入译文的文本节点
  const viaDict = new WeakSet(); // 其中来自词典（术语），切换术语语言时需重写
  const offi = new WeakSet();    // 其中来自官方语言包模板，切换术语语言时需重写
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
    // 词表版本变化 → 清旧译文缓存（localStorage + 持久层）
    try {
      const v = j.v || '0';
      if (localStorage.getItem(TERMV_KEY) !== v) {
        purgeCacheAll('术语版本变化');
        try { localStorage.setItem(TERMV_KEY, v); } catch (_) {}
      }
    } catch (_) {}
    log('terms loaded', Object.keys(termMap).length);
    return termMap;
  }

  // ---------------- 官方语言包补译（en → zh-TW） ----------------
  // 来源与基座（PoeXD）市集词缀翻译库同源：json/poe{1,2}/locales/{en,zh-TW|zh-CN} 官方语言包
  // + json/poe{1,2}/stat-aliases.json（同一词缀的其它英文措辞），由 .devtest/build-official-dict.py 配对生成。
  // 键是「数字/占位符归一成 #」的英文，值是官方译文模板（可能含 {0:d} / # 占位）。
  // 用途：① 中文站点（poe.ninja 繁中站、CoE 繁中站）上 GGG 官方译文缺失的词条仍是英文；
  //       ② 其它站点（maxroll/mobalytics/wiki/pobb）的英文词缀，命中即用官方译文，不机翻。
  const OFF_FILE = {
    tc: 'guide-translate/dict/official-tc.json',
    sc: 'guide-translate/dict/official-sc.json',
  };
  const offDicts = { tc: null, sc: null };
  const offLoading = {};
  function loadOfficial(code) {
    const c = code === 'sc' ? 'sc' : 'tc';
    if (offDicts[c]) return Promise.resolve(offDicts[c]);
    if (!offLoading[c]) {
      offLoading[c] = (async () => {
        const res = await fetch(resource(OFF_FILE[c]));
        if (!res.ok) throw new Error('official http ' + res.status);
        const j = await res.json();
        offDicts[c] = j.lines || {};
        // 词表版本变化 → 清一次译文缓存：旧版本机翻过的句子会被官方模板取代
        try {
          const v = j.v || '0';
          const vk = 'poewa_offv_' + c;
          if (localStorage.getItem(vk) !== v) {
            purgeCacheAll('官方词表版本变化');
            try { localStorage.setItem(vk, v); } catch (_) {}
          }
        } catch (_) {}
        log('official dict loaded', c, Object.keys(offDicts[c]).length);
        return offDicts[c];
      })();
      offLoading[c].catch(() => { delete offLoading[c]; });
    }
    return offLoading[c];
  }

  const OFF_PH = /\{[^{}]{1,12}\}/g;
  const OFF_HOLE = /\{[^{}]{1,12}\}|#/g;

  function offKey(text) {
    return text
      .replace(/\+(?=#|\d|\{)/g, '')                // "+3" 与 "{0:+d}" 归一（符号由模板决定）
      .replace(OFF_PH, '#')
      .replace(/\d+(?:\.\d+)?/g, '#')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function offFill(tpl, nums) {
    const holes = tpl.match(OFF_HOLE);
    if (!holes || !holes.length) {
      // 译文里数字是写死的：只有数字集合与原文一致才采用，避免键碰撞时张冠李戴
      if (!nums.length) return tpl;
      const fixed = tpl.match(/\d+(?:\.\d+)?/g) || [];
      const a = fixed.slice().sort();
      const b = nums.map((v) => String(v).replace(/^\+/, '')).sort();
      return a.length === b.length && a.every((v, i) => v === b[i]) ? tpl : null;
    }
    if (holes.length !== nums.length) return null;   // 数量对不上：宁可不翻，避免丢数字
    const idx = holes.map((h) => (h === '#' ? -1 : parseInt(h.slice(1), 10)));
    const byIndex = idx.every((x) => x >= 0)
      && idx.slice().sort((a, b) => a - b).every((v, i) => v === i);
    let k = 0;
    const out = tpl.replace(OFF_HOLE, (m) => {
      const v = byIndex ? nums[parseInt(m.slice(1), 10)] : nums[k++];
      return v == null ? m : v;
    });
    return out.replace(/\+\+/g, '+');
  }

  // 英文文本 → 目标语言（官方模板命中）；未命中返回 null
  function offTranslate(text, code) {
    const dict = offDicts[code === 'sc' ? 'sc' : 'tc'];
    if (!dict) return null;
    if (!/[A-Za-z]{2}/.test(text) || CN_RE.test(text)) return null;
    const nums = [];
    const norm = text.replace(/\+?\d+(?:\.\d+)?|\{[^{}]{1,12}\}/g, (m) => {
      nums.push(m);
      return '#';
    });
    const tpl = dict[offKey(norm)];
    if (tpl) return offFill(tpl, nums);
    // 「Bonded: 25% increased Fire Damage」这类带来源前缀的行：剥掉前缀再试一次
    const strip = text.replace(/^[A-Za-z][A-Za-z '()\-]{1,24}:\s+/, '');
    if (strip !== text) return offTranslate(strip, code);
    return null;
  }

  // ---------------- 繁简本地转换 ----------------
  // 站点自带中文时（如 poe.ninja 切到繁中界面），正文不是英文，走不了词表/术语/机翻，
  // 直接用字表做繁简互转：零网络、切换即时生效。
  let zhMaps = null;
  let zhLoading = null;
  function loadZhMaps() {
    if (zhMaps) return Promise.resolve(zhMaps);
    if (!zhLoading) {
      zhLoading = (async () => {
        const res = await fetch(resource('content-scripts/s2t.json'));
        if (!res.ok) throw new Error('s2t http ' + res.status);
        const j = await res.json();
        const s2t = new Map();
        const t2s = new Map();
        const m = j.chars || {};
        for (const k in m) {
          const v = m[k];
          if (!k || !v || k === v) continue;
          s2t.set(k, v);                 // 简 → 繁
          if (!t2s.has(v)) t2s.set(v, k); // 繁 → 简（多对一取首个）
        }
        zhMaps = { s2t: s2t, t2s: t2s };
        log('s2t loaded', s2t.size);
        return zhMaps;
      })();
      zhLoading.catch(() => { zhLoading = null; });
    }
    return zhLoading;
  }

  function zhConvert(text, code) {
    if (!zhMaps) return text;
    const m = code === 'tc' ? zhMaps.s2t : zhMaps.t2s;
    let out = '';
    let hit = 0;
    for (const ch of text) {
      const v = m.get(ch);
      if (v) { out += v; hit++; } else out += ch;
    }
    return hit ? out : text;
  }

  // ---------------- 译文缓存 ----------------
  function cacheKey(t) {
    const tg = termsLang === 'tc' ? 'zht' : 'zhs';
    return CACHE_PREFIX + tg + ':' + t.length + ':' + t.slice(0, 120);
  }

  // 译文缓存键：code 可显式指定语言（机翻回包要按「发起请求时」的语言落盘，
  // 否则请求在途期间用户切了语言，结果会被写进另一语言的槽位 → 切换后命中错译文）
  function cacheKey(t, code) {
    const tg = (code || termsLang) === 'tc' ? 'zht' : 'zhs';
    return CACHE_PREFIX + tg + ':' + t.length + ':' + t.slice(0, 120);
  }

  // 机翻目标语言（sc/tc）：语言切换期间用它判断「结果是否还属于当前语言」
  function mtCode() { return termsLang === 'tc' ? 'tc' : 'sc'; }

  // 内存缓存同样按「语言 + 原文」作键：简/繁两套译文并存，来回切换无需清空重翻
  function cacheGet(t, code) {
    const ck = cacheKey(t, code);
    let rec = cache.has(ck) ? cache.get(ck) : null;
    if (!rec) {
      try {
        const s = localStorage.getItem(ck);
        if (s) {
          try { rec = JSON.parse(s); } catch (_) { rec = { o: s }; }
          cache.set(ck, rec);
        }
      } catch (_) {}
    }
    if (!rec) return null;
    if (typeof rec === 'string') rec = { o: rec };
    return { out: rec.o, mt: rec.b ? { body: rec.b, list: rec.l || [] } : null };
  }
  function cacheSet(t, out, mt, code) {
    const rec = mt ? { o: out, b: mt.body, l: mt.list } : { o: out };
    const ck = cacheKey(t, code);
    cache.set(ck, rec);
    try { localStorage.setItem(ck, JSON.stringify(rec)); } catch (_) {}
    // 再异步写一份到扩展存储：poe.ninja 等站点上 localStorage 可能因配额写入失败，
    // 那样翻页/刷新回来会把整页重新机翻（用户感知为「翻回去又重译」）
    persistPut(PCACHE_PREFIX + ck, Object.assign({ t: t }, rec));
  }

  // ---------------- 译文缓存持久层（chrome.storage.local，异步批量） ----------------
  const persistQueue = Object.create(null);
  let persistTimer = null;
  let cacheInit = null;

  function extGet(key) {
    return new Promise((resolve) => {
      if (!store) return resolve(undefined);
      try { store.get([key], (r) => resolve(r && r[key])); } catch (_) { resolve(undefined); }
    });
  }

  function persistPut(key, rec) {
    if (!store) return;
    persistQueue[key] = rec;
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      const batch = Object.assign({}, persistQueue);
      for (const k in persistQueue) delete persistQueue[k];
      if (!Object.keys(batch).length) return;
      try { store.set(batch, () => {}); } catch (_) {}
    }, 500);
  }

  // 预加载持久层到内存：翻页/刷新后即使 localStorage 失效也能瞬间命中
  function loadPersistedCache() {
    if (cacheInit) return cacheInit;
    cacheInit = new Promise((resolve) => {
      if (!store) return resolve(0);
      let done = false;
      const finish = (n) => { if (!done) { done = true; resolve(n); } };
      const timer = setTimeout(() => finish(0), 1500);   // 读太慢就不阻塞首屏
      try {
        store.get(null, (all) => {
          clearTimeout(timer);
          let n = 0;
          if (all) {
            for (const k in all) {
              if (k.indexOf(PCACHE_PREFIX) !== 0) continue;
              const rec = all[k];
              if (!rec || typeof rec !== 'object' || typeof rec.t !== 'string') continue;
              const ck = k.slice(PCACHE_PREFIX.length);   // 与 cacheGet/cacheSet 的内存键保持一致
              if (!cache.has(ck)) cache.set(ck, { o: rec.o, b: rec.b, l: rec.l });
              n++;
            }
          }
          finish(n);
        });
      } catch (_) { clearTimeout(timer); finish(0); }
    });
    return cacheInit;
  }

  // 清空译文缓存（localStorage + 持久层）
  function purgeCacheAll(reason) {
    let n = 0;
    try {
      const dels = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(CACHE_PREFIX) === 0 && k.indexOf(':zh') > 0) dels.push(k);
      }
      dels.forEach((k) => localStorage.removeItem(k));
      n = dels.length;
      localStorage.setItem('poewa_cachever', CACHE_VER);
    } catch (_) {}
    try {
      if (store) {
        store.set({ poewa_cachever_ext: CACHE_VER }, () => {});
        store.get(null, (all) => {
          const keys = Object.keys(all || {}).filter((k) => k.indexOf(PCACHE_PREFIX) === 0);
          if (keys.length) store.remove(keys, () => {});
        });
      }
    } catch (_) {}
    cache.clear();
    if (reason) log('译文缓存已清理', reason, n);
  }

  // 缓存初始化：格式版本不符才清空，然后把持久层预载进内存
  async function initCache() {
    let vLocal = '';
    try { vLocal = localStorage.getItem('poewa_cachever') || ''; } catch (_) {}
    const vExt = String((await extGet('poewa_cachever_ext')) || '');
    if (vLocal !== CACHE_VER && vExt !== CACHE_VER) purgeCacheAll('格式版本变化');
    else if (vLocal !== CACHE_VER) {
      try { localStorage.setItem('poewa_cachever', CACHE_VER); } catch (_) {}
    }
    const n = await loadPersistedCache();
    if (n) log('译文缓存已预载', n);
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
  function bodyTermCode() { return plainMode() ? 'sc' : termsLang; }

  // Craft of Exile 自带语言选项（cn/tw/us）：插件跟随站点语言
  function coeRawLang() {
    try {
      const q = new URLSearchParams(location.search).get('language');
      const m = document.cookie.match(/(?:^|;\s*)language=([^;]+)/);
      return String(q || (m && m[1]) || 'cn').toLowerCase();
    } catch (_) { return 'cn'; }
  }
  function coeSiteLang() {
    try {
      const v = coeRawLang();
      if (v === 'tw' || v === 'zh-tw' || v === 'cht') return 'tc';
      if (v === 'us' || v === 'en' || v === 'eng') return 'en';
      return 'sc';
    } catch (_) { return 'sc'; }
  }

  // CoE 悬浮球不做即时机翻切换：站点文案由服务端按 ?language= 本地化，
  // 点按钮等价于点站点自己的语言切换器（写 cookie + 参数 + 整页重载），
  // 重载后由 coeSiteLang() 把术语档位对齐到站点语言。
  const COE_LANG = { sc: 'cn', tc: 'tw', en: 'us' };
  function switchCoeLang(mode) {
    const code = COE_LANG[mode] || 'us';
    if (coeRawLang() === code) { setBar('已是该语言'); return; }
    setBar('切换站点语言…');
    try { document.cookie = 'language=' + code + '; path=/'; } catch (_) {}
    try {
      const u = new URL(location.href);
      u.searchParams.set('language', code);
      location.href = u.toString();
    } catch (_) { location.reload(); }
  }

  // ---------------- 机翻（在线服务；失败回退 Microsoft） ----------------
  let apiFailLogged = false;
  const mtStat = { calls: 0, ok: 0, empty: 0, fail: 0, err: '', sample: '' };
  const br = { cache: 0, dict: 0, dictNull: 0, official: 0, short: 0, mt: 0 };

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

  // 批量机翻：一次消息带多段文本，后台一次 HTTP 取回（微软接口原生支持数组）
  function apiTranslateMany(texts, provider) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({
          __poewa: 'mtapi',
          provider: provider || mtProvider,
          texts: texts,
          target: LANG_TARGET[termsLang] || 'zh-Hans',
        }, (r) => {
          const err = chrome.runtime.lastError;
          if (err) return reject(new Error(err.message));
          if (!r) return reject(new Error('no-response'));
          if (!r.ok) return reject(new Error(r.error || 'api'));
          resolve(Array.isArray(r.texts) ? r.texts : []);
        });
      } catch (e) { reject(e); }
    });
  }

  function mtTranslateMany(texts) {
    mtStat.calls += texts.length;
    return apiTranslateMany(texts).catch((e) => {
      if (mtProvider !== 'microsoft') {
        if (!apiFailLogged) {
          apiFailLogged = true;
          log('翻译服务失败，回退 Microsoft：', e && e.message);
          setBar('翻译服务不可用，已回退 Microsoft');
        }
        return apiTranslateMany(texts, 'microsoft');
      }
      throw e;
    }).then((arr) => {
      for (const v of arr) {
        if (v && String(v).trim()) mtStat.ok++;
        else { mtStat.empty++; if (!mtStat.sample) mtStat.sample = textSafe(v); }
      }
      return arr;
    }, (e) => {
      mtStat.fail += texts.length;
      if (!mtStat.err) mtStat.err = String((e && e.message) || e);
      throw e;
    });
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

  // 本地层（缓存 → 词表 → 术语）：同步返回，未命中返回 null 交给批量机翻。
  // 只做本地判定，不再逐条等待网络，避免每个节点一次请求往返。
  function translateLocal(text) {
    const cached = cacheGet(text);
    if (cached) { br.cache++; return cached; }

    // 站点自带中文：按目标语言做本地繁简互转（EN 档由 runPass 提前返回，不会到这里）
    if (CN_RE.test(text)) {
      if (!zhMaps) { loadZhMaps().catch(() => {}); return { out: null }; }
      const conv = zhConvert(text, mtCode());
      if (conv && conv !== text) { br.dict++; return { out: conv }; }
      return { out: text };            // 已是目标语言 / 繁简同形：写回原样并记 origs，避免反复处理
    }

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

    // 官方语言包模板（GGG en/zh-TW|zh-CN 配对 + stat-aliases 别名）：命中即精确译文，不动机翻
    try {
      const o = offTranslate(text, bodyTermCode() === 'tc' ? 'tc' : 'sc');
      if (o && o !== text) { br.official++; return { out: o, official: true }; }
    } catch (_) {}

    // CoE 繁体模式：站点本身已是繁体，且繁体语言包需手势下载，不再机翻，保持纯繁体页面
    if (IS_COE && termsLang === 'tc') { br.short++; return { out: null }; }

    // Craft of Exile 的 UI 大量为单词标签（Basics/Calculator 等），允许单词机翻
    const singleOk = (IS_COE || IS_FB || IS_WIKI) && /^[A-Za-z][A-Za-z'’\-]{3,}[.!?:]?$/.test(text.trim());
    if (words < 2 && !singleOk) { br.short++; return { out: null }; }
    return null;   // 需机翻
  }

  // 站点原版档（poe.ninja 繁中站）的补译：只处理残留英文，优先官方模板/术语，长句才机翻。
  // 返回 { out } 表示完成（含 {out:null} 保持原文）；返回 null 表示交给机翻。
  function translateResidual(text) {
    try {
      const o = offTranslate(text, 'tc');
      if (o && o !== text) { br.official++; return { out: o, official: true }; }
    } catch (_) {}
    try {
      const tv = termMap && termMap[text.trim().toLowerCase()];
      const tr = tv && tv.tc;
      if (tr && tr !== text) { br.dict++; return { out: tr }; }
    } catch (_) {}
    // 短词 / 全大写的专有名词串（build 标题、商家名）原样保留，避免机翻乱造
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 3 || !/(^|\s)[a-z][a-z'’,.\-]*/.test(text)) { br.short++; return { out: null }; }
    return null;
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

  // force=true：把「已译节点」也纳入（语言切换时按原始英文重跑，无需先把页面还原成英文）
  function collectUnits(root, force) {
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      // 先做便宜的文本判定，closest 放到最后（每节点一次祖先查询，代价最高）
      const txt = node.nodeValue;
      if (!txt) continue;
      const known = origs.get(node);                       // 已译节点：以其原始英文判定
      const src = force && known != null ? known : txt;
      const t = src.trim();
      if (!t || t.length < 2) continue;
      // 站点自带中文（poe.ninja 切繁中）：原文就是中文，走本地繁简互转；
      // 判断必须放在「无英文则跳过」之前，否则切换时 force 重跑会被这条规则挡掉
      if (CN_RE.test(t)) {
        if (termsLang === 'en') continue;
        if (!force && known != null) continue;   // 增量模式：已处理过就不再动
        if (shouldSkip(node)) continue;
        out.push(node);
        continue;
      }
      if (!/[A-Za-z]{2}/.test(t)) continue;                 // 无英文
      if (!force && known != null) continue;                // 非全量：跳过已处理
      if (shouldSkip(node)) continue;
      out.push(node);
    }
    return out;
  }

  function writeNode(node, raw, out) {
    const lead = (raw.match(/^\s*/) || [''])[0];
    const tail = (raw.match(/\s*$/) || [''])[0];
    if (!origs.has(node)) origs.set(node, raw);
    node.nodeValue = lead + out + tail;
    touched.add(node);
  }

  // ---------------- 批量机翻 ----------------
  const MT_BATCH = 40;      // 单次请求最多文本条数
  const MT_CHARS = 3000;    // 单次请求字符上限
  const MT_CONC = 8;        // 并发请求数

  // 一批文本 → 译文数组；整批失败时逐条重试，避免一条坏数据拖垮整批
  async function translateBatch(bodies) {
    let err = null;
    try {
      const arr = await withTimeout(mtTranslateMany(bodies), 25000, 'mt-batch');
      if (arr.length === bodies.length) return arr;
      err = new Error('batch-shape');
    } catch (e) { err = e; }
    // 整批失败：逐条并发（限 4 路）重试，避免一条坏数据拖垮整批，也避免瞬时压力
    const out = new Array(bodies.length);
    let i = 0;
    async function worker() {
      while (i < bodies.length) {
        const k = i++;
        try {
          out[k] = await withTimeout(mtTranslate(bodies[k]), 20000, 'mt');
        } catch (_) { out[k] = ''; }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, bodies.length) }, worker));
    if (!out.some(Boolean) && !mtFailLogged) {
      mtFailLogged = true;
      log('机翻失败', err && err.message);
      setBar('机翻不可用');
    }
    return out;
  }

  // 按「条数 + 字符」双上限组批，批次级并发请求，最后统一回填节点
  async function runMTJobs(jobs, bodies) {
    // 本批结果的目标语言快照：请求在途期间用户可能切换语言，
    // 落盘和回填都必须按「发起时的语言」，否则简体结果会写进 zht 槽位并被下一轮直接命中
    const code = mtCode();
    // 1) 二次命中译文缓存（内存/localStorage）→ 不再请求
    const resolved = new Map();     // 原文 -> { out, mt }
    const queue = [];
    for (const t of bodies.keys()) {
      const c = cacheGet(t, code);
      if (c) resolved.set(t, c);
      else queue.push(t);
    }
    // 2) 组批
    const batches = [];
    let cur = [], chars = 0;
    for (const t of queue) {
      const len = Math.min(t.length, MAX_UNIT) + 8;
      if (cur.length && (cur.length >= MT_BATCH || chars + len > MT_CHARS)) {
        batches.push(cur); cur = []; chars = 0;
      }
      cur.push(t);
      chars += len;
    }
    if (cur.length) batches.push(cur);
    // 3) 并发翻译各批
    async function worker() {
      while (batches.length) {
        const batch = batches.shift();
        const arr = await translateBatch(batch.map((t) => bodies.get(t).text.slice(0, MAX_UNIT)));
        for (let i = 0; i < batch.length; i++) {
          const t = batch[i];
          const raw = arr[i];
          if (!raw) continue;
          const p = bodies.get(t);
          const restored = restoreTerms(raw, p.list, code);
          if (!restored || restored === t) continue;
          const mt = { body: raw, list: p.list };
          cacheSet(t, restored, mt, code);   // 按发起请求时的语言落盘
          resolved.set(t, { out: restored, mt: mt });
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(MT_CONC, batches.length) }, worker));
    // 4) 回填节点：期间切换过语言就放弃回填（结果已按旧语言入缓存，
    //    切换触发的整页重跑会用新语言重新处理，避免把旧语言译文刷上屏）
    if (code !== mtCode()) return 0;
    let done = 0;
    for (const j of jobs) {
      if (!j.node.isConnected || !lang) break;
      const r = resolved.get(j.t);
      if (!r || !r.out) continue;
      let val = r.out;
      if (r.mt) {
        mtMeta.set(j.node, r.mt);
        val = restoreTerms(r.mt.body, r.mt.list, bodyTermCode());   // 正文术语跟随当前语言
      }
      writeNode(j.node, j.raw, val);
      done++;
    }
    return done;
  }

  // 站点原版档里「仍需补译残留英文」的场景：poe.ninja 繁中站（/zh-tw/）。
  // 站点自己已把大部分界面译成繁体，但 GGG 官方繁体缺失的词条仍显示英文，
  // 这一档只补这些英文，不碰中文节点（避免与站点译文打架）。
  // 只认 /zh-tw 前缀：英文站（无前缀）保持「显示网站原版」，不做整页机翻。
  function residualMode() {
    return bodyOriginal && IS_NINJA && termsLang === 'tc' && /^\/zh-tw(\/|$)/.test(location.pathname);
  }

  async function runPass(root, force) {
    const residual = residualMode();
    if (!lang || (bodyOriginal && !residual)) return;  // EN 档：显示原版，不翻译
    if (busy) {                          // 进行中：把根节点排到本轮之后
      // 语言切换要求「整页按新语言重跑」：本轮结束前必须记住这个意图，
      // 否则只把 body 塞进 extraRoots，后续 flushRoots 不带 force → 已译节点全被跳过 → 表现为切换无效
      if (force) pendingFull = true;
      else (Array.isArray(root) ? root : [root || document.body]).forEach((r) => extraRoots.add(r));
      return;
    }
    busy = true;
    const t0 = Date.now();
    try {
      await loadTerms();
      try { await loadDict('sc'); } catch (e) { log('dict sc 失败', e && e.message); }
      await loadZhMaps().catch(() => {});   // 繁简字表（站点自带中文时用于本地转换）
      loadDict('tc').catch(() => {});   // 后台预加载繁体词表，供即时切换
      if (residual || termsLang === 'tc') await loadOfficial('tc').catch(() => {});
      else await loadOfficial('sc').catch(() => {});
      const dn = decorateItems();
      if (dn) log('items renamed', dn);

      // 支持单根节点 / 多个增量根节点；重叠子树按节点去重
      const nodes = [];
      const seen = new Set();
      const roots = Array.isArray(root) ? root : [root || document.body];
      for (const r of roots) {
        if (!r) continue;
        for (const nd of collectUnits(r, force)) {
          if (seen.has(nd)) continue;
          seen.add(nd);
          nodes.push(nd);
        }
      }
      const total = nodes.length;
      let done = 0;
      const jobs = [];              // 待机翻节点
      const bodies = new Map();     // 原文 -> { text(含占位符), list }（相同原文只翻一次）
      // 阶段一：本地层同步上屏（缓存/词表/术语），立刻可见
      for (const node of nodes) {
        if (!node.isConnected || !lang) break;
        const raw = (force && origs.get(node)) || node.nodeValue;
        const t = raw.trim();
        if (!t) continue;
        let r = null;
        try { r = residual ? translateResidual(t) : translateLocal(t); } catch (_) {}
        if (!r) {                   // 本地未命中 → 收集，稍后批量机翻
          bodies.set(t, protectTerms(t));
          jobs.push({ node: node, raw: raw, t: t });
          br.mt++;
          continue;
        }
        let out = r.out;
        if (!out) continue;         // { out:null }：保持原文
        if (r.mt) {
          mtMeta.set(node, r.mt);
          out = restoreTerms(r.mt.body, r.mt.list, bodyTermCode());   // 正文术语跟随当前语言
        } else if (r.dict) viaDict.add(node);
        else if (r.official) offi.add(node);
        writeNode(node, raw, out);
        done++;
      }
      // 阶段二：去重 + 分批机翻，一次请求翻多条
      if (jobs.length) done += await runMTJobs(jobs, bodies);
      if (total) log('translated', done, '/', total, 'lang=' + lang, 'mt=' + jobs.length, (Date.now() - t0) + 'ms');
    } catch (e) {
      log('pass error', e && e.message);
    } finally {
      busy = false;
      log('branch', JSON.stringify(br), 'mt', JSON.stringify(mtStat));
      if (pendingFull) {                 // 语言切换被本轮挡住：补一次整页重跑
        pendingFull = false;
        extraRoots.clear();
        setTimeout(() => runPass(document.body, true), 0);
      } else if (extraRoots.size) setTimeout(flushRoots, 0);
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
  // 增量：只翻新增子树（虚拟列表滚动/React 局部更新），不再每次全量重扫 body
  function armObserver() {
    if (observer) return;
    observer = new MutationObserver((records) => {
      if (!lang || (bodyOriginal && !residualMode())) return;
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (!n) continue;
          if (n.nodeType === 1) extraRoots.add(n);
          else if (n.nodeType === 3) extraRoots.add(n.parentElement || document.body);
        }
      }
      if (!extraRoots.size) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(flushRoots, 250);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function flushRoots() {
    if (!lang || (bodyOriginal && !residualMode())) { extraRoots.clear(); return; }
    if (!extraRoots.size) return;
    const roots = [];
    extraRoots.forEach((n) => { if (n && n.isConnected) roots.push(n); });
    extraRoots.clear();
    if (!roots.length) return;
    runPass(roots);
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
      display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'stretch',
      padding: '5px 3px', borderRadius: '8px', width: '30px', boxSizing: 'border-box',
      background: 'rgba(18,18,24,.88)', color: '#e8e8f0',
      font: '11px/1.4 system-ui,sans-serif', boxShadow: '0 4px 16px rgba(0,0,0,.35)',
      userSelect: 'none',
    });
    const label = document.createElement('span');
    label.textContent = 'POE';
    label.title = 'Poe Toolkit · 流放之路工具箱';
    label.style.cssText = 'font-weight:700;color:#d9a35f;font-size:8.5px;line-height:1.2;text-align:center;letter-spacing:-.3px;margin-bottom:1px';
    bar.appendChild(label);
    ['en', 'tc', 'sc'].forEach((mode) => {
      const b = document.createElement('span');
      b.textContent = TERM_LABEL[mode];
      b.style.cssText = 'padding:2px 0;border-radius:5px;cursor:pointer;font-size:10px;text-align:center;border:1px solid transparent;transition:all .15s';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        // Craft of Exile：切站点语言（站点服务端本地化），不是插件机翻
        if (IS_COE) switchCoeLang(mode);
        // poe.ninja：EN/繁 点击的是「切换网站自身语言版本」，简档才是插件翻译
        else if (IS_NINJA && mode !== 'sc') switchSite(mode);
        else setTerms(mode);
      });
      bar.appendChild(b);
      barBtns[mode] = b;
    });
    barInfo = document.createElement('span');
    barInfo.style.cssText = 'opacity:.7;font-size:8px;text-align:center;line-height:1.2;overflow-wrap:anywhere';
    bar.appendChild(barInfo);
    document.documentElement.appendChild(bar);
    loadBarPos();
    bindBarDrag(bar, label);
    updateBar();
  }

  // poe.ninja 的语言版本由路径前缀决定：/zh-tw/ 繁体站、无前缀为英文站。
  // 点 EN/繁 直接切到对应语言版本站点（站点自身译文，非插件翻译），并记下档位，
  // 这样整页加载后仍是「原版」而不是被插件再翻一遍。
  // 关键：必须等档位写入 storage 再跳转，否则新页面读到的还是旧档位（=简），会整页重翻一遍，
  // 表现就是「简→EN/繁 有延迟」。
  function saveSettingsAsync(v) {
    return new Promise((resolve) => {
      try {
        if (!store) { localStorage.setItem('poewa_guide', JSON.stringify(v)); resolve(); return; }
        store.get(['poewaGuide', 'poeWaGuide'], (r) => {
          const cur = (r && (r.poewaGuide || r.poeWaGuide)) || {};
          try { store.set({ poewaGuide: Object.assign({}, cur, { sites: sites }, v) }, () => resolve()); }
          catch (_) { resolve(); }
        });
      } catch (_) { resolve(); }
    });
  }

  // 站点若自带指向目标语言版本的链接（astro 站内路由 = 无整页刷新），优先点它
  function findLangLink(target) {
    try {
      const as = document.querySelectorAll('a[href]');
      for (const a of as) {
        const u = new URL(a.getAttribute('href'), location.href);
        if (u.origin === location.origin && (u.pathname + u.search) === target) return a;
      }
    } catch (_) {}
    return null;
  }

  async function switchSite(mode) {
    const bare = location.pathname.replace(/^\/(zh-tw|zh-cn)(?=\/|$)/, '') || '/';
    const target = (mode === 'tc' ? '/zh-tw' : '') + bare + location.search + location.hash;
    setBar('切换中…');
    await saveSettingsAsync({ termsLang: mode });     // 先落盘，避免新页面按旧档位重翻
    if (window.__poewaNoNav) { window.__lastNav = target; return; }   // 测试钩子
    const link = findLangLink(target);
    if (link) { link.click(); return; }               // 站点自带路由，最快
    location.href = target;
  }

  // 预取另一语言版本：点 EN/繁 时 HTML 已在缓存里，把整页加载的等待压到最低
  function prefetchAltLang() {
    if (!IS_NINJA) return;
    const has = /^\/(zh-tw|zh-cn)(?=\/|$)/.test(location.pathname);
    const bare = location.pathname.replace(/^\/(zh-tw|zh-cn)(?=\/|$)/, '') || '/';
    const alt = (has ? '' : '/zh-tw') + bare + location.search;
    try {
      const l = document.createElement('link');
      l.rel = 'prefetch';
      l.as = 'document';
      l.href = alt;
      document.head.appendChild(l);
    } catch (_) {}
  }

  // 启动时对齐 poe.ninja 站点语言版本（站点自带 /zh-tw 繁体、/zh-cn 简体、无前缀英文）。
  // 默认「繁體」进入英文 / 简中站时自动跳繁体站；默认「EN」进入繁 / 简中站时自动回英文站。
  // 默认「简」不切换站点，继续由插件把当前页翻成简体（与悬浮球「简」按钮语义一致）。
  const NINJA_ALIGN_KEY = 'poewa_ninja_align_target';
  function ninjaSiteLang() {
    if (/^\/zh-tw(\/|$)/.test(location.pathname)) return 'tc';
    if (/^\/zh-cn(\/|$)/.test(location.pathname)) return 'sc';
    return 'en';
  }
  function ninjaSiteTarget(mode) {
    const bare = location.pathname.replace(/^\/(zh-tw|zh-cn)(?=\/|$)/, '') || '/';
    return (mode === 'tc' ? '/zh-tw' : '') + bare + location.search + location.hash;
  }
  function autoAlignNinjaSiteOnBoot() {
    if (!IS_NINJA) return false;
    const want = termsLang === 'tc' || termsLang === 'en' ? termsLang : '';
    if (!want) return false;
    const cur = ninjaSiteLang();
    let ss = null;
    try { ss = window.sessionStorage; } catch (_) {}
    if (cur === want) {
      try { ss && ss.removeItem(NINJA_ALIGN_KEY); } catch (_) {}
      return false;
    }
    const target = ninjaSiteTarget(want);
    // 防止站点不接受目标语言而重定向回原 URL 时形成死循环：
    // 同一标签页对同一个目标 URL 只自动跳一次；站点语言已匹配时清除标记。
    try {
      if (ss && ss.getItem(NINJA_ALIGN_KEY) === target) return false;
      ss && ss.setItem(NINJA_ALIGN_KEY, target);
    } catch (_) {}
    log('site language', cur, '→', want, '(default)', target);
    if (window.__poewaNoNav) { window.__lastNav = target; return true; }
    try { location.replace(target); } catch (_) { location.href = target; }
    return true;
  }

  function updateBar() {
    const cur = termsLang;
    for (const k in barBtns) {
      const b = barBtns[k];
      const on = k === cur;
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
    if (!plainMode()) decorateItems();   // 按新语言重新装饰物品名

    const showOriginal = plainMode();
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

      if (offi.has(node)) {              // 官方模板：按新档位重算（EN 档回退原文，随后由整页重跑接管）
        let hit = null;
        if (termsLang !== 'en') {
          try { hit = offTranslate(t, termsLang === 'tc' ? 'tc' : 'sc'); } catch (_) {}
        }
        node.nodeValue = hit && hit !== t ? lead + hit + tail : raw;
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

  // 站点原版档：EN；以及 poe.ninja 的繁中档。
  // 忍者网自带多语言界面，英/繁两档一律显示网站原版（英文站为英文、繁中站为繁中），
  // 只有「简」档才由插件翻译，这样在英/繁网页之间切换都不会打架。
  function plainMode() { return termsLang === 'en' || (IS_NINJA && termsLang !== 'sc'); }

  // 语言切换：术语先就地换（毫秒级），再整页按原文重跑一遍。
  // 简/繁各有一份独立的译文缓存（键含 zhs/zht），来回切换时第二轮几乎全部命中，
  // 不再像旧版那样「先把整页还原成英文 → 清空缓存 → 重新机翻」而出现长时间闪烁/等待。
  function setTerms(mode, fromStorage) {
    if (!mode) return;
    // pobb.in：正文由官方词表引擎翻译，引擎只在启动时读一次语言（不支持热切换），
    // 所以换档 / 从设置面板改动后整页重载，让它按新语言重建译文。
    if (IS_POBB) {
      const changed = mode !== termsLang;
      termsLang = mode;
      if (!bar) buildBar();
      updateBar();
      setBar(mode === 'en' ? '重载为原版…' : '重载翻译…');
      (async () => {
        // 必须先落盘再重载：引擎在启动时读一次语言，写库未完成就刷新会白切一次
        try { if (changed) await saveSettingsAsync({ termsLang: mode }); } catch (_) {}
        try { await chrome.storage.local.set({ marketTranslationPobbin: true }); } catch (_) {}
        location.reload();
      })();
      return;
    }
    const changed = mode !== termsLang;
    termsLang = mode;
    if (changed && !fromStorage) saveSettings({ termsLang: mode });
    if (!lang) lang = 'sc';
    bodyOriginal = plainMode();
    log('switch', mode, 'changed=' + changed, 'plain=' + bodyOriginal, 'busy=' + busy);
    if (bodyOriginal) {
      applyTerms();                                  // 立即还原为站点原版
      setBar(IS_NINJA && mode !== 'en' ? '站点原版' : '原版英文');
      log('switch', mode, 'plain');
      if (residualMode()) runPass(document.body, true);   // 繁中档：只补译站点残留英文
      return;
    }
    applyTerms();                                    // 既有译文的术语立刻换成新语言
    setBar('已切换');
    runPass(document.body, true);                    // 全量重跑：已译节点按原文重算，缓存命中即秒回
  }

  // ---------------- ninja 筛选栏中文搜索（2026-12-11） ----------------
  // poe.ninja 构筑页左侧筛选栏按 React state 里的英文 data-filter-key 过滤，
  // 页面文字虽已汉化，输入中文仍然查不到任何行（过滤不读 DOM 文本）。
  // 对策：capture 级 input 监听 → 中文反查英文候选 → 原生 value setter 写入触发
  // React 过滤 → 面板出现可见行即命中 → 显示值还原为中文，下一次击键继续反查。
  let revIndex = null;              // 中文 -> [英文候选]（revScore 升序）
  let revBuilding = null;
  let searchSeq = 0;
  let searchInput = null;           // 当前被劫持的输入框（供「选中后清理」）

  function revScore(en) {
    // 越像普通名字（字母数字空格多、符号少）越小，优先尝试
    return en.replace(/[^a-z0-9 ]/gi, '').length * 2 + en.length;
  }

  function addRev(map, cn, en) {
    if (!cn || !en || !CN_RE.test(cn)) return;
    const k = String(cn).trim().replace(/\s+/g, ' ');
    const v = String(en).trim();
    if (!k || !v) return;
    const arr = map[k] || (map[k] = []);
    if (!arr.includes(v)) arr.push(v);
  }

  // 词典反查：给「尚未挂载到面板」的虚拟列表行兜底
  async function ensureRevIndex() {
    if (revIndex) return revIndex;
    if (revBuilding) return revBuilding;
    revBuilding = (async () => {
      const map = Object.create(null);
      try { await loadTerms(); } catch (_) {}
      if (termMap) {
        for (const k in termMap) {
          const t = termMap[k];
          if (!t) continue;
          addRev(map, t.sc, t.en || k);
          addRev(map, t.tc, t.en || k);
        }
      }
      for (const code of ['sc', 'tc']) {
        let d = null;
        try { d = await loadDict(code); } catch (_) {}
        if (!d) continue;
        for (const en in d) addRev(map, d[en], en);
      }
      for (const k in map) {
        const arr = map[k];
        if (arr.length > 1) arr.sort((a, b) => revScore(a) - revScore(b));
        if (arr.length > 8) arr.length = 8;
      }
      revIndex = map;
      log('ninja 反查索引', Object.keys(map).length, '条');
      return map;
    })();
    revBuilding.catch(() => { revBuilding = null; });
    return revBuilding;
  }

  function reverseLookup(q) {
    if (!revIndex || !q) return [];
    const key = q.trim().replace(/\s+/g, ' ');
    if (!key) return [];
    if (revIndex[key]) return revIndex[key].slice(0, 6);
    const out = [];
    const seen = new Set();
    for (const k in revIndex) {           // 前缀补全（打到一半）
      if (k.length > key.length && k.indexOf(key) === 0) {
        for (const en of revIndex[k]) if (!seen.has(en)) { seen.add(en); out.push(en); }
      }
    }
    out.sort((a, b) => revScore(a) - revScore(b));
    return out.slice(0, 6);
  }

  // 已挂载的筛选行自带英文原文（翻译前记在 origs 里），比词典反查更准：优先使用
  function domLookup(q) {
    const key = q.trim();
    const exact = [];
    const prefix = [];
    let n = 0;
    // 真实 poe.ninja 侧栏行没有 data-filter-key，退化为 list-item / li（限定在侧栏内）
    let rows = document.querySelectorAll('[data-filter-key]');
    if (!rows.length) {
      const pane = document.querySelector(FILTER_PANE_SEL);
      if (pane) rows = pane.querySelectorAll('[role="listitem"], li');
    }
    for (const row of rows) {
      if (n++ > 600) break;
      const label = (row.textContent || '').replace(/\s+/g, ' ').trim()
        .replace(/[\s(（]?\d[\d,.%]*[)）]?$/, '').trim();
      if (!label || !CN_RE.test(label)) continue;
      let bucket = label === key ? exact : (label.indexOf(key) === 0 ? prefix : null);
      if (!bucket) continue;
      let en = '';
      const w = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      let nd;
      while ((nd = w.nextNode())) {
        const o = origs.get(nd);
        if (o && /[A-Za-z]/.test(o)) { en = o.trim(); break; }
      }
      if (!en) {
        const k = row.getAttribute('data-filter-key') || '';
        if (/[A-Za-z]/.test(k)) en = k;
      }
      if (en) bucket.push(en);
    }
    return exact.concat(prefix);
  }

  function filterCandidates(q) {
    const out = [];
    const seen = new Set();
    const self = q.trim().toLowerCase();
    for (const en of domLookup(q).concat(reverseLookup(q))) {
      const k = en.toLowerCase();
      if (!k || k === self || seen.has(k)) continue;
      seen.add(k);
      out.push(en);
    }
    return out.slice(0, 6);
  }

  function setNativeValue(input, value) {
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (desc && desc.set) desc.set.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const FILTER_PANE_SEL = 'nav, aside, [class*="filter" i], [class*="sidebar" i]';

  function isFilterSearchBox(input) {
    if (!input || input.tagName !== 'INPUT') return false;
    const typ = String(input.getAttribute('type') || 'text').toLowerCase();
    if (typ !== 'text' && typ !== 'search') return false;
    const label = (input.getAttribute('placeholder') || '') + ' ' + (input.getAttribute('aria-label') || '');
    if (/search\s*filters?|筛选|篩選/i.test(label)) return true;
    const pane = input.closest(FILTER_PANE_SEL);
    return !!(pane && pane.querySelector('[data-filter-key]'));
  }

  // 真实 poe.ninja 侧栏行是 list-item + check-box（没有 data-filter-key），
  // 只认 data-filter-key 会把「已过滤出结果」误判成「无结果」，进而把输入框清空 → 表现为点不动。
  function rowsVisible(scope) {
    let rows = [];
    const sel = scope === document
      ? '[data-filter-key], [role="listitem"]'
      : '[data-filter-key], [role="listitem"], li';
    try { rows = scope.querySelectorAll(sel); } catch (_) { return false; }
    for (const el of rows) {
      if (el === scope || el === document.body) continue;
      if (el.offsetParent || el.getClientRects().length) return true;
    }
    return false;
  }

  // 站点（poe.ninja）的过滤读的是行内 DOM 文本，而这段文本已被我们译成中文：
  // 用英文候选过滤中文文本 → 0 行 → 用户看到「过滤一下就没了 / 点不了」。
  // 因此在写入或清空搜索框的瞬间把侧栏文本临时切回英文原文，
  // 让站点按英文过滤出正确结果，渲染完成后再恢复中文显示。
  function withEnglishRows(pane, fn) {
    const saved = [];
    try {
      if (pane) {
        const w = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
        let nd;
        while ((nd = w.nextNode())) {
          const o = origs.get(nd);
          if (o && o !== nd.nodeValue) { saved.push([nd, nd.nodeValue]); nd.nodeValue = o; }
        }
      }
    } catch (_) {}
    try { fn(); } finally {
      if (saved.length) {
        setTimeout(() => {
          for (const s of saved) {
            try { if (s[0].isConnected) s[0].nodeValue = s[1]; } catch (_) {}
          }
        }, 0);
      }
    }
  }

  function hijackSearch(input, typed) {
    // 侧栏容器拿不到时回退到 body：poe.ninja 的筛选栏不一定是 nav/aside，
    // 少了这个回退就还原不了行文本，站点按英文过滤中文文本 → 0 行 → 看起来「搜不到」
    const pane = input.closest(FILTER_PANE_SEL) || document.body;
    // 侧栏存在即用它做「是否有结果」的判定范围（不再要求必须有 data-filter-key）
    const scope = pane || document;
    const seq = ++searchSeq;
    input.__poewaSeq = seq;
    searchInput = input;
    const cands = filterCandidates(typed);
    log('中文反查', typed, '→', cands);
    if (!cands.length) return;
    const alive = () => seq === searchSeq && input.isConnected && input.__poewaSeq === seq;
    // 英文只写进 React state：写入后立即把显示值还原成用户输入的中文，
    // 否则下一次击键会拼到英文候选后面（"Rare Jewel有"）。React 延迟重渲染时再补几次。
    const showChinese = () => {
      try { if (alive() && input.value !== typed) input.value = typed; } catch (_) {}
    };
    let i = 0;
    (function next() {
      if (!alive()) return;
      if (i >= cands.length) {                 // 全部候选无结果 → 清空 state，面板恢复全量
        try { withEnglishRows(pane, () => setNativeValue(input, '')); } catch (_) {}
        input.__poewaState = '';
        showChinese();
        return;
      }
      const cand = cands[i++];
      input.__poewaState = cand;               // 记住 React 里当前的英文候选，点击行时用于对齐显示值
      // 切英文文本 → 写英文候选（站点按英文过滤出正确行）→ 恢复中文显示
      withEnglishRows(pane, () => setNativeValue(input, cand));
      showChinese();
      requestAnimationFrame(() => setTimeout(() => {
        if (!alive()) return;
        if (rowsVisible(scope)) {
          showChinese();
          setTimeout(showChinese, 120);
          setTimeout(showChinese, 400);
        } else {
          next();
        }
      }, 90));
    })();
  }

  function armNinjaSearch() {
    if (!IS_NINJA) return;
    document.addEventListener('input', (e) => {
      if (e.isTrusted === false || e.isComposing === true) return;  // 自派发/输入法拼写中不处理
      const t = e.target;
      const raw = t && typeof t.value === 'string' ? t.value : '';
      if (!raw) {
        // 清空输入框：作废进行中的候选链，避免旧中文值被还原回来；
        // React state 由站点自己的 onChange 按空值重置
        if (t && t.__poewaSeq) {
          t.__poewaSeq = 0;
          t.__poewaDone = '';
          t.__poewaState = '';
          searchSeq++;
        }
        return;
      }
      if (!CN_RE.test(raw) || !isFilterSearchBox(t)) return;
      // React 受控输入可能把英文候选写回框里，混在中文前面 → 去掉前导 ASCII 再反查
      const v = raw.replace(/^[\x20-\x7e]+/, '');
      if (!v) return;
      if (v !== raw) { try { t.value = v; } catch (_) {} }
      // 必须等本次可信 input 事件走完再改值：站点的 onChange 监听在冒泡阶段，
      // 若在捕获阶段同步还原中文，它读到的就是中文 → 又按中文过滤成零结果
      setTimeout(() => {
        try {
          const cur = String(t.value || '').replace(/^[\x20-\x7e]+/, '');
          if (!cur || !CN_RE.test(cur) || t.__poewaDone === cur) return;
          const go = () => {
            try {
              if (String(t.value || '').replace(/^[\x20-\x7e]+/, '') !== cur) return;
              t.__poewaDone = cur;
              hijackSearch(t, cur);
            } catch (_) {}
          };
          if (revIndex) go();
          else ensureRevIndex().then(go, () => {});
        } catch (_) {}
      }, 0);
    }, true);
    // 首次聚焦就预建反查索引（约 0.3s），避免第一次中文搜索时索引还没好
    document.addEventListener('focusin', (e) => {
      if (revIndex || revBuilding) return;
      try { if (isFilterSearchBox(e.target)) ensureRevIndex().catch(() => {}); } catch (_) {}
    }, true);

    // ---- 选中项收尾（修「搜到选项但点不了/点了没反应」）----
    // 原因：命中候选后 React state 是英文候选、框里显示的是中文，面板一直处于过滤态；
    // ① 用户点行时若我们还在延迟改写 value，React 重渲染会换掉目标元素 → click 落空；
    // ② 站点点击处理若读输入框内容，读到中文就匹配不到该项 → 选择失败；
    // ③ 选中后不清理，残留中文让 state 与 DOM 长期不一致，刚选的项又被过滤掉看不到。
    document.addEventListener('pointerdown', (e) => {
      const row = filterRowOf(e.target);
      if (!row) return;
      const input = searchInput;
      if (!input) return;
      searchSeq++;                                     // 作废候选链与所有延迟改写，保证点击期间 DOM 稳定
      input.__poewaSeq = 0;
      input.__poewaDone = '';
      // 把显示值同步回 React 里的英文候选（只改 DOM，不派发事件 → 不重渲染、不打断点击），
      // 让站点任何「读输入框内容」的选择逻辑都拿到英文
      try {
        const st = input.__poewaState || '';
        if (st && input.value !== st) setValueSilent(input, st);
      } catch (_) {}
      log('筛选行按下', rowAttr(row), 'state=' + (input.__poewaState || ''));
    }, true);

    document.addEventListener('click', (e) => {
      const row = filterRowOf(e.target);
      if (!row) return;
      const input = searchInput;
      if (!input || !input.isConnected) return;
      log('筛选行点击', rowAttr(row));
      setTimeout(() => {                               // 放到站点 handler 之后执行
        try {
          searchSeq++;
          input.__poewaSeq = 0;
          input.__poewaDone = '';
          if (input.value) {                         // 清 React state → 面板恢复全量，已选项可见
            const pane2 = input.closest(FILTER_PANE_SEL);
            withEnglishRows(pane2, () => setNativeValue(input, ''));
          }
          if (searchInput === input) searchInput = null;
        } catch (_) {}
      }, 0);
    }, true);
  }

  function rowAttr(row) {
    try {
      return 'key=' + (row.getAttribute('data-filter-key') || '')
        + ' tag=' + row.tagName
        + ' href=' + (row.getAttribute('href') || '');
    } catch (_) { return '?'; }
  }

  // 筛选行识别：优先 data-filter-key；poe2 构筑页部分行是链接/按钮，退化为「筛选面板内的可点行」
  function filterRowOf(el) {
    if (!el || !el.closest) return null;
    const byKey = el.closest('[data-filter-key]');
    if (byKey) return byKey;
    const pane = el.closest(FILTER_PANE_SEL);
    const ROW_SEL = 'a, button, li, label, [role="listitem"], [role="option"], [role="treeitem"]';
    if (pane) {
      const row = el.closest(ROW_SEL);
      return row && pane.contains(row) && row !== pane ? row : null;
    }
    // 容器不匹配 nav/aside 时：仅在「中文劫持刚写下英文候选」期间，
    // 把搜索框所在范围内的可点行认作筛选行（避免全站点击都被误判）
    if (searchInput && searchInput.__poewaState) {
      const host = searchInput.closest(FILTER_PANE_SEL) || document.body;
      const row = el.closest(ROW_SEL);
      return row && host.contains(row) && row !== host ? row : null;
    }
    return null;
  }

  // 只改 DOM 值、不派发事件（避免触发 React 重渲染打断点击）
  function setValueSilent(input, value) {
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (desc && desc.set) desc.set.call(input, value);
    else input.value = value;
  }

  // ---------------- 启动 ----------------
  // 弹窗/悬浮球切换术语语言 / 其他标签页同步
  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.__poewa !== 'setterms') return;
      if (msg.terms === 'sc' || msg.terms === 'tc' || msg.terms === 'en') {
        if (IS_COE) switchCoeLang(msg.terms); else setTerms(msg.terms);
      }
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
      if (termChanged) { setTerms(termsLang, true); return; }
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
    if (IS_POBB) {
      // pobb.in：装备/宝石/天赋/摘要交给 PoeXD 官方词表引擎（json/poe{1,2}/locales/* 的
      // 物品名、词缀行、天赋与统计标签，精度高于机翻），本脚本只补译它没管到的页面文案，
      // 并统一提供悬浮球三语与站点开关（POBB_OWNED 里已把这些区域整块跳过）。
      log('pobb 模式：装备/宝石/天赋由官方词表引擎翻译，本层只补页面文案');
    }
    if (IS_COE) {
      // 跟随站点自带语言选项（页面切换语言会整页刷新，重新执行 boot）
      termsLang = coeSiteLang();
    }
    // poe.ninja：不要停在英文站再等用户点「繁」。按已保存的默认档位自动对齐站点版本。
    if (autoAlignNinjaSiteOnBoot()) return;
    bodyOriginal = plainMode();          // EN 档 / ninja 繁档：显示站点原版
    lang = 'sc';
    buildBar(); updateBar();             // CoE 也有悬浮球：三档对应站点语言 cn/tw/us
    log('机翻服务:', mtProvider);
    // 先把持久层译文缓存预载进内存：翻页/刷新后直接命中，不再整页重新机翻
    await initCache().catch(() => {});
    // 预热术语与词表：与首屏渲染/astro 水合并行，避免首次 runPass 等 5MB 词表解析
    loadTerms().catch(() => {});
    loadDict('sc').catch(() => {});
    loadDict('tc').catch(() => {});
    if (IS_NINJA) {
      if (!bodyOriginal) armNinjaSearch();   // 仅简体档劫持中文搜索；原版档交给站点自身
      // ninja 是 astro-island 水合页：水合完成前不动 island 内节点。
      // 不再死等 3.5s——load 后等 DOM 连续 600ms 无新增（通常 1~1.5s）就开翻，
      // 3.5s 再兜底一次（幂等：已译节点与译文缓存会直接跳过）。
      const kick = () => runPass(document.body);
      const armQuiet = () => {
        let qt = null;
        const ob = new MutationObserver(() => {
          clearTimeout(qt);
          qt = setTimeout(done, 500);
        });
        const done = () => {
          try { ob.disconnect(); } catch (_) {}
          clearTimeout(qt);
          kick();
        };
        ob.observe(document.body, { childList: true, subtree: true });
        qt = setTimeout(done, 1200);   // 一直有变动也别拖太久
      };
      if (document.readyState === 'complete') setTimeout(armQuiet, 150);
      else window.addEventListener('load', () => setTimeout(armQuiet, 150), { once: true });
      setTimeout(kick, 3000);          // 兜底
    } else {
      runPass(document.body);
    }
    armObserver();
    setTimeout(prefetchAltLang, 2500);   // 静默预取另一语言版本，供 EN/繁 切换使用
    log('v' + BUILD + ' ready site=' + SITE + ' terms=' + termsLang + ' plain=' + bodyOriginal + ' mt=' + mtProvider);
  }

  let booted = false;
  function start() {
    if (booted) return;
    if (!document.body) return;
    booted = true;
    boot();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  }
  start();
  // 慢站兜底：body 出现前持续等待（document_start 注入 + 广告拖慢 load 的场景）
  const bootTimer = setInterval(() => {
    if (booted) { clearInterval(bootTimer); return; }
    start();
  }, 500);
})();
