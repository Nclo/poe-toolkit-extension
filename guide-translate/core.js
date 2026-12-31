(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EasyTransTranslation = api;
})(globalThis, function () {
  'use strict';

  const placeholder = /\{(\d+)\}/g;
  const caches = new WeakMap();
  const normalize = text => text.replace(/\\r\\n|\\n|\\r/g, ' ').replace(/\s+/g, ' ').trim();
  function visibleGameText(text, terms) {
    let previous;
    do {
      previous = text;
      text = text.replace(/\[([^\][|]+)(?:\|([^\][|]+))?\]/g,
        (_, id, label) => label || terms?.get(id.toLowerCase()) || id);
    } while (text !== previous);
    return normalize(text);
  }
  const signature = text => [...new Set([...text.matchAll(placeholder)].map(m => m[1]))].sort().join(',');
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const scalar = '[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
  const numeric = `(?:\\(${scalar}(?:-${scalar})?\\)|${scalar}(?:-${scalar})?)`;

  function validatePair(english, translated) {
    if (typeof translated !== 'string' || !translated.trim()) return 'empty-translation';
    if (/\{(?:\d+:[^}]*|)\}/.test(english + translated)) return 'unsupported-placeholder';
    if (signature(english) !== signature(translated)) return 'placeholder-mismatch';
    // Only unambiguous single-direction clauses can be checked without interpreting prose.
    const directions = english.match(/\b(increased|reduced|more|less)\b/gi) || [];
    if (directions.length === 1) {
      const up = /提高|增加|加快|提升|總增|总增|增多|增大|擴大|扩大/.test(translated);
      const down = /降低|减少|減少|减慢|減慢|總降|总降|縮小|缩小/.test(translated);
      if (/^(increased|more)$/i.test(directions[0]) && down && !up) return 'opposite-direction';
      if (/^(reduced|less)$/i.test(directions[0]) && up && !down) return 'opposite-direction';
    }
    return null;
  }

  function compileTemplate(english, translated) {
    const ids = [];
    let expression = '^';
    let offset = 0;
    for (const match of english.matchAll(placeholder)) {
      expression += escape(english.slice(offset, match.index));
      const previous = ids.indexOf(match[1]);
      if (previous >= 0) expression += `\\k<v${previous}>`;
      else {
        expression += `(?<v${ids.length}>${numeric})`;
        ids.push(match[1]);
      }
      offset = match.index + match[0].length;
    }
    expression += escape(english.slice(offset)) + '$';
    return { english, translated, ids, regexp: new RegExp(expression, 'i'), specificity: english.replace(placeholder, '').length };
  }

  function anchor(text) {
    return (text.match(/[a-z]+(?:'[a-z]+)?/gi) || []).slice(0, 3).join(' ').toLowerCase();
  }

  function getIndex(dict) {
    if (caches.has(dict)) return caches.get(dict);
    const index = { exact: new Map(), templates: new Map(), results: new Map(), conflicts: new Set() };
    // Site terms can live on the dictionary prototype.
    for (const key in dict) {
      const english = normalize(key).toLowerCase();
      const translated = dict[key];
      if (validatePair(english, translated)) continue;
      if (index.exact.has(english) && index.exact.get(english) !== translated) index.conflicts.add(english);
      else index.exact.set(english, translated);
    }
    for (const key of index.conflicts) index.exact.delete(key);
    for (const [english, translated] of index.exact) {
      if (!/\{\d+\}/.test(english)) continue;
      const key = anchor(english);
      const bucket = index.templates.get(key) || [];
      bucket.push({ english, translated, specificity: english.replace(placeholder, '').length });
      index.templates.set(key, bucket);
    }
    for (const bucket of index.templates.values()) bucket.sort((a, b) => b.specificity - a.specificity);
    caches.set(dict, index);
    return index;
  }

  function matchWhole(text, dict) {
    if (!text || !dict) return null;
    const input = normalize(text);
    const index = getIndex(dict);
    if (index.results.has(input)) return index.results.get(input);
    let result = index.exact.get(input.toLowerCase());
    if (result && /\{\d+\}/.test(result)) result = null;
    if (!result) {
      let specificity = -1;
      for (const candidate of index.templates.get(anchor(input)) || []) {
        if (candidate.specificity < specificity) break;
        if (!candidate.regexp) Object.assign(candidate, compileTemplate(candidate.english, candidate.translated));
        const match = candidate.regexp.exec(input);
        if (!match) continue;
        const values = Object.fromEntries(candidate.ids.map((id, i) => [id, match.groups[`v${i}`]]));
        const translated = candidate.translated.replace(placeholder, (_, id) => values[id]);
        if (specificity >= 0 && translated !== result) { result = null; break; }
        result = translated;
        specificity = candidate.specificity;
      }
    }
    // Keep long-lived pages bounded.
    if (index.results.size >= 2000) index.results.clear();
    index.results.set(input, result || null);
    return result || null;
  }

  return { normalize, visibleGameText, signature, validatePair, matchWhole };
});
