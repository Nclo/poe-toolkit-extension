(function (root) {
  "use strict";

  const numberSource = String.raw`[+-]?(?:(?:\d{1,3}(?:,\d{3})+)|(?:\d+(?:\.\d+)?)|(?:\.\d+))`;
  const numericPattern = new RegExp(`${numberSource}(?:\s*(?:-|–|—|~|至)\s*${numberSource})?%?`, "g");
  const templateCaptureSource = `(${numberSource})(?:\\s*\\([^)]*\\))?`;
  const templatePatternCache = new Map();

  function splitNumericSegments(value) {
    const source = String(value || "");
    const segments = [];
    let cursor = 0;
    numericPattern.lastIndex = 0;

    for (const match of source.matchAll(numericPattern)) {
      const start = match.index || 0;
      const text = match[0];
      const end = start + text.length;
      const touchesIdentifier = /[A-Za-z]/.test(source[start - 1] || "") || /[A-Za-z]/.test(source[end] || "");

      if (start > cursor) segments.push({ text: source.slice(cursor, start), numeric: false });
      segments.push({ text, numeric: !touchesIdentifier });
      cursor = end;
    }

    if (cursor < source.length) segments.push({ text: source.slice(cursor), numeric: false });
    return segments.length ? segments : [{ text: source, numeric: false }];
  }

  function numericValue(value) {
    const match = String(value || "").replace(/,/g, "").match(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)/);
    const number = match ? Number(match[0]) : Number.NaN;
    return Number.isFinite(number) ? number : null;
  }

  function templatePattern(template) {
    const key = String(template || "").trim().toLowerCase();
    if (templatePatternCache.has(key)) return templatePatternCache.get(key);

    const parts = key.split("#");
    const escaped = parts.map((part) => part
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\s+/g, "\\s*"));
    const pattern = new RegExp(`^${escaped.join(templateCaptureSource)}$`, "i");
    templatePatternCache.set(key, pattern);
    return pattern;
  }

  function templateValueCount(template) {
    return (String(template || "").match(/#/g) || []).length;
  }

  function extractTemplateValues(value, templates) {
    const source = String(value || "").replace(/\s+/g, " ").trim();
    for (const template of Array.isArray(templates) ? templates : []) {
      const match = source.match(templatePattern(template));
      if (!match) continue;
      const values = match.slice(1).map(numericValue);
      if (values.every((entry) => entry !== null)) return values;
    }

    const expected = Math.max(0, ...(Array.isArray(templates) ? templates : []).map(templateValueCount));
    if (!expected) return [];
    const values = splitNumericSegments(source)
      .filter((segment) => segment.numeric)
      .map((segment) => numericValue(segment.text))
      .filter((entry) => entry !== null);
    return values.length >= expected ? values.slice(0, expected) : [];
  }

  function rangeContains(range, value) {
    if (!Array.isArray(range) || value === null || !Number.isFinite(value)) return false;
    const minimum = range[0] === null ? Number.NEGATIVE_INFINITY : Number(range[0]);
    const maximum = range[1] === null ? Number.POSITIVE_INFINITY : Number(range[1]);
    return value >= minimum && value <= maximum;
  }

  function kindPriority(kind) {
    const tier = Number(String(kind || "").match(/\d+/)?.[0] || 9);
    return 100 - tier;
  }

  function damageNumberColorKind(text) {
    const value = String(text || "").toLowerCase();
    if (!/(?:damage|伤害|傷害)/.test(value) || /(?:resistance|抗性)/.test(value)) return "";
    if (/(?:fire|火焰)/.test(value)) return "fire";
    if (/(?:cold|冰霜|冰冷)/.test(value)) return "cold";
    if (/(?:lightning|闪电|閃電)/.test(value)) return "lightning";
    if (/(?:chaos|混沌)/.test(value)) return "chaos";
    if (/(?:physical|物理)/.test(value)) return "physical";
    return "";
  }

  function patchTier(kind) {
    const match = String(kind || "").match(/^(?:at|df|luk)([1-3])$/);
    return match ? Number(match[1]) : null;
  }

  function equipmentMarkerFamily(entry) {
    const counts = new Map();
    for (const compactRule of entry?.r || []) {
      for (const mark of compactRule?.[1] || []) {
        const family = String(mark?.[1] || "").match(/^(at|df|luk)\d+$/)?.[1];
        if (family) counts.set(family, (counts.get(family) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] || "";
  }

  function resolveEquipmentTierKinds(ruleData, game, statIds, text, tier) {
    if (!Number.isInteger(tier) || tier < 1) return null;
    const gameRules = ruleData?.games?.[game];
    if (!gameRules || !Array.isArray(statIds)) return null;

    for (const statId of statIds) {
      const entry = gameRules[statId];
      const family = equipmentMarkerFamily(entry);
      if (!family) continue;
      const values = extractTemplateValues(text, entry.t);
      if (!values.length) continue;
      if (tier > 3) return {};
      return Object.fromEntries(values.map((_, position) => [position, `${family}${tier}`]));
    }
    return null;
  }

  function resolveHighlightKinds(ruleData, game, statIds, text) {
    const gameRules = ruleData?.games?.[game];
    if (!gameRules || !Array.isArray(statIds) || !statIds.length) return {};

    const result = {};
    for (const statId of statIds) {
      const entry = gameRules[statId];
      if (!entry) continue;
      const values = extractTemplateValues(text, entry.t);
      if (!values.length) continue;

      for (const compactRule of entry.r || []) {
        const ranges = compactRule?.[0];
        const marks = compactRule?.[1];
        if (!Array.isArray(ranges) || !Array.isArray(marks) || !marks.length) continue;
        if (!marks.every(([position]) => rangeContains(ranges[position], values[position]))) continue;

        for (const [position, kind] of marks) {
          if (!Number.isInteger(position) || typeof kind !== "string") continue;
          if (!result[position] || kindPriority(kind) > kindPriority(result[position])) {
            result[position] = kind;
          }
        }
      }
    }
    return result;
  }

  root.PoeToolkitModNumberHighlight = Object.freeze({
    damageNumberColorKind,
    extractTemplateValues,
    patchTier,
    resolveEquipmentTierKinds,
    resolveHighlightKinds,
    splitNumericSegments
  });
})(globalThis);
