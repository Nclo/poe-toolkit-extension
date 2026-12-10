// CustomZH 词缀高亮 MAIN world 钩子（自包含单文件）
// 市集筛选匹配渲染模块（filter-match-main + filter-highlight）
// 注意：Chrome 对 MAIN world content script 的组内多文件注入不保证顺序，
// 因此把原 lib/filter-highlight.js 的 helper 全部内联，消除跨文件全局依赖。
(function () {
  "use strict";

  if (globalThis.__customZhFilterHook) return;
  globalThis.__customZhFilterHook = true;

  // ---------- 内联 helper（原 lib/filter-highlight.js） ----------
  const MOD_FIELDS = {
    implicit: "implicitMods",
    explicit: "explicitMods",
    crafted: "craftedMods",
    enchant: "enchantMods",
    fractured: "fracturedMods",
    veiled: "veiledMods",
    scourge: "scourgeMods",
    utility: "utilityMods",
    crucible: "crucibleMods"
  };

  function collectFilterIds(searchState) {
    const ids = new Set();
    for (const group of searchState?.query?.stats || []) {
      if (group?.disabled) continue;
      for (const filter of group?.filters || []) {
        if (filter?.disabled || typeof filter.id !== "string" || !filter.id) continue;
        ids.add(filter.id);
      }
    }
    return ids;
  }

  function normalizeModDisplayText(value) {
    return String(value || "")
      .replace(/\]\s*\[/g, "] [")
      .replace(/\[([^\[\]|]+)\|([^\[\]]+)\]/g, "$2")
      .replace(/\[([^\[\]]+)\]/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }

  function modText(value) {
    if (typeof value === "string") return normalizeModDisplayText(value);
    if (!value || typeof value !== "object") return "";
    if (typeof value.description === "string") return normalizeModDisplayText(value.description);
    if (typeof value.text === "string") return normalizeModDisplayText(value.text);
    if (typeof value.name === "string") return normalizeModDisplayText(value.name);
    if (Array.isArray(value.mods)) {
      return normalizeModDisplayText(value.mods.map((mod) => modText(mod)).filter(Boolean).join(" "));
    }
    return "";
  }

  function normalizeStatHash(value) {
    if (typeof value !== "string") return "";
    return value.replace(/^stat\./, "");
  }

  function addIndexHash(byIndex, index, hash) {
    if (!Number.isInteger(index) || index < 0 || !hash) return;
    const ids = byIndex[index] || [];
    if (!ids.includes(hash)) ids.push(hash);
    byIndex[index] = ids;
  }

  function equipmentTier(value) {
    if (!value || typeof value !== "object" || !Array.isArray(value.mods)) return null;
    for (const mod of value.mods) {
      const match = String(mod?.tier || "").match(/^[PS](\d+)$/i);
      if (match) return Number(match[1]);
    }
    return null;
  }

  function collectMatchedMods(result, filterIds) {
    if (!result?.id || !result.item || !(filterIds?.size > 0)) return null;

    const categories = {};
    const texts = [];
    for (const [category, field] of Object.entries(MOD_FIELDS)) {
      const values = Array.isArray(result.item[field]) ? result.item[field] : [];
      const hashes = result.item.extended?.hashes?.[category];
      const indexes = new Set();
      const directIndexes = new Set();
      for (let index = 0; index < values.length; index += 1) {
        const hash = normalizeStatHash(values[index]?.hash);
        if (!hash) continue;
        directIndexes.add(index);
        if (filterIds.has(hash)) indexes.add(index);
      }

      for (const entry of Array.isArray(hashes) ? hashes : []) {
        const hash = normalizeStatHash(entry?.[0]);
        if (!hash || !filterIds.has(hash)) continue;
        for (const index of Array.isArray(entry[1]) ? entry[1] : []) {
          if (!Number.isInteger(index) || index < 0) continue;
          if (directIndexes.has(index)) continue;
          indexes.add(index);
        }
      }
      for (const index of indexes) {
        const text = modText(values[index]);
        if (text && !texts.includes(text)) texts.push(text);
      }
      if (indexes.size) categories[category] = [...indexes].sort((left, right) => left - right);
    }

    if (!Object.keys(categories).length) return null;
    return { id: String(result.id), categories, texts };
  }

  function collectResultMatches(data, filterIds) {
    if (!(filterIds?.size > 0) || !Array.isArray(data?.result)) return [];
    return data.result.map((result) => collectMatchedMods(result, filterIds)).filter(Boolean);
  }

  function collectResultModStats(data) {
    if (!Array.isArray(data?.result)) return [];
    return data.result.map((result) => {
      if (!result?.id || !result.item) return null;
      const categories = {};
      const tiers = {};
      const texts = {};
      for (const [category, field] of Object.entries(MOD_FIELDS)) {
        const values = Array.isArray(result.item[field]) ? result.item[field] : [];
        const hashes = result.item.extended?.hashes?.[category];
        const byIndex = {};
        const tiersByIndex = {};
        const textsByIndex = {};
        const directIndexes = new Set();
        for (let index = 0; index < values.length; index += 1) {
          const text = modText(values[index]);
          if (text) textsByIndex[index] = text;
          const hash = normalizeStatHash(values[index]?.hash);
          if (!hash) continue;
          directIndexes.add(index);
          addIndexHash(byIndex, index, hash);
          const tier = equipmentTier(values[index]);
          if (tier !== null) tiersByIndex[index] = tier;
        }

        for (const entry of Array.isArray(hashes) ? hashes : []) {
          const hash = normalizeStatHash(entry?.[0]);
          if (!hash) continue;
          for (const index of Array.isArray(entry[1]) ? entry[1] : []) {
            if (directIndexes.has(index)) continue;
            addIndexHash(byIndex, index, hash);
          }
        }
        if (Object.keys(byIndex).length) {
          categories[category] = byIndex;
          if (Object.keys(tiersByIndex).length) tiers[category] = tiersByIndex;
          if (Object.keys(textsByIndex).length) texts[category] = textsByIndex;
        }
      }
      if (!Object.keys(categories).length) return null;
      const output = { id: String(result.id), categories };
      if (Object.keys(tiers).length) output.tiers = tiers;
      if (Object.keys(texts).length) output.texts = texts;
      return output;
    }).filter(Boolean);
  }

  // ---------- 钩子逻辑（原 filter-match-main.js 主体） ----------
  console.log(`[CustomZH] MAIN 钩子已安装（拦截 /api/trade*/search POST 与 /fetch 响应）`);

  let filterIds = new Set();
  let lastResultData = null;
  const tradeModeDatasetKey = "poeTradeLiteTradeMode";

  function rememberTradeMode(searchState) {
    const option = searchState?.query?.status?.option || searchState?.exchange?.status?.option;
    if (!/^[a-z0-9_-]{1,40}$/i.test(String(option || ""))) return;
    document.documentElement.dataset[tradeModeDatasetKey] = String(option);
  }

  document.documentElement.dataset[tradeModeDatasetKey] = "securable";

  function parseUrl(rawUrl) {
    try {
      return new URL(String(rawUrl || ""), location.href);
    } catch {
      return null;
    }
  }

  function isSearchUrl(rawUrl) {
    const url = parseUrl(rawUrl);
    return Boolean(url && url.origin === location.origin && /\/api\/trade2?\/search(?:\/poe2)?\//.test(url.pathname));
  }

  function isFetchUrl(rawUrl) {
    const url = parseUrl(rawUrl);
    return Boolean(url && url.origin === location.origin && /\/api\/trade2?\/fetch\//.test(url.pathname));
  }

  function rememberSearchBody(rawUrl, method, body) {
    if (String(method || "").toUpperCase() !== "POST" || !isSearchUrl(rawUrl)) return;
    try {
      const searchState = typeof body === "string" ? JSON.parse(body) : null;
      filterIds = collectFilterIds(searchState);
      rememberTradeMode(searchState);
      console.log(`[CustomZH] 搜索 POST 捕获筛选词缀 ${filterIds.size} 个`);
    } catch {
      filterIds = new Set();
    }
  }

  function publishMatches(data, pageUrl = location.href) {
    lastResultData = data && typeof data === "object" ? data : null;
    const matches = collectResultMatches(data, filterIds);
    const modStats = collectResultModStats(data);
    console.log(`[CustomZH] 发布结果数据：matches=${matches.length} modStats=${modStats.length} filterIds=${filterIds.size} 结果条数=${Array.isArray(data?.result) ? data.result.length : "N/A"}`);
    window.postMessage({
      source: "poe-toolkit",
      type: "search-filter-matches",
      pageUrl,
      matches,
      modStats
    }, "*");
  }

  function runWhenIdle(callback, timeout = 500) {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(callback, { timeout });
    } else if (typeof setTimeout === "function") {
      setTimeout(callback, 0);
    } else {
      Promise.resolve().then(callback);
    }
  }

  function readFetchMatchesLater(response, pageUrl) {
    runWhenIdle(() => {
      response.json()
        .then((data) => publishMatches(data, pageUrl))
        .catch(() => publishMatches(null, pageUrl));
    });
  }

  const nativeFetch = window.fetch;
  window.fetch = async function (...args) {
    const input = args[0];
    const init = args[1] || {};
    const rawUrl = typeof input === "string" || input instanceof URL ? input : input?.url;
    const method = init.method || (typeof input === "object" && input?.method) || "GET";
    const pageUrl = location.href;
    rememberSearchBody(rawUrl, method, init.body);
    const response = await nativeFetch.apply(this, args);
    if (isSearchUrl(rawUrl || response.url)) {
      const clone = response.clone();
      clone.__poeTradeLiteSkipApiTranslation = true;
      clone.json().then(rememberTradeMode).catch(() => {});
    }
    if (isFetchUrl(rawUrl || response.url)) {
      const clone = response.clone();
      clone.__poeTradeLiteSkipApiTranslation = true;
      readFetchMatchesLater(clone, pageUrl);
    }
    return response;
  };

  const NativeXHR = window.XMLHttpRequest;
  if (NativeXHR?.prototype) {
    window.XMLHttpRequest = class PoeToolkitFilterXHR extends NativeXHR {
      open(method, url, ...args) {
        this.__ptlFilterMethod = method;
        this.__ptlFilterUrl = url;
        return super.open(method, url, ...args);
      }

      send(body) {
        this.__ptlFilterPageUrl = location.href;
        rememberSearchBody(this.__ptlFilterUrl, this.__ptlFilterMethod, body);
        if (isSearchUrl(this.__ptlFilterUrl)) {
          this.addEventListener("load", () => {
            try { rememberTradeMode(JSON.parse(this.responseText || "{}")); } catch {}
          });
        }
        if (isFetchUrl(this.__ptlFilterUrl)) {
          this.addEventListener("load", () => {
            try {
              publishMatches(JSON.parse(this.responseText || "{}"), this.__ptlFilterPageUrl);
            } catch {
              publishMatches(null, this.__ptlFilterPageUrl);
            }
          });
        }
        return super.send(body);
      }
    };
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.source !== "poe-toolkit" || event.data.type !== "filter-highlight-search-state") return;
    filterIds = collectFilterIds(event.data.searchState);
    if (lastResultData) publishMatches(lastResultData);
  });
})();
