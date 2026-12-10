/**
 * Poe Toolkit 详细设置（左侧导航布局，改动即时自动保存）
 * 存储：chrome.storage.local.poewaGuide
 *   { lang:'sc'|'off', sites:{...}, order:[...], termsLang:'sc'|'tc'|'en', modules:{builds,economy} }
 */
(function () {
  'use strict';

  const ALL = window.POEWA_SITES || [];
  const SITES = ALL.filter((s) => s.guide).map((s) => ({
    key: s.siteKey, name: s.name, host: (s.poe1 || s.poe2).host, desc: s.desc, ac: s.ac, bg: s.bg,
  }));

  const DEFAULT_SITES = {
    ninja: true, mobalytics: true, maxroll: true, pobb: true,
    filterblade: true, craft: true, poewiki: true, poe2wiki: true,
  };

  const DEFAULTS = {
    lang: 'sc',
    sites: DEFAULT_SITES,
    termsLang: 'tc',
    mtProvider: 'microsoft',
    mtConfig: {
      deeplKey: '', deeplEndpoint: '',
      aiBase: 'https://api.openai.com/v1', aiKey: '', aiModel: '', aiPrompt: '',
      anthBase: 'https://api.anthropic.com/v1', anthKey: '', anthModel: '',
      customUrl: '', customMethod: 'POST',
      customHeaders: '{"Content-Type":"application/json"}',
      customBody: '{"text":"{{textJson}}","target":"{{target}}"}',
      customPath: 'data.translations.0.text',
    },
    modules: { builds: true, economy: true },
  };

  let state = JSON.parse(JSON.stringify(DEFAULTS));
  let saveTimer = null;

  function normalize(cfg) {
    const g = cfg || {};
    return {
      lang: g.lang === 'off' ? 'off' : 'sc',
      sites: Object.assign({}, DEFAULTS.sites, g.sites || {}),
      termsLang: g.termsLang === 'sc' || g.termsLang === 'en' ? g.termsLang : 'tc',
      mtProvider: /^(microsoft|google|tencent|yandex|volcengine|mymemory|deepl|ai|anthropic|custom)$/.test(g.mtProvider) ? g.mtProvider : 'microsoft',
      mtConfig: Object.assign({}, DEFAULTS.mtConfig, g.mtConfig || {}),
      modules: Object.assign({}, DEFAULTS.modules, g.modules || {}),
    };
  }

  function load() {
    return new Promise((resolve) => {
      try { chrome.storage.local.get(['poewaGuide', 'poeWaGuide'], (r) => resolve(normalize(r && (r.poewaGuide || r.poeWaGuide)))); }
      catch (_) { resolve(JSON.parse(JSON.stringify(DEFAULTS))); }
    });
  }

  function persist() {
    clearTimeout(saveTimer);
    // 立即写入，避免拖拽后马上打开弹窗读到旧顺序
    try { chrome.storage.local.set({ poewaGuide: state }); } catch (_) {}
    const t = document.getElementById('toast');
    if (t) {
      t.classList.add('show');
      clearTimeout(persist._t);
      persist._t = setTimeout(() => t.classList.remove('show'), 1200);
    }
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---------------- 左侧导航 ----------------
  function bindNav() {
    document.querySelectorAll('#nav button').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#nav button').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        const tab = b.getAttribute('data-tab');
        document.querySelectorAll('.panel').forEach((p) => p.classList.remove('on'));
        const panel = document.getElementById('tab-' + tab);
        if (panel) panel.classList.add('on');
      });
    });
  }

  // ---------------- 站点开关 ----------------
  function renderSites() {
    const box = document.getElementById('sites');
    box.innerHTML = '';
    SITES.forEach((s) => {
      const row = el('div', 'row');
      const fav = el('span', 'fav');
      fav.style.color = s.ac;
      fav.style.background = s.bg;
      fav.style.borderColor = s.ac;
      const letter = el('span', null, s.name[0].toUpperCase());
      fav.appendChild(letter);
      const img = new Image();
      img.src = 'https://' + s.host + '/favicon.ico';
      img.alt = '';
      img.style.display = 'none';
      img.onload = () => { letter.style.display = 'none'; img.style.display = 'block'; };
      img.onerror = () => img.remove();
      fav.appendChild(img);

      const body = el('div', 'body');
      body.appendChild(el('div', 'name', s.name + ' · ' + s.host));
      body.appendChild(el('div', 'sub', s.desc));

      const sw = el('label', 'sw');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = state.sites[s.key] !== false;
      cb.setAttribute('aria-label', s.name);
      cb.addEventListener('change', () => {
        state.sites[s.key] = cb.checked;
        updateSiteCount();
        persist();
      });
      sw.appendChild(cb);
      sw.appendChild(el('span'));

      row.appendChild(fav);
      row.appendChild(body);
      row.appendChild(sw);
      box.appendChild(row);
    });
    updateSiteCount();
  }

  function updateSiteCount() {
    const n = SITES.filter((s) => state.sites[s.key] !== false).length;
    const e = document.getElementById('siteCount');
    if (e) e.textContent = n + ' / ' + SITES.length;
  }

  // ---------------- 语言 / 显示模式 / 模块 ----------------
  function paintSeg(id, attr, value) {
    document.querySelectorAll('#' + id + ' button').forEach((b) => {
      b.classList.toggle('on', b.getAttribute(attr) === value);
    });
  }

  function bindDisplay() {
    paintSeg('termsSeg', 'data-terms', state.termsLang);

    document.querySelectorAll('#termsSeg button').forEach((b) => {
      b.addEventListener('click', () => {
        state.termsLang = b.getAttribute('data-terms');
        paintSeg('termsSeg', 'data-terms', state.termsLang);
        state.lang = 'sc';
        persist();
      });
    });

    const mb = document.getElementById('mod-builds');    const me = document.getElementById('mod-economy');
    if (mb) {
      mb.checked = state.modules.builds !== false;
      mb.addEventListener('change', () => { state.modules.builds = mb.checked; persist(); });
    }
    if (me) {
      me.checked = state.modules.economy !== false;
      me.addEventListener('change', () => { state.modules.economy = me.checked; persist(); });
    }
  }

  // ---------------- 翻译服务 ----------------
  const MT_FIELDS = {
    deepl: [
      { k: 'deeplKey', label: 'DeepL API Key（以 :fx 结尾为 Free 版）', type: 'password' },
      { k: 'deeplEndpoint', label: '自定义接口地址（留空自动选择）', type: 'text', ph: 'https://api-free.deepl.com/v2/translate' },
    ],
    ai: [
      { k: 'aiBase', label: 'API 地址（OpenAI 兼容）', type: 'text', ph: 'https://api.openai.com/v1' },
      { k: 'aiKey', label: 'API Key（本地服务可留空）', type: 'password' },
      { k: 'aiModel', label: '模型名', type: 'text', ph: 'deepseek-chat / glm-4-flash / gemini-3.5-flash-lite' },
      { k: 'aiPrompt', label: '翻译提示词（留空使用默认）', type: 'textarea' },
    ],
    anthropic: [
      { k: 'anthBase', label: 'API 地址', type: 'text', ph: 'https://api.anthropic.com/v1' },
      { k: 'anthKey', label: 'API Key', type: 'password' },
      { k: 'anthModel', label: '模型名', type: 'text', ph: 'claude-3-5-haiku-latest' },
    ],
    custom: [
      { k: 'customUrl', label: '请求地址（可用 {{text}} 等占位符）', type: 'text', ph: 'https://example.com/translate' },
      { k: 'customMethod', label: '请求方法', type: 'select', opts: [['POST', 'POST'], ['GET', 'GET']] },
      { k: 'customHeaders', label: '请求头（JSON）', type: 'textarea' },
      { k: 'customBody', label: '请求体模板（GET 可留空）', type: 'textarea' },
      { k: 'customPath', label: '响应字段路径', type: 'text', ph: 'data.translations.0.text' },
    ],
  };

  const AI_PRESETS = [
    { name: 'DeepSeek', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    { name: '智谱 GLM', base: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
    { name: '豆包 / 火山', base: 'https://ark.cn-beijing.volces.com/api/v3', model: '' },
    { name: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite' },
    { name: 'Index / 本地', base: 'http://127.0.0.1:8080/v1', model: '' },
  ];

  const FREE_NOTE = {
    microsoft: '免密钥，默认服务；支持简体 / 繁體输出。',
    google: '免密钥；部分网络环境不可用。',
    tencent: '免密钥；主要面向简体输出，繁體可能回落简体。',
    yandex: '免密钥；仅简体输出，繁體档建议改用 Microsoft / Google / 火山。',
    volcengine: '免密钥；支持简体 / 繁體输出。',
    mymemory: '免密钥；单次有字数限制，适合短句。',
  };

  function saveCfg() {
    try { chrome.storage.local.set({ poewaGuide: state }); } catch (_) {}
  }

  function addField(box, f) {
    const wrap = el('div', 'field');
    wrap.appendChild(el('label', null, f.label));
    let input;
    if (f.type === 'select') {
      input = document.createElement('select');
      (f.opts || []).forEach(([v, t]) => {
        const o = document.createElement('option');
        o.value = v; o.textContent = t;
        input.appendChild(o);
      });
    } else if (f.type === 'textarea') {
      input = document.createElement('textarea');
    } else {
      input = document.createElement('input');
      input.type = f.type;
      if (f.ph) input.placeholder = f.ph;
    }
    input.value = state.mtConfig[f.k] || '';
    const on = () => { state.mtConfig[f.k] = input.value; saveCfg(); };
    input.addEventListener('input', on);
    input.addEventListener('change', on);
    wrap.appendChild(input);
    box.appendChild(wrap);
  }

  function renderMtCfg() {
    const box = document.getElementById('mtCfg');
    const tip = document.getElementById('mtTip');
    if (!box) return;
    box.innerHTML = '';
    const p = state.mtProvider;
    if (tip) tip.style.display = p === 'custom' ? '' : 'none';

    const fields = MT_FIELDS[p];
    if (!fields) {
      box.appendChild(el('div', 'tip', FREE_NOTE[p] || ''));
      return;
    }

    const card = el('div', 'row');
    card.style.cssText = 'flex-direction:column;align-items:stretch;margin-top:10px';

    if (p === 'ai') {
      const head = el('div', 'field');
      head.appendChild(el('label', null, '快速填入服务地址'));
      const chips = el('div', 'chips');
      AI_PRESETS.forEach((pre) => {
        const c = el('span', 'chip', pre.name);
        c.addEventListener('click', () => {
          state.mtConfig.aiBase = pre.base;
          if (pre.model) state.mtConfig.aiModel = pre.model;
          saveCfg();
          renderMtCfg();
        });
        chips.appendChild(c);
      });
      head.appendChild(chips);
      card.appendChild(head);
    }

    fields.forEach((f) => addField(card, f));
    box.appendChild(card);
  }

  function bindTranslate() {
    const sel = document.getElementById('mtProvider');
    if (!sel) return;
    sel.value = state.mtProvider || 'microsoft';
    renderMtCfg();
    sel.addEventListener('change', () => {
      state.mtProvider = sel.value;
      saveCfg();
      renderMtCfg();
    });
  }

  // ---------------- 市集高亮开关（独立存储键，默认开启） ----------------
  function bindHighlight() {
    const cb = document.getElementById('cz-highlight-toggle');
    if (!cb) return;
    try {
      chrome.storage.local.get({ customZhModHighlight: true }, (r) => {
        cb.checked = !(r && r.customZhModHighlight === false);
      });
    } catch (_) { cb.checked = true; }
    cb.addEventListener('change', () => {
      try { chrome.storage.local.set({ customZhModHighlight: cb.checked }); } catch (_) {}
    });
  }

  // ---------------- 关于信息 ----------------
  function paintMeta() {
    const mf = chrome.runtime.getManifest();
    const v = 'v' + mf.version;
    document.getElementById('ver').textContent = v;
    document.getElementById('ver2').textContent = v;

    fetch(chrome.runtime.getURL('guide-translate/dict/meta.json'))
      .then((r) => r.json())
      .then((m) => {
        document.getElementById('termv').textContent = m.v || '-';
        document.getElementById('termn').textContent =
          (m.counts && m.counts.sc) ? m.counts.sc + ' 条（简） / ' + m.counts.tc + ' 条（繁）' : '-';
        document.getElementById('termd').textContent = m.builtAt ? new Date(m.builtAt).toLocaleDateString('zh-CN') : '-';
      })
      .catch(() => {});
  }

  // ---------------- 启动 ----------------
  load().then((s) => {
    state = s;
    bindNav();
    renderSites();
    bindDisplay();
    bindTranslate();
    bindHighlight();
    paintMeta();
  });
})();
