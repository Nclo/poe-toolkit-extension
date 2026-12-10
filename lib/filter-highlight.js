(function (root) {
  "use strict";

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

  function mergeResultEntries(current, incoming, limit = 500) {
    const byId = new Map();
    for (const entry of [...(Array.isArray(current) ? current : []), ...(Array.isArray(incoming) ? incoming : [])]) {
      if (!entry?.id) continue;
      const id = String(entry.id);
      byId.delete(id);
      byId.set(id, entry);
    }
    const maxEntries = Number.isInteger(limit) && limit > 0 ? limit : 500;
    while (byId.size > maxEntries) byId.delete(byId.keys().next().value);
    return [...byId.values()];
  }

  root.PoeToolkitFilterHighlight = Object.freeze({
    collectFilterIds,
    collectMatchedMods,
    collectResultModStats,
    collectResultMatches,
    equipmentTier,
    mergeResultEntries,
    normalizeModDisplayText,
    modText
  });
})(globalThis);
