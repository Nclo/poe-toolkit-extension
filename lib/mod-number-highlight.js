(function (root) {
  "use strict";

  const numberSource = String.raw`[+-]?(?:(?:\d{1,3}(?:,\d{3})+)|(?:\d+(?:\.\d+)?)|(?:\.\d+))`;
  const numericPattern = new RegExp(`${numberSource}(?:\s*(?:-|–|—|~|至)\s*${numberSource})?%?`, "g");
  const templateCaptureSource = `(${numberSource})(?:\\s*\\([^)]*\\))?`;
  const templatePatternCache = new Map();

  // Categories the market page already paints in their own colour (implicit,
  // fractured, crafted, ...). Those lines keep the official colour; the
  // highlight may only add the tier weight hint so it never fights the page.
  const officialColorModCategories = new Set([
    "implicit",
    "crafted",
    "enchant",
    "fractured",
    "scourge",
    "veiled",
    "utility",
    "crucible"
  ]);

  function keepsOfficialModColor(category) {
    return officialColorModCategories.has(String(category || "").trim().toLowerCase());
  }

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

  function naturalSignForPosition(entry, position) {
    let positive = false;
    let negative = false;
    for (const compactRule of entry?.r || []) {
      const range = compactRule?.[0]?.[position];
      const mark = (compactRule?.[1] || []).find(([index]) => index === position);
      const kind = String(mark?.[1] || "");
      if (!Array.isArray(range) || kind.startsWith("da")) continue;
      const minimum = range[0] === null || range[0] === undefined ? Number.NEGATIVE_INFINITY : Number(range[0]);
      const maximum = range[1] === null || range[1] === undefined ? Number.POSITIVE_INFINITY : Number(range[1]);
      if (maximum < 0) negative = true;
      else if (minimum > 0) positive = true;
    }
    if (positive && !negative) return 1;
    if (negative && !positive) return -1;
    return 0;
  }

  function invertedNumberPositions(ruleData, game, statIds, text) {
    const gameRules = ruleData?.games?.[game];
    const positions = {};
    if (!gameRules || !Array.isArray(statIds)) return positions;
    for (const statId of statIds) {
      const entry = gameRules[statId];
      if (!entry) continue;
      const values = extractTemplateValues(text, entry.t);
      values.forEach((value, position) => {
        if (value === null || value === 0) return;
        const sign = naturalSignForPosition(entry, position);
        if ((sign > 0 && value < 0) || (sign < 0 && value > 0)) positions[position] = "negative";
      });
    }
    return positions;
  }

  function tierRangeSign(range) {
    if (!Array.isArray(range)) return 0;
    const minimum = range[0] === null || range[0] === undefined ? null : Number(range[0]);
    const maximum = range[1] === null || range[1] === undefined ? null : Number(range[1]);
    const low = Number.isFinite(minimum) ? minimum : null;
    const high = Number.isFinite(maximum) ? maximum : null;
    if (low === null && high === null) return 0;
    const start = low === null ? high : low;
    const end = high === null ? low : high;
    if (start >= 0 && end >= 0) return start > 0 || end > 0 ? 1 : 0;
    if (start <= 0 && end <= 0) return start < 0 || end < 0 ? -1 : 0;
    return 0;
  }

  function parseTierBoundPair(text) {
    const source = String(text || "").trim();
    const pair = source.match(/^([+-]?\d+(?:\.\d+)?)\s*[\u2013\u2014~\uFF5E-]\s*([+-]?\d+(?:\.\d+)?)$/);
    if (pair) return [Number(pair[1]), Number(pair[2])];
    const single = source.match(/^([+-]?\d+(?:\.\d+)?)$/);
    if (single) {
      const value = Number(single[1]);
      return [value, value];
    }
    return null;
  }

  function parseTierMagnitudeText(text) {
    const ranges = [];
    for (const match of String(text || "").matchAll(/\[([^\]]+)\]/g)) {
      for (const part of match[1].split(/\s+TO\s+/i)) {
        const range = parseTierBoundPair(part);
        if (range) ranges.push(range);
      }
    }
    return ranges;
  }

  function flippedTierMagnitudePositions(text, ranges) {
    const positions = {};
    const values = splitNumericSegments(text)
      .filter((segment) => segment.numeric)
      .map((segment) => numericValue(segment.text));
    const bounds = Array.isArray(ranges) ? ranges : [];
    const count = Math.min(values.length, bounds.length);
    for (let index = 0; index < count; index += 1) {
      const value = values[index];
      const sign = tierRangeSign(bounds[index]);
      if (value === null || value === 0 || !sign) continue;
      if ((sign > 0 && value < 0) || (sign < 0 && value > 0)) positions[index] = "negative";
    }
    return positions;
  }

  function isPlayerAttackDamageTemplate(template) {
    const value = String(template || "");
    if (/against you|\u653b\u51fb\u4f60|\u653b\u64ca\u4f60/i.test(value)) return false;
    return /adds # to # .+ damage to attacks/i.test(value)
      || /\u653b[\u51fb\u64ca]\u9644\u52a0 #.*[\u4f24\u50b7]\u5bb3/.test(value);
  }

  function isDamageAgainstYouText(text) {
    const value = String(text || "");
    return /against you|attackers deal/i.test(value)
      || /\u653b\u51fb\u4f60\u65f6|\u653b\u64ca\u4f60\u6642/.test(value);
  }

  function reflectedAttackDirection(ruleData, game, statIds, text) {
    if (!isDamageAgainstYouText(text)) return false;
    const gameRules = ruleData?.games?.[game];
    if (!gameRules || !Array.isArray(statIds)) return false;
    return statIds.some((statId) => (gameRules[statId]?.t || []).some(isPlayerAttackDamageTemplate));
  }

  function wordingPolarity(text) {
    const value = String(text || "");
    const lower = value.toLowerCase();
    const reduced = /\breduced\b|\bless\b/.test(lower)
      || /\u964d\u4f4e|\u51cf\u5c11|\u6e1b\u5c11|\u603b\u964d|\u7e3d\u964d/.test(value);
    const increased = /\bincreased\b|\bmore\b/.test(lower)
      || /\u63d0\u9ad8|\u589e\u52a0|\u603b\u589e|\u7e3d\u589e/.test(value);
    if (reduced === increased) return 0;
    return reduced ? -1 : 1;
  }

  function templatePolarity(templates) {
    let increased = false;
    let reduced = false;
    for (const template of templates || []) {
      const polarity = wordingPolarity(template);
      if (polarity > 0) increased = true;
      if (polarity < 0) reduced = true;
    }
    if (increased === reduced) return 0;
    return increased ? 1 : -1;
  }

  function reflectedIncreaseDirection(ruleData, game, statIds, text) {
    const textPolarity = wordingPolarity(text);
    if (!textPolarity) return false;
    const gameRules = ruleData?.games?.[game];
    if (!gameRules || !Array.isArray(statIds)) return false;
    return statIds.some((statId) => {
      const polarity = templatePolarity(gameRules[statId]?.t);
      return polarity !== 0 && polarity !== textPolarity;
    });
  }

  function statTemplates(ruleData, game, statIds) {
    const gameRules = ruleData?.games?.[game];
    if (!gameRules || !Array.isArray(statIds)) return [];
    const templates = [];
    for (const statId of statIds) {
      for (const template of gameRules[statId]?.t || []) {
        if (template) templates.push(String(template));
      }
    }
    return templates;
  }

  function templatesMatch(templates, pattern) {
    return templates.some((template) => pattern.test(template));
  }

  function reflectedEnemyLeech(text, templates) {
    const pattern = /leeched by enem|被敌人偷取|被敵人偷取|敌人将.+偷取|敵人將.+偷取/i;
    return pattern.test(text) && !templatesMatch(templates, pattern);
  }

  function reflectedResourceLoss(text, templates) {
    const loss = /lose\s+\d+(?:\.\d+)?%?\s+(?:of\s+)?(?:life|mana|energy shield)\s+per\s+second/i.test(text)
      || /每秒(?:失去|损失|損失)\s*\d+(?:\.\d+)?%?\s*(?:点|點)?\s*(?:的)?(?:生命|魔力|能量护盾|能量護盾)/.test(text);
    if (!loss || /maximum|最大/.test(text)) return false;
    return !templatesMatch(templates, /lose\s+.+\s+per\s+second|每秒(?:失去|损失|損失)/i);
  }

  function reflectedPlusSkillCost(text, templates) {
    const plus = /(?:skills?\s+have\s+\+|cost\s*\+)\s*\d/i.test(text)
      || (/to total (?:mana|life) cost/i.test(text) && /(?:^|[^-\d])\+\s*\d/.test(text))
      || /(?:非)?(?:引导|引導|吟唱).{0,16}(?:消耗|花费|花費)\s*\+/.test(text)
      || /(?:总|總)?魔力消耗\s*\+/.test(text);
    if (!plus) return false;
    return !templatesMatch(templates, /cost\s*\+|消耗\s*\+|花费\s*\+|花費\s*\+/);
  }

  function reflectedHitsGain(text, templates) {
    const pattern = /hits against you gain|对你的击中(?:会)?获得|對你的擊中(?:會)?獲得|击中你.{0,12}获得额外|擊中你.{0,12}獲得額外/i;
    return pattern.test(text) && !templatesMatch(templates, pattern);
  }

  function reflectedDamageToHits(text, templates) {
    const pattern = /damage to hits against you|对你的击中附加|對你的擊中附加|击中你时附加|擊中你時附加/i;
    if (!pattern.test(text)) return false;
    return !templatesMatch(templates, /hits against you|对你的击中|對你的擊中|击中你|擊中你/i);
  }

  function reflectedChargeLoss(text, templates) {
    const pattern = /chance to lose (?:an |a )?(?:endurance|power|frenzy) charge|几率失去(?:一个|一個|一颗|一顆)?(?:耐力球|暴击球|暴擊球|狂怒球)|機率失去(?:一个|一個|一颗|一顆)?(?:耐力球|暴击球|暴擊球|狂怒球)/i;
    if (!pattern.test(text)) return false;
    return !templatesMatch(templates, /chance to lose|几率失去|機率失去/i);
  }

  function reflectedSelfShock(text, templates) {
    const pattern = /shock yourself|使自己感电|使自己感電|对自己施加感电|對自己施加感電/i;
    return pattern.test(text) && !templatesMatch(templates, pattern);
  }

  function reflectedSkillResourceLoss(text, templates) {
    const pattern = /chance to lose .+ when you use a skill|使用技能时.{0,20}几率失去|使用技能時.{0,20}機率失去/i;
    if (!pattern.test(text)) return false;
    return !templatesMatch(templates, /chance to lose|几率失去|機率失去/i);
  }

  function reflectedAttackWithoutTemplate(text, templates) {
    if (!/damage to attacks against you|攻击你时附加|攻擊你時附加/i.test(text)) return false;
    if (templates.some(isPlayerAttackDamageTemplate)) return false;
    return !templatesMatch(templates, /against you|攻击你|攻擊你/i);
  }

  function reflectedInvertedWording(ruleData, game, statIds, text) {
    const source = String(text || "");
    if (!source.trim()) return false;
    const templates = statTemplates(ruleData, game, statIds);
    return reflectedEnemyLeech(source, templates)
      || reflectedResourceLoss(source, templates)
      || reflectedPlusSkillCost(source, templates)
      || reflectedHitsGain(source, templates)
      || reflectedDamageToHits(source, templates)
      || reflectedChargeLoss(source, templates)
      || reflectedSelfShock(source, templates)
      || reflectedSkillResourceLoss(source, templates)
      || reflectedAttackWithoutTemplate(source, templates);
  }

  function reflectedFailedAffix(ruleData, game, statIds, text) {
    return reflectedAttackDirection(ruleData, game, statIds, text)
      || reflectedIncreaseDirection(ruleData, game, statIds, text)
      || reflectedInvertedWording(ruleData, game, statIds, text);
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
    flippedTierMagnitudePositions,
    parseTierMagnitudeText,
    invertedNumberPositions,
    keepsOfficialModColor,
    patchTier,
    reflectedAttackDirection,
    reflectedFailedAffix,
    reflectedIncreaseDirection,
    resolveEquipmentTierKinds,
    resolveHighlightKinds,
    splitNumericSegments
  });
})(globalThis);
