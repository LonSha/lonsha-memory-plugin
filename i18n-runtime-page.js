/* ============================================================
 * i18n-runtime-page.js - [L29-BA3] 双语运行时（六件成对）
 * ------------------------------------------------------------
 * 本包不实现第二套取词算法：回退、缺键标记、扁平键表一律走
 * i18n-runtime.js 的 create()/get()/flatten()/mark()。
 * 这里只把运行时装成玩家可操作的页面：
 *   1) 语言切换    switch 动作（未知语言点名拒绝，不静默回落）
 *   2) 回退链      current -> fallback 两级显式列出
 *   3) 缺键标记    t() 返回 [[missing:lang:key]]，不冒充文案
 *   4) 键清单      每个语言包的扁平键数与键名
 *   5) 持久化选择  存档里的选择优先于运行时默认，来源如实标注
 *   6) 缺口导出    export-gaps 动作把缺键与回退值写成可读清单
 *
 * 纪律：
 *   - 没有语言包判 absent，不冒充 empty；
 *   - 缺键标记带语言与键名，绝不返回空串冒充「已翻译」；
 *   - 未知语言切换返回 unknown-lang，不落盘；
 *   - 存档失败自证 persisted:false，不补 ok:true。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaI18nRuntimePage = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaI18nRuntimePage = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    var VERSION = '1.0.0';
    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function runtimeOf() {
        if (typeof window !== 'undefined' && window.LonShaI18nRuntime) return window.LonShaI18nRuntime;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaI18nRuntime) return globalThis.LonShaI18nRuntime;
        return null;
    }
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    function packsOf(plugin) {
        if (!plugin) return null;
        if (plugin.engine && objOf(plugin.engine.i18nPacks)) return plugin.engine.i18nPacks;
        if (objOf(plugin.i18nPacks)) return plugin.i18nPacks;
        return null;
    }
    function buildView(plugin) {
        var packs = packsOf(plugin);
        if (!packs) {
            return {
                face: 'absent', reason: 'packs-absent', text: '宿主没有给语言包：双语运行时不在装载面（不是「没有缺键」）。',
                sections: {}, runtime: null, mark: null
            };
        }
        var R = runtimeOf();
        if (!R || typeof R.create !== 'function') {
            return {
                face: 'absent', reason: 'runtime-kernel-absent', text: 'i18n-runtime.js 没进装载面：取词不可用。',
                sections: {}, runtime: null, mark: null
            };
        }
        var S = storeOf();
        var saved = (S && typeof S.read === 'function') ? (S.read(plugin, 'Q3') || {}) : {};
        var engineLang = textOf((plugin.engine && plugin.engine.i18nLang) || plugin.i18nLang);
        var langs = Object.keys(packs);
        var lang = textOf(saved.lang) || engineLang || langs[0] || 'zh';
        var fallback = textOf(saved.fallback) || textOf(plugin.engine && plugin.engine.i18nFallback)
            || (langs.filter(function (l) { return l !== lang; })[0]) || 'zh';
        var runtime = R.create({ packs: packs, lang: lang, fallback: fallback });
        var miss = runtime.missing();
        /* 1) 状态 */
        var source = textOf(saved.lang) ? 'store' : (engineLang ? 'engine' : 'default');
        var status = {
            face: runtime.face === 'ok' ? 'ok' : 'absent',
            rows: [{ lang: lang, fallback: fallback, source: source, hasCurrent: !!(packs[lang]) }],
            text: runtime.face === 'ok' ? '' : ('当前语言 ' + lang + ' 没有语言包：取词判 absent。')
        };
        /* 2) 回退链 */
        var chainRows = [{ order: 1, lang: lang, role: 'current' }];
        if (fallback && fallback !== lang) chainRows.push({ order: 2, lang: fallback, role: 'fallback' });
        var chain = { face: 'ok', rows: chainRows, text: '' };
        /* 3) 缺键标记 */
        var missingRows = [];
        listOf(miss.current).forEach(function (k) { missingRows.push({ key: k, bucket: 'current', marker: R.mark(lang, k) }); });
        listOf(miss.fallback).forEach(function (k) { missingRows.push({ key: k, bucket: 'fallback', marker: R.mark(fallback, k) }); });
        listOf(miss.both).forEach(function (k) { missingRows.push({ key: k, bucket: 'both', marker: R.mark(lang, k) }); });
        var variant = runtime.t('__probe_missing__');
        var missing = {
            face: (miss.face === 'ok') ? 'ok' : 'absent',
            rows: missingRows,
            probe: variant,
            text: missingRows.length ? '' : '当前语言与回退语言都没有缺键（测到的 0）。'
        };
        /* 4) 键清单 */
        var invRows = langs.map(function (l) {
            var keys = R.flatten(packs[l]);
            return { lang: l, keys: keys.length, sample: keys.slice(0, 3).join(', ') };
        });
        var inventory = { face: invRows.length ? 'ok' : 'empty', rows: invRows, text: '' };
        /* 5) 持久化选择 */
        var persisted = {
            face: textOf(saved.lang) ? 'ok' : 'empty',
            lang: textOf(saved.lang),
            rows: [{ key: 'lang', value: textOf(saved.lang) || '（未保存）' }, { key: 'fallback', value: textOf(saved.fallback) || '（未保存）' }],
            text: textOf(saved.lang) ? '' : '还没有保存过语言选择：当前用的是运行时默认。'
        };
        /* 6) 缺口导出预览 */
        var gaps = listOf(miss.current).map(function (k) {
            return { key: k, fallbackValue: R.get(packs[fallback], k) };
        });
        var gapExport = {
            face: gaps.length ? 'ok' : 'empty',
            rows: gaps.map(function (g) { return { key: g.key, fallbackValue: typeof g.fallbackValue === 'string' ? g.fallbackValue : textOf(g.fallbackValue) }; }),
            text: gaps.length ? '' : '当前语言没有缺键，无需导出。'
        };
        var sections = { status: status, chain: chain, missing: missing, inventory: inventory, persisted: persisted, gapExport: gapExport };
        var lines = [];
        lines.push('语言 ' + lang + '（回退 ' + fallback + '），来源 ' + source + '。');
        if (status.face !== 'ok') lines.push('当前语言包缺席：取词判 absent，不冒充已翻译。');
        lines.push('缺键 ' + missingRows.length + ' 条' + (missingRows.length ? '（导出会带标记 ' + missingRows[0].marker + '）。' : '（测到的 0）。'));
        lines.push('键清单：' + invRows.map(function (r) { return r.lang + '=' + r.keys; }).join('，') + '。');
        return {
            face: status.face === 'ok' ? 'ok' : 'absent',
            reason: '',
            sections: sections,
            runtime: runtime,
            lang: lang,
            fallback: fallback,
            text: lines.join('\n')
        };
    }
    /* ---------- 页面 Q3 ---------- */
    var PAGES = {
        Q3: {
            id: 'Q3',
            title: '双语运行时',
            plan: 'L29-BA3',
            engine: { global: 'LonShaI18nRuntimePage', part: 'buildView', file: 'i18n-runtime-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到语言包（不是「没有缺键」）。');
                var view = buildView(env.plugin);
                if (view.face === 'absent') return kit.blank('absent', this.title, view.text);
                var sec = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '当前语言', value: view.lang },
                        { label: '回退', value: view.fallback },
                        { label: '缺键', value: sec.missing.rows.length },
                        { label: '选择来源', value: sec.persisted.face === 'ok' ? '已保存' : '默认' }
                    ],
                    sections: [
                        { kind: 'table', title: '运行状态', columns: [{ key: 'lang', label: '语言' }, { key: 'fallback', label: '回退' }, { key: 'source', label: '来源' }], rows: sec.status.rows, emptyText: '没有运行读数。' },
                        { kind: 'table', title: '回退链', columns: [{ key: 'order', label: '级' }, { key: 'lang', label: '语言' }, { key: 'role', label: '角色' }], rows: sec.chain.rows, emptyText: '没有回退链。' },
                        { kind: 'table', title: '缺键', columns: [{ key: 'key', label: '键' }, { key: 'bucket', label: '分类' }, { key: 'marker', label: '标记' }], rows: sec.missing.rows, emptyText: '没有缺键（测到的 0）。' },
                        { kind: 'table', title: '键清单', columns: [{ key: 'lang', label: '语言' }, { key: 'keys', label: '键数' }, { key: 'sample', label: '示例' }], rows: sec.inventory.rows, emptyText: '没有键清单。' },
                        { kind: 'table', title: '已保存选择', columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }], rows: sec.persisted.rows, emptyText: '还没有保存过选择。' },
                        { kind: 'table', title: '缺口导出预览', columns: [{ key: 'key', label: '缺键' }, { key: 'fallbackValue', label: '回退值' }], rows: sec.gapExport.rows, emptyText: '没有缺键可导出。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'switch', label: '切换语言（值=语言代码）' },
                        { id: 'export-gaps', label: '导出当前语言的缺键' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var packs = packsOf(plugin);
                if (!packs) return Promise.resolve({ ok: false, persisted: false, reason: 'packs-absent' });
                if (actId === 'switch') {
                    var target = textOf(value).trim();
                    if (!target || !packs[target]) return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-lang', detail: target || '(空)' });
                    return S.write(plugin, 'Q3', { lang: target });
                }
                if (actId === 'export-gaps') {
                    var view = buildView(plugin);
                    if (view.face === 'absent') return Promise.resolve({ ok: false, persisted: false, reason: 'runtime-absent' });
                    return S.write(plugin, 'Q3', {
                        gapsExport: { at: Date.now(), lang: view.lang, keys: view.sections.gapExport.rows.map(function (r) { return r.key; }) }
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        PAGES: PAGES
    });
});