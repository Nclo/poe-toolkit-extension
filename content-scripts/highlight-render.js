// CustomZH 词缀分档高亮渲染层（隔离世界）
// 词缀分档高亮渲染逻辑，适配 Poe Toolkit 市集定制版：
//  - 监听 MAIN world filter-match-main.js 的 search-filter-matches 消息
//  - 依据 data/mod-highlight-rules.js 分档规则对结果词缀数值着色（df1-3 绿系=接近顶档）
//  - 命中当前搜索筛选的词缀整行底色标记
//  - 结果行查询覆盖 open shadow root（Poe Toolkit 预览面板/钉选卡片在 shadow DOM 内）
//  - 规则模板简体→繁体预转换（Poe Toolkit 会把结果词缀翻成繁体显示）
//  - 可经扩展弹窗开关（chrome.storage.local customZhModHighlight，默认开）
(async () => {
  "use strict";

  const FH = globalThis.PoeToolkitFilterHighlight;
  const MN = globalThis.PoeToolkitModNumberHighlight;
  const modHighlightRules = globalThis.PoeToolkitModHighlightRules;
  if (!FH || !MN || !modHighlightRules) {
    console.warn(`[CustomZH] 词缀高亮依赖缺失，功能未加载`);
    return;
  }
  const { mergeResultEntries, normalizeModDisplayText } = FH;
  const {
    damageNumberColorKind,
    patchTier,
    resolveEquipmentTierKinds,
    resolveHighlightKinds,
    splitNumericSegments
  } = MN;

  // ---------- 设置开关 ----------
  let highlightEnabled = true;
  try {
    const st = await chrome.storage.local.get(`customZhModHighlight`);
    highlightEnabled = st.customZhModHighlight !== false;
  } catch (_) { /* 默认开启 */ }
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== `local` || !(`customZhModHighlight` in changes)) return;
      highlightEnabled = changes.customZhModHighlight.newValue !== false;
      if (!highlightEnabled) clearAllHighlights();
      else scheduleFilterHighlights(50);
    });
  } catch (_) {}

  // ---------- 规则模板 简→繁 预转换 ----------
  // Poe Toolkit 结果词缀显示繁体；规则模板 t 数组为简体/英文，需转换为繁体才能精确匹配
  let rulesReady = false;
  try {
    const r = await fetch(chrome.runtime.getURL(`content-scripts/s2t.json`));
    const S2T = await r.json();
    const PHRASES = S2T.phrases || {};
    const CHARS = S2T.chars || {};
    const PHRASE_KEYS = Object.keys(PHRASES).sort((a, b) => b.length - a.length);
    const HAS_CJK = /[\u4e00-\u9fff]/;
    const convert = (text) => {
      const src = String(text || ``);
      if (!HAS_CJK.test(src)) return src;
      let out = ``;
      let i = 0;
      while (i < src.length) {
        let hit = null;
        for (const p of PHRASE_KEYS) {
          if (src.startsWith(p, i)) { hit = PHRASES[p]; i += p.length; break; }
        }
        if (hit !== null) { out += hit; continue; }
        const ch = src[i];
        out += CHARS[ch] !== undefined ? CHARS[ch] : ch;
        i++;
      }
      return out;
    };
    for (const game of Object.values(modHighlightRules.games || {})) {
      for (const entry of Object.values(game || {})) {
        if (entry && Array.isArray(entry.t)) entry.t = entry.t.map(convert);
      }
    }
    console.log(`[CustomZH] 高亮规则模板已转换为繁体`);
  } catch (e) {
    console.warn(`[CustomZH] s2t 字表加载失败，规则模板按原文匹配`, e);
  }
  rulesReady = true;

  // ---------- 消息数据 ----------
  let filterHighlightMatches = [];
  let filterHighlightModStats = [];
  let filterHighlightTimer = null;
  let filterHighlightObserver = null;
  let filterHighlightStyleInjected = false;

  function parseTradeUrl(url = location.href) {
    let parsed;
    try { parsed = new URL(url); } catch (_) { return null; }
    const match = parsed.pathname.match(/\/(trade2?)\/(search|exchange)(?:\/poe2)?\/([^/]+)\/([^/]+)(?:\/live)?/);
    if (!match) return null;
    return {
      searchId: match[4],
      league: decodeURIComponent(match[3]),
      searchType: match[2],
      tradePath: match[1],
      game: match[1] === `trade2` || parsed.pathname.includes(`/poe2/`) ? `poe2` : `poe1`,
      isLive: parsed.pathname.endsWith(`/live`)
    };
  }

  function parseTradePage(url = location.href) {
    let parsed;
    try { parsed = new URL(url); } catch (_) { return null; }
    return { game: parsed.pathname.includes(`/trade2`) ? `poe2` : `poe1` };
  }

  function getSearchStateApiUrl(info) {
    const poe2Segment = info.tradePath === `trade2` ? `/poe2` : ``;
    const league = encodeURIComponent(info.league || ``);
    return `${location.origin}/api/${info.tradePath}/${info.searchType}${poe2Segment}/${league}/${info.searchId}`;
  }

  async function readSearchState(info) {
    const response = await fetch(getSearchStateApiUrl(info), {
      credentials: `include`,
      headers: { Accept: `application/json` }
    });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    const data = await response.json();
    const state = {};
    for (const key of [`query`, `sort`, `exchange`]) {
      if (data[key] !== undefined) state[key] = data[key];
    }
    if (!state.query && !state.exchange) throw new Error(`empty search state`);
    return state;
  }

  // ---------- DOM 查询（含 open shadow root） ----------
  function* walkRoots(root, depth = 0) {
    if (depth > 12) return;
    yield root;
    let elements;
    try { elements = root.querySelectorAll(`*`); } catch (_) { return; }
    for (const element of elements) {
      if (element.shadowRoot) yield* walkRoots(element.shadowRoot, depth + 1);
    }
  }

  function queryAllDeep(selector) {
    const out = [];
    for (const root of walkRoots(document)) {
      try {
        for (const element of root.querySelectorAll(selector)) out.push(element);
      } catch (_) {}
    }
    return out;
  }

  const ROW_SELECTOR = `.resultset .row[data-id], .results .row[data-id]`;

  const filterModSelectors = {
    implicit: [`.item-mod--implicit`, `.implicitMod`, `[class*='implicitMod']`, `[class*='implicit-mod']`],
    explicit: [`.item-mod--explicit`, `.explicitMod`, `[class*='explicitMod']`, `[class*='explicit-mod']`],
    crafted: [`.item-mod--crafted`, `.craftedMod`, `[class*='craftedMod']`, `[class*='crafted-mod']`],
    enchant: [`.item-mod--enchant`, `.enchantMod`, `[class*='enchantMod']`, `[class*='enchant-mod']`],
    fractured: [`.item-mod--fractured`, `.fracturedMod`, `[class*='fracturedMod']`, `[class*='fractured-mod']`],
    veiled: [`.item-mod--veiled`, `.veiledMod`, `[class*='veiledMod']`, `[class*='veiled-mod']`],
    scourge: [`.item-mod--scourge`, `.scourgeMod`, `[class*='scourgeMod']`, `[class*='scourge-mod']`],
    utility: [`.item-mod--utility`, `.utilityMod`, `[class*='utilityMod']`, `[class*='utility-mod']`],
    crucible: [`.item-mod--crucible`, `.crucibleMod`, `[class*='crucibleMod']`, `[class*='crucible-mod']`]
  };

  function injectFilterHighlightStyle() {
    if (filterHighlightStyleInjected || !document.head) return;
    const style = document.createElement(`style`);
    style.id = `ptl-filter-highlight-style`;
    style.textContent = [
      `.item-mod > .lc.l > .d,`,
      `.item-mod > .lc.r > .d {`,
      `  display: inline !important;`,
      `}`,
      `.ptl-search-filter-match {`,
      `  background: rgba(214, 167, 85, .18) !important;`,
      `}`,
      `.ptl-mod-number {`,
      `  font-weight: 700 !important;`,
      `}`,
      `.ptl-mod-number--rule-at1 {`,
      `  color: #ffd75f !important;`,
      `  text-shadow: 0 0 5px rgba(255, 215, 95, .3);`,
      `}`,
      `.ptl-mod-number--rule-at2 {`,
      `  color: #f2c45c !important;`,
      `  text-shadow: 0 0 5px rgba(242, 196, 92, .26);`,
      `}`,
      `.ptl-mod-number--rule-at3 {`,
      `  color: #e4b15c !important;`,
      `  text-shadow: 0 0 5px rgba(228, 177, 92, .22);`,
      `}`,
      `.ptl-mod-number--rule-at4 {`,
      `  color: #cf9d55 !important;`,
      `  text-shadow: 0 0 5px rgba(207, 157, 85, .2);`,
      `}`,
      `.ptl-mod-number--rule-df1 {`,
      `  color: #8fe37f !important;`,
      `  text-shadow: 0 0 5px rgba(143, 227, 127, .24);`,
      `}`,
      `.ptl-mod-number--rule-df2 {`,
      `  color: #74cb6c !important;`,
      `  text-shadow: 0 0 5px rgba(116, 203, 108, .22);`,
      `}`,
      `.ptl-mod-number--rule-df3 {`,
      `  color: #61b45c !important;`,
      `  text-shadow: 0 0 5px rgba(97, 180, 92, .2);`,
      `}`,
      `.ptl-mod-number--rule-da1,`,
      `.ptl-mod-number--rule-da2 {`,
      `  color: #ef8580 !important;`,
      `  text-shadow: 0 0 5px rgba(239, 133, 128, .22);`,
      `}`,
      `.ptl-mod-number--rule-luk1 {`,
      `  color: #d7c7a2 !important;`,
      `  text-shadow: 0 0 5px rgba(215, 199, 162, .22);`,
      `}`,
      `.ptl-mod-number--rule-luk2 {`,
      `  color: #b9aa88 !important;`,
      `  text-shadow: 0 0 5px rgba(185, 170, 136, .2);`,
      `}`,
      `.ptl-mod-number--rule-luk3 {`,
      `  color: #9e9278 !important;`,
      `  text-shadow: 0 0 5px rgba(158, 146, 120, .18);`,
      `}`,
      `.ptl-mod-number--rule-sp1 {`,
      `  color: #d2a7ff !important;`,
      `  text-shadow: 0 0 5px rgba(210, 167, 255, .22);`,
      `}`,
      `.ptl-mod-number--damage-fire {`,
      `  color: #f06b63 !important;`,
      `}`,
      `.ptl-mod-number--damage-cold {`,
      `  color: #70aff4 !important;`,
      `}`,
      `.ptl-mod-number--damage-lightning {`,
      `  color: #ffd75f !important;`,
      `}`,
      `.ptl-mod-number--damage-chaos {`,
      `  color: #c992e6 !important;`,
      `}`,
      `.ptl-mod-number--damage-physical {`,
      `  color: #e2e2e2 !important;`,
      `}`,
      `.ptl-mod-number--tier-1 {`,
      `  font-weight: 900 !important;`,
      `  text-shadow: 0 0 7px currentColor !important;`,
      `}`,
      `.ptl-mod-number--tier-2 {`,
      `  font-weight: 850 !important;`,
      `  text-shadow: 0 0 5px currentColor !important;`,
      `}`,
      `.ptl-mod-number--tier-3 {`,
      `  font-weight: 800 !important;`,
      `  text-shadow: 0 0 4px currentColor !important;`,
      `}`
    ].join(`\n`);
    document.head.appendChild(style);
    filterHighlightStyleInjected = true;
  }

  function clearFilterHighlights() {
    for (const element of queryAllDeep(`[data-ptl-filter-match='true']`)) {
      element.removeAttribute(`data-ptl-filter-match`);
      element.classList.remove(`ptl-search-filter-match`);
    }
  }

  function categoryModElements(row, category) {
    const selectors = filterModSelectors[category] || [];
    const elements = [];
    for (const selector of selectors) {
      for (const element of row.querySelectorAll(selector)) {
        if (!elements.includes(element)) elements.push(element);
      }
    }
    return elements;
  }

  function allModElements(row) {
    const elements = [];
    for (const element of row.querySelectorAll(`.item-mod`)) elements.push(element);
    for (const category of Object.keys(filterModSelectors)) {
      for (const element of categoryModElements(row, category)) {
        if (!elements.includes(element)) elements.push(element);
      }
    }
    return elements;
  }

  function clearModNumberHighlights() {
    const parents = new Set();
    for (const element of queryAllDeep(`[data-ptl-mod-number='true']`)) {
      const parent = element.parentNode;
      if (parent) parents.add(parent);
      element.replaceWith(document.createTextNode(element.textContent || ``));
    }
    for (const parent of parents) parent.normalize?.();
  }

  function clearAllHighlights() {
    clearFilterHighlights();
    clearResultModNumberHighlights();
  }

  function normalizedSourceModText(value) {
    return normalizeModDisplayText(value);
  }

  function currentModMainText(element) {
    const target = element?.querySelector?.(`.s`) || element;
    if (!target) return ``;
    let text = ``;
    for (const node of target.childNodes || []) {
      if (node.nodeType === Node.ELEMENT_NODE && node.dataset?.ptlSourceLine === `true`) continue;
      text += node.textContent || ``;
    }
    return text;
  }

  function patchHighlightText(element) {
    const statElement = element?.querySelector(`.s`);
    return normalizedSourceModText(currentModMainText(statElement || element));
  }

  function highlightModNumbersInText(element, highlightKinds, damageKind) {
    if (!element) return;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let numericIndex = 0;

    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent || parent.closest(`[data-ptl-mod-number='true']`)) continue;
      if (parent.closest(`[data-ptl-source-line='true']`)) continue;
      const inDetail = Boolean(parent.closest(`.lc .d`));
      const inStatText = Boolean(parent.closest(`.s`)) || parent === element;
      if (!inDetail && !inStatText) continue;
      const segments = splitNumericSegments(node.nodeValue || ``);
      if (segments.some((segment) => segment.numeric)) textNodes.push({ node, segments });
    }

    for (const { node, segments } of textNodes) {
      const fragment = document.createDocumentFragment();
      for (const segment of segments) {
        if (!segment.numeric || !highlightKinds[numericIndex]) {
          fragment.appendChild(document.createTextNode(segment.text));
          if (segment.numeric) numericIndex += 1;
          continue;
        }
        const span = document.createElement(`span`);
        const ruleKind = highlightKinds[numericIndex];
        const tier = patchTier(ruleKind);
        span.dataset.ptlModNumber = `true`;
        span.className = [
          `ptl-mod-number`,
          `ptl-mod-number--rule-${ruleKind}`,
          damageKind ? `ptl-mod-number--damage-${damageKind}` : ``,
          tier ? `ptl-mod-number--tier-${tier}` : ``
        ].filter(Boolean).join(` `);
        span.textContent = segment.text;
        fragment.appendChild(span);
        numericIndex += 1;
      }
      node.replaceWith(fragment);
    }
  }

  function highlightModNumbers(element, highlightKinds) {
    if (!element || element.dataset.ptlModNumbers === `true`) return;
    const statElements = [...element.querySelectorAll(`.s`)];
    if (!statElements.length) statElements.push(element);
    const damageKind = damageNumberColorKind(patchHighlightText(element));
    for (const statElement of statElements) highlightModNumbersInText(statElement, highlightKinds, damageKind);
    element.dataset.ptlModNumbers = `true`;
  }

  function clearResultModNumberHighlights() {
    clearModNumberHighlights();
    for (const element of queryAllDeep(`[data-ptl-mod-numbers='true']`)) {
      element.removeAttribute(`data-ptl-mod-numbers`);
    }
  }

  let warnedNoRows = false;
  let warnedNoMatch = false;

  function applyResultModNumberHighlights(rowById) {
    clearResultModNumberHighlights();
    const game = parseTradePage()?.game;
    if (!game || !modHighlightRules) return;

    if (filterHighlightModStats.length && !rowById.size && !warnedNoRows) {
      warnedNoRows = true;
      console.warn(`[CustomZH] 高亮：收到词缀数据但未找到结果行 DOM（${ROW_SELECTOR}，已含 shadow root），请截图控制台并反馈`);
    }

    for (const result of filterHighlightModStats) {
      const row = rowById.get(String(result.id));
      if (!row) continue;
      for (const [category, byIndex] of Object.entries(result.categories || {})) {
        const elements = categoryModElements(row, category);
        for (const [rawIndex, statIds] of Object.entries(byIndex || {})) {
          const element = elements[Number(rawIndex)];
          if (!element || !Array.isArray(statIds)) continue;
          const text = patchHighlightText(element);
          const directTier = result.tiers?.[category]?.[rawIndex];
          const tierKinds = resolveEquipmentTierKinds(modHighlightRules, game, statIds, text, directTier);
          const kinds = tierKinds ?? resolveHighlightKinds(modHighlightRules, game, statIds, text);
          if (Object.keys(kinds).length) highlightModNumbers(element, kinds);
          else if (!warnedNoMatch) {
            warnedNoMatch = true;
            console.debug(`[CustomZH] 高亮调试：词缀未命中规则`, { statIds, text, category });
          }
        }
      }
    }
  }

  function normalizedModText(value) {
    return String(value || ``).replace(/\s+/g, ` `).trim().toLowerCase();
  }

  function markFilterMatch(element) {
    if (!element) return;
    element.dataset.ptlFilterMatch = `true`;
    element.classList.add(`ptl-search-filter-match`);
  }

  let lastApplyLog = 0;
  function applyFilterHighlights() {
    filterHighlightObserver?.disconnect();
    try {
      clearFilterHighlights();
      if (!highlightEnabled || !rulesReady) return;

      const rows = queryAllDeep(ROW_SELECTOR);
      const rowById = new Map(rows.map((row) => [row.dataset.id, row]));
      applyResultModNumberHighlights(rowById);
      const now = Date.now();
      if (filterHighlightModStats.length && now - lastApplyLog > 1500) {
        lastApplyLog = now;
        const spans = queryAllDeep(`[data-ptl-mod-number='true']`).length;
        console.log(`[CustomZH] 应用高亮：结果行=${rows.length} modStats=${filterHighlightModStats.length} 已着色数值=${spans}`);
      }
      if (!filterHighlightMatches.length) return;

      for (const match of filterHighlightMatches) {
        const row = rowById.get(String(match.id));
        if (!row) continue;

        for (const [category, indexes] of Object.entries(match.categories || {})) {
          const elements = categoryModElements(row, category);
          for (const index of indexes) markFilterMatch(elements[index]);
        }

        const matchedTexts = new Set((match.texts || []).map(normalizedModText).filter(Boolean));
        if (matchedTexts.size) {
          for (const element of allModElements(row)) {
            if (matchedTexts.has(normalizedModText(element.textContent))) markFilterMatch(element);
          }
        }
      }
    } catch (error) {
      console.error(`[CustomZH] 词缀高亮执行异常`, error);
    } finally {
      observeFilterHighlightMutations();
    }
  }

  function scheduleFilterHighlights(delay = 100) {
    clearTimeout(filterHighlightTimer);
    filterHighlightTimer = setTimeout(() => {
      filterHighlightTimer = null;
      applyFilterHighlights();
    }, delay);
  }

  function mutationTouchesResults(mutation) {
    const target = mutation.target?.nodeType === Node.ELEMENT_NODE
      ? mutation.target
      : mutation.target?.parentElement;
    if (target?.closest?.(`.resultset, .results`)) return true;
    for (const node of [...mutation.addedNodes, ...mutation.removedNodes]) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.matches?.(`.resultset, .results, .row[data-id], .item-mod`) ||
        node.querySelector?.(`.resultset, .results, .row[data-id], .item-mod`)) return true;
    }
    return false;
  }

  function observeFilterHighlightMutations() {
    if (!filterHighlightObserver || !document.body) return;
    filterHighlightObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  function installFilterHighlightObserver() {
    if (filterHighlightObserver) return;
    filterHighlightObserver = new MutationObserver((mutations) => {
      if (!filterHighlightModStats.length || !mutations.some(mutationTouchesResults)) return;
      scheduleFilterHighlights(50);
    });
    observeFilterHighlightMutations();
  }

  function receiveFilterMatches(matches, modStats) {
    console.log(`[CustomZH] 收到词缀消息：matches=${Array.isArray(matches) ? matches.length : 0} modStats=${Array.isArray(modStats) ? modStats.length : 0}`);
    filterHighlightMatches = mergeResultEntries(filterHighlightMatches, Array.isArray(matches) ? matches : []);
    filterHighlightModStats = mergeResultEntries(filterHighlightModStats, modStats);
    injectFilterHighlightStyle();
    scheduleFilterHighlights(100);
    setTimeout(() => scheduleFilterHighlights(0), 500);
  }

  function installFilterHighlighting() {
    injectFilterHighlightStyle();
    installFilterHighlightObserver();
    window.addEventListener(`message`, (event) => {
      if (event.source !== window || event.data?.source !== `poe-toolkit` || event.data.type !== `search-filter-matches`) return;
      receiveFilterMatches(event.data.matches, event.data.modStats);
    });

    // 仅普通搜索 id（短哈希）回填状态；内联压缩查询（H4sI… 长串）无服务端状态，跳过以免 404
    const info = parseTradeUrl();
    if (info?.searchId && /^[A-Za-z0-9_-]{1,16}$/.test(info.searchId)) {
      setTimeout(() => {
        readSearchState(info)
          .then((searchState) => window.postMessage({
            source: `poe-toolkit`,
            type: `filter-highlight-search-state`,
            searchState
          }, `*`))
          .catch(() => {});
      }, 1200);
    }
  }

  installFilterHighlighting();
})();
