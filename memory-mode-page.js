/* ============================================================
 * memory-mode-page.js - L30-CA5 召回档（玩家面）
 *
 * 【先订正一次立项证据】第二轮立项把 memory-mode.js 记为「玩家从不看见」。
 *   逐个点名核对后：它**有**玩家入口（`/lonsha-mode` 斜杠命令，public-interface.js:411），
 *   所以准确说法是「只被机器读 + 只有一个要背命令的入口」。玩家缺的三件事是：
 *     · 记不住四档叫什么、每档改哪几个键；
 *     · 切完之后**看不到现在到底是哪一档**（modeOf 的反推只出现在斜杠命令的列档分支里）；
 *     · 写入成功但落盘失败时的那句警告只在斜杠回执里出现一次，关掉聊天就没了。
 *   所以本包不是「造一个新入口」，而是把斜杠命令已经算出来的东西**摆到页面上**，
 *   并把「写后自查」做成页面的固定一格。
 *
 * 【六件事 + 落盘】
 *   ① 四档清单（list：id / 标签 / 为什么 / 延迟档 / 会写的键值）
 *   ② 当前落档（modeOf：从开关反推，缺键**不猜**，四键不齐就是 custom）
 *   ③ 档位说明（describe：custom 单独一句）
 *   ④ 预览（plan：changes / noop，未知档位 ok=false 而不是回落默认）
 *   ⑤ 真写 + 写后自查（applyMode + 宿主 configWrite/configSave，再 modeOf 一次）
 *   ⑥ 落盘（快照 / 导出）
 *
 * 【四条纪律】
 *   (1) 一律走内核：清单/反推/说明/预览/写入全部调 memory-mode.js，
 *       页面不自算「哪几个键等于哪一档」。
 *   (2) **本页不碰配置结构**：configRead / configWrite / configSave 由宿主注入
 *       （与 public-interface 的 deps 同一条纪律）；宿主没给就报 config-not-supplied，
 *       绝不猜 plugin.settings 的形状。
 *   (3) **写完必须再读一次**：applyMode 只报 modeBefore，落档要看宿主写完后的反推。
 *       自查不等于同一档时，persisted=false 并点名「有别的路径在改这几个键」。
 *   (4) 缺键不猜：modeOf 返回 custom 时照实说 custom，不说「大概是 balanced」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaMemoryModePage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca5';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var MAX_ROWS = 24;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function mmOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaMemoryMode) return globalThis.LonShaMemoryMode;
            if (typeof window !== 'undefined' && window.LonShaMemoryMode) return window.LonShaMemoryMode;
        } catch (e) { /* 缺席按缺席处理 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }
    /* 宿主注入的三条口：读 / 写一键 / 落盘。缺任一条就一律不写（见纪律 2）。 */
    function cfgOf(env) {
        var c = objOf(env && env.config);
        if (!c) return null;
        if (typeof c.read !== 'function' || typeof c.write !== 'function') return null;
        return c;
    }

    /* ---------------- 1) 四档清单 ---------------- */
    function catalogSection(mm) {
        if (!mm || typeof mm.list !== 'function') {
            return { state: 'absent', why: 'module-absent', rows: [], text: '召回档内核不在装载面：连有哪几档都读不到。' };
        }
        var l = [];
        try { l = listOf(mm.list()); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), rows: [], text: '列档时抛错：' + textOf(e && e.message) }; }
        if (!l.length) return { state: 'empty', why: 'no-mode', rows: [], text: '内核说一档都没有（不是「读不到」）。' };
        var rows = l.slice(0, MAX_ROWS).map(function (m) {
            var o = objOf(m) || {};
            var vals = objOf(o.values) || {};
            return {
                id: textOf(o.id), label: textOf(o.label), latency: textOf(o.latency),
                why: textOf(o.why),
                keys: Object.keys(vals).map(function (k) { return k + '=' + textOf(vals[k]); }).join(' ')
            };
        });
        return { state: 'ok', why: '', rows: rows, count: rows.length, text: '共 ' + textOf(rows.length) + ' 档：' + rows.map(function (r) { return r.id; }).join(' / ') };
    }
    /* ---------------- 2) 当前落档 ---------------- */
    function currentSection(mm, cfg) {
        if (!mm || typeof mm.modeOf !== 'function') {
            return { state: 'absent', why: 'module-absent', mode: '', label: '', text: '召回档内核不在装载面：看不出现在是哪一档。' };
        }
        if (!cfg) {
            return { state: 'absent', why: 'config-not-supplied', mode: '', label: '', text: '宿主没交配置读写口：读不出当前落档（不是「当前是默认档」）。' };
        }
        var cur = null;
        try { cur = cfg.read() || {}; }
        catch (e) { return { state: 'error', why: textOf(e && e.message), mode: '', label: '', text: '读配置时抛错：' + textOf(e && e.message) }; }
        var mode = '';
        try { mode = textOf(mm.modeOf(cur)); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), mode: '', label: '', text: '反推档位时抛错：' + textOf(e && e.message) }; }
        var label = mode;
        try {
            var d = objOf(mm.describe(mode));
            if (d && d.label) label = textOf(d.label);
        } catch (e) { /* 说明拿不到不影响档位本身 */ }
        var isCustom = (mode === 'custom');
        return {
            state: 'ok', why: '', mode: mode, label: label, isCustom: isCustom,
            text: isCustom
                ? '当前是 custom：四个键没有凑成任何一档（缺键不猜，所以这里不报「大概是某档」）。'
                : ('当前落在 ' + mode + '（' + label + '）：由开关反推，不是读标签读来的。')
        };
    }
    /* ---------------- 3) 预览 ---------------- */
    function previewSection(mm, cfg, want) {
        if (!mm || typeof mm.plan !== 'function') {
            return { state: 'absent', why: 'module-absent', plan: null, rows: [], text: '召回档内核不在装载面：算不了改写清单。' };
        }
        if (want === null || textOf(want) === '') {
            return { state: 'absent', why: 'mode-not-chosen', plan: null, rows: [], text: '还没选要看哪一档：预览空着（不是「这一档不改任何键」）。' };
        }
        var cur = {};
        if (cfg) {
            try { cur = cfg.read() || {}; } catch (e) { cur = {}; }
        }
        var p = null;
        try { p = mm.plan(want, cur); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), plan: null, rows: [], text: '算改写清单时抛错：' + textOf(e && e.message) }; }
        if (!p || p.ok !== true) {
            return { state: 'error', why: textOf(p && p.reason), plan: p || null, rows: [], text: '档位认不出：' + textOf(p && p.reason) };
        }
        var rows = listOf(p.changes).slice(0, MAX_ROWS).map(function (c) {
            var o = objOf(c) || {};
            return { key: textOf(o.key), from: textOf(o.from), to: textOf(o.to) };
        });
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'already-that-mode', plan: p, rows: rows,
            text: rows.length
                ? ('切到 ' + textOf(p.id) + '（' + textOf(p.label) + '）会改写 ' + textOf(rows.length) + ' 键')
                : ('当前配置本已是 ' + textOf(p.id) + '（' + textOf(p.label) + '）：改写 0 键')
        };
    }
    /* ---------------- 导出 ---------------- */
    function exportText(v) {
        var lines = [];
        lines.push('召回档 · 当前 ' + (v.current.mode || '未读到'));
        lines.push('当前：' + v.current.text);
        lines.push('档位：');
        v.catalog.rows.forEach(function (r) { lines.push('  ' + r.id + '（' + r.label + '）' + r.keys); });
        lines.push('预览：' + v.preview.text);
        v.preview.rows.forEach(function (r) { lines.push('  ' + r.key + ' ' + r.from + '→' + r.to); });
        return lines.join('\n');
    }

    function buildView(env, over) {
        var e = objOf(env) || {};
        var o = objOf(over) || {};
        var mm = mmOf();
        var cfg = cfgOf(e);
        var blockers = [];
        var warnings = [];

        var want = (o.mode === undefined) ? ((e.mode === undefined) ? null : e.mode) : o.mode;
        var catalog = catalogSection(mm);
        var current = currentSection(mm, cfg);
        var preview = previewSection(mm, cfg, want);

        if (!mm) blockers.push('召回档内核不在装载面');
        if (!cfg) warnings.push('宿主没交配置读写口：当前落档与预览按缺席报，写入动作一律拒绝');
        if (current.isCustom) warnings.push('当前是 custom：四个键没凑成一档（缺键不猜）');
        if (preview.state === 'error') warnings.push('预览不成立：' + preview.why);

        var face;
        if (catalog.state === 'error' || current.state === 'error') face = 'error';
        else if (!mm || catalog.state !== 'ok') face = 'absent';
        else face = 'ok';

        var summary = {
            count: textOf(catalog.count || 0),
            mode: current.mode || '',
            label: current.label || '',
            isCustom: current.isCustom === true,
            changes: textOf(preview.rows.length),
            modeAfter: textOf(o.modeAfter || '')
        };
        var text = '召回档 ' + (summary.mode || '未读到') + (summary.label && summary.label !== summary.mode ? ('（' + summary.label + '）') : '')
            + '：共 ' + summary.count + ' 档；'
            + (want === null ? '还没选要预览的档。' : ('预览 ' + textOf(want) + ' 改写 ' + summary.changes + ' 键。'))
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');

        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary, sections: { catalog: catalog, current: current, preview: preview },
            blockers: blockers, warnings: warnings, text: text, exportText: exportText
        };
        v.exportText_ = exportText(v.sections);
        return v;
    }

    var PAGES = {
        Q41: {
            id: 'Q41',
            title: '召回档',
            plan: 'L30-CA5',
            engine: { global: 'LonShaMemoryModePage', part: 'buildView', file: 'memory-mode-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到召回档（不是「一档都没有」）。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '当前档', value: view.summary.mode || '(未读到)' },
                        { label: '档名', value: view.summary.label || '(无)' },
                        { label: '可选档数', value: view.summary.count },
                        { label: '预览改写键', value: view.summary.changes }
                    ],
                    sections: [
                        { kind: 'note', title: '现在落在哪一档', text: s.current.text },
                        { kind: 'table', title: '四档清单', columns: [{ key: 'id', label: '档' }, { key: 'label', label: '名字' }, { key: 'latency', label: '延迟' }, { key: 'keys', label: '会写的键' }], rows: s.catalog.rows, emptyText: s.catalog.text },
                        { kind: 'note', title: '预览', text: s.preview.text },
                        { kind: 'table', title: '改写清单', columns: [{ key: 'key', label: '键' }, { key: 'from', label: '现在' }, { key: 'to', label: '改为' }], rows: s.preview.rows, emptyText: s.preview.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'apply', label: '切到选中的档（真写 + 写后自查）' },
                        { id: 'save-snapshot', label: '落盘当前档位读数' },
                        { id: 'save-export', label: '落盘召回档导出' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var e = objOf(env) || {};
                var mm = mmOf();
                if (!mm) return Promise.resolve({ ok: false, persisted: false, reason: 'module-absent' });
                if (actId === 'apply') {
                    var cfg = cfgOf(e);
                    if (!cfg) return Promise.resolve({ ok: false, persisted: false, reason: 'config-not-supplied' });
                    var want = textOf(e.mode);
                    if (!want) return Promise.resolve({ ok: false, persisted: false, reason: 'mode-not-supplied' });
                    var cur = {};
                    try { cur = cfg.read() || {}; }
                    catch (err) { return Promise.resolve({ ok: false, persisted: false, reason: 'config-read-threw', detail: textOf(err && err.message) }); }
                    var before = '';
                    try { before = textOf(mm.modeOf(cur)); } catch (err2) { before = ''; }
                    var res = null;
                    try { res = mm.applyMode(want, cur, function (k, v) { cfg.write(k, v); }); }
                    catch (err3) { return Promise.resolve({ ok: false, persisted: false, reason: 'apply-threw', detail: textOf(err3 && err3.message) }); }
                    if (!res || res.ok !== true) return Promise.resolve({ ok: false, persisted: false, reason: textOf(res && res.reason) || 'apply-failed', before: before });
                    var saveError = null;
                    if (typeof cfg.save === 'function') {
                        try { cfg.save(); } catch (err4) { saveError = textOf(err4 && err4.message); }
                    }
                    /* 写完必须再读一次：applyMode 只报 modeBefore，落档只能由反推算。 */
                    var after = '';
                    var afterReadError = null;
                    try { after = textOf(mm.modeOf(cfg.read() || {})); } catch (err5) { afterReadError = textOf(err5 && err5.message); }
                    var planId = textOf(res.plan && res.plan.id);
                    var persisted = (saveError === null) && (after === planId);
                    return Promise.resolve({
                        ok: true, persisted: persisted, changed: Number(res.changed) || 0,
                        before: before, after: after, expected: planId,
                        saveError: saveError, afterReadError: afterReadError,
                        conflict: !!(after !== planId),
                        receipt: (typeof mm.receiptLine === 'function') ? textOf(mm.receiptLine(res)) : ''
                    });
                }
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var view = buildView(e);
                if (view.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.blockers });
                var ex = view.exportText_;
                if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q41', {
                        snapshot: { at: Date.now(), mode: view.summary.mode, label: view.summary.label, isCustom: view.summary.isCustom }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, mode: view.summary.mode, write: w }; });
                }
                if (actId === 'save-export') {
                    return Promise.resolve(S.write(plugin, 'Q41', {
                        export: { at: Date.now(), bytes: ex.length, mode: view.summary.mode }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w }; });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        catalogSection: catalogSection,
        currentSection: currentSection,
        previewSection: previewSection,
        exportText: exportText,
        PAGES: PAGES
    });
});