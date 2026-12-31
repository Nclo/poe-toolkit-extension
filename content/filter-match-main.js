// CustomZH 词缀高亮 MAIN world 钩子（自包含单文件）
// 市集筛选匹配渲染模块（filter-match-main + filter-highlight）
// 注意：Chrome 对 MAIN world content script 的组内多文件注入不保证顺序，
// 因此把原 lib/filter-highlight.js 的 helper 全部内联，消除跨文件全局依赖。
(function () {
  "use strict";

  if (globalThis.__customZhFilterHook) return;
  globalThis.__customZhFilterHook = true;

  // ---------- 内联 helper（由 _recon/sync-tutu-highlight.py 从 lib/filter-highlight.js 生成，勿手改） ----------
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

  function compactMagnitudeRange(value) {
    const minimum = Number(value?.min);
    const maximum = Number(value?.max);
    const hasMinimum = value?.min !== null && value?.min !== "" && Number.isFinite(minimum);
    const hasMaximum = value?.max !== null && value?.max !== "" && Number.isFinite(maximum);
    if (!hasMinimum && !hasMaximum) return "";
    const format = (number) => Number.isInteger(number) ? String(number) : String(Number(number.toFixed(4)));
    if (!hasMinimum) return `[≤${format(maximum)}]`;
    if (!hasMaximum) return `[≥${format(minimum)}]`;
    return minimum === maximum ? `[${format(minimum)}]` : `[${format(minimum)}–${format(maximum)}]`;
  }

  function compactModAffixes(value, statIds, extendedMods) {
    const ids = new Set(Array.isArray(statIds) ? statIds : []);
    const embedded = Array.isArray(value?.mods) ? value.mods : [];
    const fallback = (Array.isArray(extendedMods) ? extendedMods : []).filter((mod) => (
      (Array.isArray(mod?.magnitudes) ? mod.magnitudes : []).some((magnitude) => (
        ids.has(normalizeStatHash(magnitude?.hash))
      ))
    ));
    const affixes = embedded.length ? embedded : fallback;
    const output = [];
    for (const affix of affixes) {
      const tier = String(affix?.tier || "").toUpperCase();
      if (!/^[PS]\d+$/.test(tier) && tier !== "MUTATED") continue;
      const allMagnitudes = Array.isArray(affix?.magnitudes) ? affix.magnitudes : [];
      const matchingMagnitudes = allMagnitudes.filter((magnitude) => (
        ids.has(normalizeStatHash(magnitude?.hash))
      ));
      const relevantMagnitudes = matchingMagnitudes.length ? matchingMagnitudes : allMagnitudes;
      const ranges = relevantMagnitudes.map(compactMagnitudeRange).filter(Boolean);
      const range = [...new Set(ranges)].join(" / ");
      const compact = { tier };
      if (range) compact.range = range;
      if (!output.some((entry) => entry.tier === compact.tier && entry.range === compact.range)) output.push(compact);
    }
    return output;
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

  function modMagnitudeRanges(value, statIds, extendedMods, index = null) {
    const ids = new Set(Array.isArray(statIds) ? statIds : []);
    const embedded = Array.isArray(value?.mods) ? value.mods : [];
    const fallback = (Array.isArray(extendedMods) ? extendedMods : []).filter((mod) => (
      (Array.isArray(mod?.magnitudes) ? mod.magnitudes : []).some((magnitude) => (
        ids.has(normalizeStatHash(magnitude?.hash))
      ))
    ));
    let affixes = embedded.length ? embedded : fallback;
    if (!affixes.length && Number.isInteger(index) && extendedMods[index]) affixes = [extendedMods[index]];
    const ranges = [];
    for (const affix of affixes) {
      const tier = String(affix?.tier || "").toUpperCase();
      if (!/^[PS]\d+$/.test(tier) && tier !== "MUTATED") continue;
      const allMagnitudes = Array.isArray(affix?.magnitudes) ? affix.magnitudes : [];
      const matchingMagnitudes = allMagnitudes.filter((magnitude) => ids.has(normalizeStatHash(magnitude?.hash)));
      const relevantMagnitudes = matchingMagnitudes.length ? matchingMagnitudes : allMagnitudes;
      for (const magnitude of relevantMagnitudes) {
        const minimum = Number(magnitude?.min);
        const maximum = Number(magnitude?.max);
        const hasMinimum = magnitude?.min !== null && magnitude?.min !== "" && Number.isFinite(minimum);
        const hasMaximum = magnitude?.max !== null && magnitude?.max !== "" && Number.isFinite(maximum);
        if (!hasMinimum && !hasMaximum) continue;
        ranges.push([hasMinimum ? minimum : null, hasMaximum ? maximum : null]);
      }
    }
    return ranges;
  }

  function collectResultModStats(data) {
    if (!Array.isArray(data?.result)) return [];
    return data.result.map((result) => {
      if (!result?.id || !result.item) return null;
      const categories = {};
      const tiers = {};
      const texts = {};
      const ranges = {};
      for (const [category, field] of Object.entries(MOD_FIELDS)) {
        const values = Array.isArray(result.item[field]) ? result.item[field] : [];
        const hashes = result.item.extended?.hashes?.[category];
        const extendedMods = Array.isArray(result.item.extended?.mods?.[category])
          ? result.item.extended.mods[category]
          : [];
        const byIndex = {};
        const tiersByIndex = {};
        const textsByIndex = {};
        const rangesByIndex = {};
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
        // Third source, and the only one PoE2 actually sends: the stat hashes
        // live in extended.mods[category][i].magnitudes[].hash, never in
        // extended.hashes and never on the plain-string explicitMods entry.
        // Without this pass every PoE2 affix had no stat id, so categories came
        // back empty and both the tier colouring and the exclude buttons had
        // nothing to attach to - while the same rows still produced a snapshot,
        // which is why copy/favorite worked and only the affix tools vanished.
        //
        // Matching is by position because extended.mods mirrors the rendered
        // affix order. A magnitude is only attributed to index i when the two
        // line up, so a payload whose arrays differ in length degrades to "no
        // hash for the extra lines" instead of mislabelling an affix.
        if (!Object.keys(byIndex).length && extendedMods.length === values.length) {
          for (let index = 0; index < extendedMods.length; index += 1) {
            const magnitudes = Array.isArray(extendedMods[index]?.magnitudes)
              ? extendedMods[index].magnitudes
              : [];
            for (const magnitude of magnitudes) {
              const hash = normalizeStatHash(magnitude?.hash);
              if (hash) addIndexHash(byIndex, index, hash);
            }
            // extended.mods[i] is a single mod object ({tier:"P5", magnitudes}),
            // not the {mods:[...]} wrapper equipmentTier expects, so read the
            // tier straight off it.
            const tierMatch = String(extendedMods[index]?.tier || "").match(/^[PS](\d+)$/i);
            if (tierMatch) tiersByIndex[index] = Number(tierMatch[1]);
          }
        }
        for (const rawIndex of Object.keys(byIndex)) {
          const index = Number(rawIndex);
          const magnitudeRanges = modMagnitudeRanges(values[index], byIndex[rawIndex], extendedMods, index);
          if (magnitudeRanges.length) rangesByIndex[index] = magnitudeRanges;
        }
        if (Object.keys(byIndex).length) {
          categories[category] = byIndex;
          if (Object.keys(tiersByIndex).length) tiers[category] = tiersByIndex;
          if (Object.keys(textsByIndex).length) texts[category] = textsByIndex;
          if (Object.keys(rangesByIndex).length) ranges[category] = rangesByIndex;
        }
      }
      if (!Object.keys(categories).length) return null;
      const output = { id: String(result.id), categories };
      if (result.item.mirrored === true) output.mirrored = true;
      if (Object.keys(tiers).length) output.tiers = tiers;
      if (Object.keys(texts).length) output.texts = texts;
      if (Object.keys(ranges).length) output.ranges = ranges;
      return output;
    }).filter(Boolean);
  }

  function compactTextValues(values, limit = 40) {
    return (Array.isArray(values) ? values : []).slice(0, limit).map((value) => {
      if (Array.isArray(value)) return [normalizeModDisplayText(value[0]).slice(0, 500), Number(value[1]) || 0];
      return normalizeModDisplayText(value).slice(0, 500);
    });
  }

  function compactMercenaryText(value) {
    if (typeof value === "string") return value.slice(0, 240);
    if (!value || typeof value !== "object") return "";
    for (const field of ["displayName", "name", "skillName", "text", "description"]) {
      if (typeof value[field] === "string" && value[field].trim()) return value[field].slice(0, 240);
    }
    return "";
  }

  function compactMercenaryIcon(value) {
    if (!value || typeof value !== "object") return "";
    for (const field of ["icon", "image", "art", "artUrl", "iconUrl"]) {
      const candidate = String(value[field] || "").trim();
      if (/^https:\/\/[^\s]{1,1200}$/i.test(candidate)) return candidate;
    }
    return "";
  }

  function compactMercenaryTier(value) {
    const tier = Number(value?.tier);
    return Number.isInteger(tier) && tier > 0 && tier <= 99 ? tier : 0;
  }

  function withMercenaryTier(text, value) {
    const source = String(text || "").trim();
    const tier = compactMercenaryTier(value);
    if (!source || !tier || /\(\s*(?:Tier|等阶|等階|位阶|位階)\s*\d{1,2}\s*\)\s*$/i.test(source)) return source;
    return `${source} (Tier ${tier})`;
  }

  function compactMercenaryData(...sources) {
    const skills = [];
    const visited = new WeakSet();
    const genericNames = /^(?:grant(?:s|ed)?\s+skill|skills?|support(?:s)?|mercenary\s+skills?)$/i;
    const sourceText = (value) => {
      if (typeof value === "string") return compactMercenaryText(value);
      if (Array.isArray(value)) return value.map(sourceText).filter(Boolean).join(" ");
      if (!value || typeof value !== "object") return "";
      return withMercenaryTier(
        compactMercenaryText(value.displayName || value.name || value.skillName || value.skill || value.text),
        value
      );
    };
    const valuesText = (values) => (Array.isArray(values) ? values : [])
      .map((value) => Array.isArray(value) ? value[0] : value)
      .map(sourceText)
      .filter(Boolean);
    const supportEntries = (values) => (Array.isArray(values) ? values : [])
      .map((value) => Array.isArray(value) ? value[0] : value)
      .map((value) => ({ text: sourceText(value), icon: compactMercenaryIcon(value), hash: value?.hash }))
      .filter((value) => value.text);
    const append = (entry, hint = "") => {
      if (typeof entry === "string") {
        const text = compactMercenaryText(entry);
        if (text) skills.push({ displayName: text, supports: [] });
        return;
      }
      if (!entry || typeof entry !== "object") return;
      const directName = withMercenaryTier(
        compactMercenaryText(entry.displayName || entry.skillName || entry.skill || entry.typeLine || entry.name),
        entry
      );
      const values = valuesText(entry.values);
      let displayName = directName && !genericNames.test(directName) ? directName : "";
      const supportDetails = [];
      for (const field of ["supports", "supportSkills", "supportedSkills", "linkedSupports", "support"]) {
        const value = entry[field];
        if (Array.isArray(value)) {
          supportDetails.push(...supportEntries(value));
        } else if (value) {
          const text = sourceText(value);
          if (text) supportDetails.push({ text, icon: compactMercenaryIcon(value), hash: value?.hash });
        }
      }
      if (!displayName && values.length && !/support/i.test(hint)) displayName = values.shift();
      if (/support/i.test(hint)) supportDetails.push(...values.map((text) => ({ text, icon: "" })));
      else if (!displayName && values.length) displayName = values.shift();
      if (!displayName && !supportDetails.length) return;
      const normalizedSupports = [];
      const supportIcons = [];
      const supportHashes = [];
      const seenSupports = new Set();
      for (const support of supportDetails) {
        if (!support.text || seenSupports.has(support.text)) continue;
        seenSupports.add(support.text);
        normalizedSupports.push(support.text);
        supportIcons.push(support.icon || "");
        supportHashes.push(Number.isInteger(Number(support.hash)) ? Number(support.hash) : 0);
        if (normalizedSupports.length >= 40) break;
      }
      const skill = {
        displayName,
        icon: compactMercenaryIcon(entry),
        hash: Number.isInteger(Number(entry.hash)) ? Number(entry.hash) : 0,
        supports: normalizedSupports,
        supportIcons,
        supportHashes
      };
      const key = `${skill.displayName}\u0000${skill.supports.join("\u0001")}`;
      if (!skills.some((candidate) => `${candidate.displayName}\u0000${candidate.supports.join("\u0001")}` === key)) {
        skills.push(skill);
      }
    };
    const visit = (node, hint = "", depth = 0) => {
      if (depth > 8) return;
      if (!node || typeof node !== "object") {
        if (typeof node === "string" && /skill|support|mercenary/i.test(hint)) append(node, hint);
        return;
      }
      if (visited.has(node)) return;
      visited.add(node);
      if (Array.isArray(node)) {
        for (const entry of node) {
          append(entry, hint);
          if (entry && typeof entry === "object") visit(entry, hint, depth + 1);
        }
        return;
      }
      for (const [field, value] of Object.entries(node)) {
        if (!value || typeof value !== "object") continue;
        if (/support/i.test(field)) continue;
        if (/^(?:skills?|skillGroups?|mercenarySkills?|grantedSkills?)$/i.test(field) || /mercenary|skill|support/i.test(field)) {
          if (Array.isArray(value)) {
            for (const entry of value) append(entry, field);
          } else {
            visit(value, field, depth + 1);
          }
        }
      }
      for (const [field, value] of Object.entries(node)) {
        if (!value || typeof value !== "object") continue;
        if (/support/i.test(field)) continue;
        if (Array.isArray(value)) {
          for (const entry of value) {
            if (entry && typeof entry === "object" && (entry.displayName || entry.skillName || entry.supports || entry.supportSkills)) {
              append(entry, field);
            } else if (/skill|support|mercenary/i.test(field)) {
              visit(entry, field, depth + 1);
            }
          }
        } else if (/skill|support|mercenary/i.test(field)) {
          visit(value, field, depth + 1);
        }
      }
      // A skill object can nest its support list under an opaque field; parse it
      // once as a whole after the named collections above.
      if (node.displayName || node.skillName || node.skill || node.supports || node.values) append(node, hint);
    };
    for (const source of sources) visit(source, "mercenary");
    return { skills: skills.slice(0, 80) };
  }

  function compactProperties(values, limit = 40) {
    return (Array.isArray(values) ? values : []).slice(0, limit).map((entry) => ({
      name: normalizeModDisplayText(entry?.name).slice(0, 160),
      values: compactTextValues(entry?.values, 12),
      displayMode: Number(entry?.displayMode) || 0,
      type: Number(entry?.type) || 0
    }));
  }

  function compactModData(item) {
    const mods = {};
    const modTiers = {};
    const modStatIds = {};
    const modAffixes = {};
    for (const [category, field] of Object.entries(MOD_FIELDS)) {
      const values = (Array.isArray(item?.[field]) ? item[field] : []).slice(0, 80);
      const extendedHashes = Array.isArray(item?.extended?.hashes?.[category])
        ? item.extended.hashes[category]
        : [];
      const extendedMods = Array.isArray(item?.extended?.mods?.[category])
        ? item.extended.mods[category]
        : [];
      const texts = [];
      const tiers = [];
      const statIds = [];
      const affixSources = [];
      for (let index = 0; index < values.length; index += 1) {
        const value = values[index];
        const text = modText(value);
        if (!text) continue;
        const directHash = normalizeStatHash(value?.hash);
        const hashes = [];
        if (directHash) {
          hashes.push(directHash);
        } else {
          for (const entry of extendedHashes) {
            const hash = normalizeStatHash(entry?.[0]);
            const indexes = Array.isArray(entry?.[1]) ? entry[1] : [];
            if (hash && indexes.includes(index) && !hashes.includes(hash)) hashes.push(hash);
          }
        }
        // Same third source as collectResultModStats: PoE2 puts the stat hash on
        // extended.mods[i].magnitudes[].hash and nowhere else. Positional, and
        // only when the two arrays are the same length.
        if (!hashes.length && extendedMods.length === values.length) {
          for (const magnitude of (Array.isArray(extendedMods[index]?.magnitudes) ? extendedMods[index].magnitudes : [])) {
            const hash = normalizeStatHash(magnitude?.hash);
            if (hash && !hashes.includes(hash)) hashes.push(hash);
          }
        }
        texts.push(text);
        // extended.mods[i] carries the tier directly; equipmentTier only reads
        // the {mods:[...]} wrapper that rendered affixes use.
        const extendedTierMatch = extendedMods.length === values.length
          ? String(extendedMods[index]?.tier || "").match(/^[PS](\d+)$/i)
          : null;
        tiers.push(equipmentTier(value) ?? (extendedTierMatch ? Number(extendedTierMatch[1]) : null));
        statIds.push(hashes);
        affixSources.push(compactModAffixes(value, hashes, extendedMods));
      }
      if (!texts.length) continue;
      mods[category] = texts;
      if (tiers.some((tier) => Number.isInteger(tier) && tier > 0)) modTiers[category] = tiers;
      if (statIds.some((ids) => ids.length)) modStatIds[category] = statIds;
      if (affixSources.some((affixes) => affixes.length)) modAffixes[category] = affixSources;
    }
    return { mods, modTiers, modStatIds, modAffixes };
  }

  function compactHybridItem(hybrid) {
    if (!hybrid || typeof hybrid !== "object" || Array.isArray(hybrid)) return null;
    const modData = compactModData(hybrid);
    return {
      name: String(hybrid.name || "").slice(0, 240),
      typeLine: String(hybrid.typeLine || "").slice(0, 240),
      baseType: String(hybrid.baseType || "").slice(0, 240),
      baseTypeName: String(hybrid.baseTypeName || "").slice(0, 240),
      requirements: compactProperties(hybrid.requirements, 20),
      properties: compactProperties(hybrid.properties, 40),
      additionalProperties: compactProperties(hybrid.additionalProperties, 20),
      mods: modData.mods,
      modTiers: modData.modTiers,
      modStatIds: modData.modStatIds,
      modAffixes: modData.modAffixes,
      flavourText: compactTextValues(hybrid.flavourText, 12).map((value) => Array.isArray(value) ? value[0] : value),
      secDescrText: String(hybrid.secDescrText || "").slice(0, 1800),
      descrText: String(hybrid.descrText || "").slice(0, 1800)
    };
  }

  function frameTypeRarityName(frameType) {
    switch (Number(frameType) || 0) {
      case 1: return "Magic";
      case 2: return "Rare";
      case 3: return "Unique";
      case 4: return "Gem";
      case 5: return "Currency";
      case 6: return "Divination Card";
      default: return "Normal";
    }
  }

  function propertyClipboardLine(property) {
    const name = String(property?.name || "").trim();
    const values = (Array.isArray(property?.values) ? property.values : [])
      .map((value) => Array.isArray(value) ? value[0] : value)
      .filter((value) => value !== undefined && value !== null && String(value).trim())
      .map((value) => String(value).trim());
    if (!name && !values.length) return "";
    if (!name) return values.join(", ");
    if (!values.length) return name;
    if (Number(property?.displayMode) === 1) return `${values.join(", ")} ${name}`.trim();
    return `${name}: ${values.join(", ")}`;
  }

  function buildItemClipboardText(item) {
    if (!item || typeof item !== "object") return "";
    const blocks = [];
    const header = [`Rarity: ${frameTypeRarityName(item.frameType)}`];
    const name = String(item.name || "").trim();
    const typeLine = String(item.typeLine || item.baseType || "").trim();
    if (name && name !== typeLine) header.push(name);
    if (typeLine) header.push(typeLine);
    blocks.push(header.filter(Boolean).join("\n"));

    const properties = (Array.isArray(item.properties) ? item.properties : []).map(propertyClipboardLine).filter(Boolean);
    if (properties.length) blocks.push(properties.join("\n"));

    const requirements = (Array.isArray(item.requirements) ? item.requirements : []).map(propertyClipboardLine).filter(Boolean);
    if (requirements.length) blocks.push(["Requirements:", ...requirements].join("\n"));

    if (Number(item.ilvl) > 0) blocks.push(`Item Level: ${Number(item.ilvl)}`);

    for (const category of ["enchant", "implicit", "fractured", "explicit", "crafted", "veiled", "scourge", "crucible", "utility"]) {
      const fromMods = Array.isArray(item.mods && item.mods[category]) ? item.mods[category] : [];
      const field = MOD_FIELDS[category];
      const fromItem = Array.isArray(item && item[field]) ? item[field] : [];
      const source = fromMods.length ? fromMods : fromItem;
      const lines = source
        .map((value) => String((typeof value === "string" ? value : (typeof modText === "function" ? modText(value) : "")) || "").trim())
        .filter(Boolean);
      if (lines.length) blocks.push(lines.join("\n"));
    }

    const flags = [];
    if (item.corrupted) flags.push("Corrupted");
    if (item.fractured) flags.push("Fractured Item");
    if (item.synthesised) flags.push("Synthesised Item");
    if (item.mirrored) flags.push("Mirrored");
    if (flags.length) blocks.push(flags.join("\n"));

    const flavour = (Array.isArray(item.flavourText) ? item.flavourText : []).map((value) => String(value || "").trim()).filter(Boolean);
    if (flavour.length) blocks.push(flavour.join("\n"));

    return blocks.filter(Boolean).join("\n--------\n");
  }

  function compactResultSnapshot(result) {
    // A snapshot needs an id and an item - that is all 收藏 and 复制 read. The
    // listing is optional on purpose: /fetch rows can arrive without one (a
    // seller with no price set, an offline account the server strips the listing
    // from), and requiring it here used to drop the whole row, which silently
    // removed the favorite button and made copy toast 「未能获取物品文本」 even
    // though the item itself was present and highlighted normally.
    if (!result?.id || !result.item) return null;
    const item = result.item;
    const listing = result.listing && typeof result.listing === "object" ? result.listing : {};
    const account = listing.account && typeof listing.account === "object" ? listing.account : {};
    const price = listing.price && typeof listing.price === "object" ? listing.price : null;
    const modData = compactModData(item);
    const mercenaryData = compactMercenaryData(
      item.mercenaryData,
      item.extended?.mercenary,
      result.extended?.mercenary,
      result.mercenaryData,
      result.mercenary,
      item.mercenary,
      item.extended?.mercenaryData,
      item.mercenarySkills,
      item.extended?.mercenarySkills,
      item.skillGroups,
      item.grantedSkills
    );
    return {
      listingId: String(result.id).slice(0, 160),
      item: {
        id: String(item.id || "").slice(0, 160),
        name: String(item.name || "").slice(0, 240),
        typeLine: String(item.typeLine || "").slice(0, 240),
        baseType: String(item.baseType || "").slice(0, 240),
        icon: String(item.icon || "").slice(0, 1200),
        frameType: Number(item.frameType) || 0,
        ilvl: Number(item.ilvl) || 0,
        stackSize: Number(item.stackSize) || 0,
        maxStackSize: Number(item.maxStackSize) || 0,
        identified: item.identified !== false,
        corrupted: item.corrupted === true,
        fractured: item.fractured === true,
        synthesised: item.synthesised === true,
        mirrored: item.mirrored === true,
        influences: item.influences && typeof item.influences === "object" ? { ...item.influences } : {},
        requirements: compactProperties(item.requirements, 20),
        properties: compactProperties(item.properties, 40),
        additionalProperties: compactProperties(item.additionalProperties, 20),
        mods: modData.mods,
        modTiers: modData.modTiers,
        modStatIds: modData.modStatIds,
        modAffixes: modData.modAffixes,
        mercenaryData,
        hybrid: compactHybridItem(item.hybrid),
        flavourText: compactTextValues(item.flavourText, 12).map((value) => Array.isArray(value) ? value[0] : value),
        secDescrText: String(item.secDescrText || "").slice(0, 1800),
        descrText: String(item.descrText || "").slice(0, 1800),
        clipboardText: String(item.extended?.text || "").slice(0, 24000)
      },
      listing: {
        indexed: String(listing.indexed || "").slice(0, 80),
        method: String(listing.method || "").slice(0, 40),
        whisper: String(listing.whisper || "").slice(0, 2000),
        // The API spells this hideout_token today; accept the camelCase form as
        // well so a server-side rename cannot silently drop the token and turn
        // every "travel to hideout" into a stale-token error.
        hideoutToken: String(listing.hideout_token || listing.hideoutToken || "").slice(0, 4000),
        account: {
          name: String(account.name || "").slice(0, 160),
          lastCharacterName: String(account.lastCharacterName || "").slice(0, 160),
          online: account.online && typeof account.online === "object"
            ? {
                league: String(account.online.league || "").slice(0, 160),
                status: String(account.online.status || "").slice(0, 40)
              }
            : null
        },
        price: price && typeof price === "object"
          ? {
              type: String(price.type || "").slice(0, 40),
              amount: Number(price.amount) || 0,
              currency: String(price.currency || "").slice(0, 80)
            }
          : null
      }
    };
  }

  function collectResultSnapshots(data) {
    if (!Array.isArray(data?.result)) return [];
    return data.result.map(compactResultSnapshot).filter(Boolean);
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
