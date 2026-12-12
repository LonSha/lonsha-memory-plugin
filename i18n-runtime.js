/* ============================================================
 * i18n-runtime.js - [L28-A7/A8] 运行时双语 + 缺键显式标记
 * ------------------------------------------------------------
 * 【为何要有它】
 *   i18n-keys-parity.js 只解决「两份语言包的键集合能不能对拍」，它是**开发期工具**：
 *   能告诉你有几个键缺，但运行时取词一次都没走它 —— 玩家界面依旧是满屏中文硬编码，
 *   而同类项目里「双语」是明写在 README 首屏的卖点。
 *   更关键的是**缺键形态**：多数实现缺键回空串，界面上一片空白，用户以为「本来就没这个词」。
 *
 * 【本模块做三件事】
 *   1. create({ packs, lang, fallback }) -> 一个 t(key, vars) 取词器；
 *   2. t 的解析顺序：当前语言 -> 回退语言 -> **显式缺键标记**（绝不返回空串）；
 *   3. missing() 出缺键账：哪些键在当前语言缺、在回退语言也缺、两边都缺（三类不同形）。
 *
 * 【纪律】
 *   · 占位符 {name} 缺变量时**保留原样**并登记 unresolved —— 不静默替换成空；
 *   · 语言包不是对象 / 未给语言 => face='absent'，t 直接返回缺键标记（不抛）；
 *   · 同一个键在两边都缺，标记里点名**当前语言**，因为玩家看的是这一份。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaI18nRuntime = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaI18nRuntime = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    var VERSION = '1.0.0';
    var MARK_PREFIX = '[[';
    var MARK_SUFFIX = ']]';

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function asText(v) { return v === null || v === undefined ? '' : String(v); }

    /** 点号路径取键；数组按索引（与 i18n-keys-parity 的扁平口径一致）。 */
    function get(obj, path) {
        var segs = asText(path).split('.').filter(function (s) { return s !== ''; });
        var cur = obj;
        for (var i = 0; i < segs.length; i += 1) {
            if (cur === null || cur === undefined) return undefined;
            if (typeof cur !== 'object') return undefined;
            cur = cur[segs[i]];
        }
        return cur;
    }

    /** 扁平化键表（与 i18n-keys-parity 同一口径：点号 + 数组索引）。 */
    function flatten(obj, prefix, out) {
        var acc = out || [];
        var pre = prefix || '';
        if (obj === null || obj === undefined) return acc;
        if (Array.isArray(obj)) {
            obj.forEach(function (v, i) { flatten(v, pre ? pre + '.' + i : String(i), acc); });
            return acc;
        }
        if (typeof obj === 'object') {
            Object.keys(obj).forEach(function (k) { flatten(obj[k], pre ? pre + '.' + k : k, acc); });
            return acc;
        }
        acc.push(pre);
        return acc;
    }

    /** 缺键标记：必须能一眼看出「这不是文案，是缺键」，且带上语言与键名。 */
    function mark(lang, key) {
        return MARK_PREFIX + 'missing:' + asText(lang || '?') + ':' + asText(key) + MARK_SUFFIX;
    }

    /** 占位符替换：{name}；缺变量时保留原样并计数。 */
    function interpolate(tpl, vars, ledger) {
        var s = asText(tpl);
        var v = isObj(vars) ? vars : {};
        return s.replace(/\{([a-zA-Z0-9_.-]+)\}/g, function (m, name) {
            if (Object.prototype.hasOwnProperty.call(v, name) && v[name] !== undefined && v[name] !== null) {
                return asText(v[name]);
            }
            if (ledger) ledger.unresolved.push(name);
            return m;
        });
    }

    /**
     * create(opts) -> { face, lang, fallback, t, missing, has, stats }
     */
    function create(opts) {
        var o = isObj(opts) ? opts : {};
        var packs = isObj(o.packs) ? o.packs : null;
        var lang = asText(o.lang);
        var fallback = asText(o.fallback) || 'zh';
        var requested = new Set();
        var ledger = { unresolved: [], lookups: 0, fallbacks: 0, missing: 0 };
        if (!packs || !lang || !isObj(packs[lang])) {
            return {
                face: 'absent', lang: lang, fallback: fallback,
                t: function (key) { return mark(lang, key); },
                missing: function () { return { face: 'absent', current: [], fallback: [], both: [] }; },
                has: function () { return false; },
                stats: function () { return { lookups: 0, fallbacks: 0, missing: 0, unresolved: [] }; }
            };
        }
        var cur = packs[lang];
        var fb = isObj(packs[fallback]) ? packs[fallback] : null;

        function t(key, vars) {
            ledger.lookups += 1;
            var v = get(cur, key);
            if (typeof v === 'string' && v !== '') return interpolate(v, vars, ledger);
            if (fb) {
                var f = get(fb, key);
                if (typeof f === 'string' && f !== '') { ledger.fallbacks += 1; return interpolate(f, vars, ledger); }
            }
            requested.add(asText(key));
            ledger.missing += 1;
            return mark(lang, key);
        }

        /** 三类缺键分开列：只在当前缺 / 只在回退缺 / 两边都缺。 */
        function missing() {
            var curKeys = {};
            flatten(cur).forEach(function (k) { curKeys[k] = 1; });
            var fbKeys = {};
            if (fb) flatten(fb).forEach(function (k) { fbKeys[k] = 1; });
            var all = {};
            Object.keys(curKeys).forEach(function (k) { all[k] = 1; });
            Object.keys(fbKeys).forEach(function (k) { all[k] = 1; });
            var onlyCur = [], onlyFb = [], both = [];
            Object.keys(all).sort().forEach(function (k) {
                var inC = curKeys[k] === 1, inF = fbKeys[k] === 1;
                if (!inC && !inF) return;
                if (inC && !inF) onlyFb.push(k);
                else if (!inC && inF) onlyCur.push(k);
                else if (get(cur, k) === '' && get(fb, k) === '') both.push(k);
                else if (get(cur, k) === '') onlyCur.push(k);
                else if (get(fb, k) === '') onlyFb.push(k);
            });
            requested.forEach(function (key) { if (!has(key) && !both.includes(key)) both.push(key); });
            return { face: 'ok', current: onlyCur.filter(function (k) { return !requested.has(k); }),
                fallback: onlyFb.filter(function (k) { return !requested.has(k); }), both: both.sort() };
        }

        function has(key) {
            var v = get(cur, key);
            if (typeof v === 'string' && v !== '') return true;
            if (fb) { var f = get(fb, key); if (typeof f === 'string' && f !== '') return true; }
            return false;
        }

        function stats() {
            return { lookups: ledger.lookups, fallbacks: ledger.fallbacks, missing: ledger.missing, unresolved: ledger.unresolved.slice() };
        }

        return { face: 'ok', lang: lang, fallback: fallback, t: t, missing: missing, has: has, stats: stats };
    }

    function i18nRuntimeSelfCheck() {
        var bad = [];
        var packs = {
            zh: { greeting: '你好 {name}', only_zh: '只在中文', empty_key: '', shared_blank: '' },
            en: { greeting: 'Hello {name}', only_en: 'English only', shared_blank: '' }
        };
        var r = create({ packs: packs, lang: 'en', fallback: 'zh' });
        if (r.face !== 'ok') bad.push('创建失败');
        if (r.t('greeting', { name: 'Ann' }) !== 'Hello Ann') bad.push('当前语言取词不符');
        if (r.t('only_zh') !== '只在中文') bad.push('回退语言取词不符');
        var m = r.t('nope');
        if (m.indexOf('missing:en:nope') < 0) bad.push('缺键标记未点名当前语言：' + m);
        if (m === '') bad.push('缺键不许返回空串');
        var un = r.t('greeting', {});
        if (un.indexOf('{name}') < 0) bad.push('缺变量应保留占位符原样');
        var miss = r.missing();
        if (miss.current.indexOf('only_zh') < 0) bad.push('当前语言缺键应含 only_zh');
        if (miss.fallback.indexOf('only_en') < 0) bad.push('回退语言缺键应含 only_en');
        if (miss.both.indexOf('shared_blank') < 0) bad.push('两边都空串的键应进 both');
        if (miss.current.indexOf('empty_key') < 0) bad.push('只在回退语言有的空串键应进 current 缺表');
        var st = r.stats();
        if (st.unresolved.indexOf('name') < 0) bad.push('未解析占位符应登记');
        var abs = create({ packs: null, lang: 'en' });
        if (abs.face !== 'absent') bad.push('无语言包应判 absent');
        if (abs.t('x').indexOf('missing:en:x') < 0) bad.push('absent 时 t 仍须给标记');
        return { ok: bad.length === 0, bad: bad };
    }

    return {
        VERSION: VERSION,
        MARK_PREFIX: MARK_PREFIX, MARK_SUFFIX: MARK_SUFFIX,
        get: get, flatten: flatten, mark: mark, interpolate: interpolate,
        create: create,
        i18nRuntimeSelfCheck: i18nRuntimeSelfCheck
    };
});
