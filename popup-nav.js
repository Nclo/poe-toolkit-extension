/**
 * Poe Toolkit 弹窗导航（双列：PoE1 / PoE2，同类网站同行）
 * 数据源：sites-data.js（window.POEWA_SITES）
 */
(function () {
  'use strict';

  const SITES = window.POEWA_SITES || [];
  const byKey = {};
  SITES.forEach((s) => { if (s && s.key) byKey[s.key] = s; });

  let mode = 'tc';   // 当前语言档：sc | tc | en（默认繁體，用于站点自带语言版本的链接）

  // 行顺序、中文描述、英文名（同时决定两列的展示）
  const ROWS = [
    { key: 'trade-intl', d: '国际服市集', n: 'Trade' },
    { key: 'trade-cn', d: '国服市集', n: 'Trade-cn' },
    { key: 'poedb', d: '编年史', n: 'PoEDB' },
    { key: 'ninja', d: '忍者网', n: 'Ninja' },
    { key: 'mobalytics', d: '攻略站', n: 'Mobalytics' },
    { key: 'maxroll', d: '攻略站', n: 'Maxroll' },
    { key: 'craft', d: '做装模拟器', n: 'Craft of Exile' },
    { key: 'filterblade', d: '过滤器', n: 'FilterBlade' },
    { key: 'wiki', d: '维基百科', wiki: true },
    { key: 'pobb', d: 'Pob分享', n: 'Pobb' },
  ];

  function seasonInfo(row, season) {
    if (row.wiki) {
      return season === 1
        ? { site: byKey.poewiki, name: 'PoE Wiki' }
        : { site: byKey.poe2wiki, name: 'PoE2 Wiki' };
    }
    return { site: byKey[row.key], name: row.n };
  }

  function urlOf(site, season) {
    const info = site && site[season];
    if (!info) return '';
    if (info.langUrls && info.langUrls[mode]) return info.langUrls[mode];
    return info.url || '';
  }

  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./i, '').replace(/^beta\./i, '');
    } catch (_) {
      return url;
    }
  }

  function currentMode(cfg) {
    const v = cfg && cfg.termsLang;
    return v === 'sc' || v === 'en' ? v : 'tc';
  }

  function readConfig(cb) {
    try {
      chrome.storage.local.get({ poewaGuide: {} }, (v) => cb((v && v.poewaGuide) || {}));
    } catch (_) {
      cb({});
    }
  }

  function openUrl(url) {
    try { chrome.tabs.create({ url }); window.close(); }
    catch (_) { window.open(url, '_blank'); }
  }

  function buildCell(row, season) {
    const info = seasonInfo(row, season);
    if (!info.site) return null;
    const url = urlOf(info.site, season === 1 ? 'poe1' : 'poe2');
    if (!url) return null;

    const a = document.createElement('a');
    a.className = 'pn-cell';
    a.href = url;
    a.title = url;
    a.innerHTML = '<div class="pn-l1"><span class="pn-d"></span><span class="pn-n"></span></div><div class="pn-h"></div>';
    a.querySelector('.pn-d').textContent = row.d;
    a.querySelector('.pn-n').textContent = info.name || '';
    a.querySelector('.pn-h').textContent = hostOf(url);
    a.addEventListener('click', (e) => {
      e.preventDefault();
      openUrl(url);
    });
    return a;
  }

  function render() {
    const box = document.getElementById('pn-rows');
    if (!box) return;
    box.textContent = '';
    ROWS.forEach((row) => {
      const line = document.createElement('div');
      line.className = 'pn-row';
      [1, 2].forEach((season) => {
        const cell = buildCell(row, season);
        if (cell) line.appendChild(cell);
      });
      if (line.children.length) box.appendChild(line);
    });
  }

  function paintLang(m) {
    document.querySelectorAll('#pn-lang button').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-mode') === m);
    });
  }

  function bindLang() {
    document.querySelectorAll('#pn-lang button').forEach((b) => {
      b.addEventListener('click', () => {
        mode = b.getAttribute('data-mode') || 'sc';
        paintLang(mode);
        render();
        readConfig((cfg) => {
          cfg.termsLang = mode;
          try { chrome.storage.local.set({ poewaGuide: cfg }); } catch (_) {}
          try {
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
              if (tabs && tabs[0] && tabs[0].id) {
                chrome.tabs.sendMessage(tabs[0].id, { __poewa: 'setterms', terms: mode }, () => void chrome.runtime.lastError);
              }
            });
          } catch (_) {}
        });
      });
    });
  }

  function bindGear() {
    const g = document.getElementById('pn-gear');
    if (!g) return;
    g.addEventListener('click', () => {
      try { chrome.runtime.openOptionsPage(); }
      catch (_) { chrome.tabs.create({ url: 'options.html' }); }
    });
  }

  render();
  paintLang('tc');
  bindLang();
  bindGear();
  readConfig((cfg) => {
    mode = currentMode(cfg);
    paintLang(mode);
    render();
  });
})();
