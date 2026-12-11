/* ============================================================
 * redaction-presets-page.js — [L30-FA16] 分享脱敏预设（Q64）
 * ------------------------------------------------------------
 * 【这一页做什么】给一批要分享出去的行，挑一套具名脱敏预设，把每条规则的
 *   命中次数、脱敏后的样子、以及「改完再扫一遍还在不在」的残留一次摊开。
 *
 * 【四道闸】
 *   (1) **没选预设就不动文本**：只列对照表，face 是 unchosen，不是「已脱敏」。
 *   (2) **命中要能对账**：逐行命中 = 逐规则命中之和；合计 = 逐行之和。
 *   (3) **残留要翻红**：改完再扫到原 needle / 还有数字，face 直接是 leaked，
 *       不许打上「已脱敏」的标记就过关。
 *   (4) **回执只写账**：face / 预设 id / 计数 / 残留 needle，不抄行正文。
 *
 * 【边界（诚实）】只查完整残留；被截成半截的名字、同音/缩写查不出来。
 * 【确定性】不读时钟、不用随机数、不用正则；不写任何记忆（applied 恒 false）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaRedactionPresetsPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa16';
    var PAGE_ID = 'Q64';
    var PREVIEW_CHARS = 1200;
    var RECEIPT_NEEDLE_CAP = 20;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function fmt(v) { return v === null || v === undefined ? '未给' : String(v); }
    function clip(s, n) {
        var t = textOf(s);
        if (t.length <= n) return t;
        return t.slice(0, n) + '…（预览截断，导出拿全文）';
    }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaRedactionPresets) return globalThis.LonShaRedactionPresets;
            if (typeof window !== 'undefined' && window.LonShaRedactionPresets) return window.LonShaRedactionPresets;
        } catch (e) { /* 缺席 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }

    function curOf(env) { var e = objOf(env) || {}; return objOf(e.current) || {}; }

    function presetsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.presets)) return e.presets;
        var c = curOf(e);
        if (Array.isArray(c.presets)) return c.presets;
        if (Array.isArray(c.ruleSets)) return c.ruleSets;
        return undefined;
    }
    function rowsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.rows)) return e.rows;
        var c = curOf(e);
        if (Array.isArray(c.rows)) return c.rows;
        if (Array.isArray(c.memories)) return c.memories;
        return undefined;
    }
    function fieldOf(env, name) {
        var e = objOf(env) || {};
        if (e[name] !== undefined) return e[name];
        var c = curOf(e);
        if (c[name] !== undefined) return c[name];
        return undefined;
    }

    function lastReceiptOf(env) {
        var e = objOf(env) || {};
        var r = objOf(e.lastReceipt);
        if (r) return r;
        var S = storeOf();
        if (!S || !e.plugin) return null;
        try {
            var page = S.read(e.plugin, PAGE_ID);
            if (page && typeof page.then === 'function') return null;
            return objOf(page) ? objOf(page.receipt) : null;
        } catch (err) { return null; }
    }

    function buildView(env) {
        var K = kernelOf();
        var e = objOf(env) || {};
        var presets = presetsOf(e);
        var rows = rowsOf(e);
        var view = {
            kernel: !!K, presets: presets, rows: rows,
            preset: fieldOf(e, 'preset'),
            result: null, check: null, exportMd: '', face: '', text: '',
            receipt: lastReceiptOf(e),
            touched: { presets: Array.isArray(presets), rows: Array.isArray(rows) }
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 redaction-presets.js，本页算不了脱敏——不是「原文本来就干净」';
            return view;
        }
        var r = K.plan({ presets: presets, rows: rows, preset: view.preset });
        view.result = r;
        view.face = r.face;
        view.text = textOf(r.why);
        if (view.touched.presets && view.touched.rows) {
            view.check = K.verify(r, presets, rows, view.preset);
            view.exportMd = K.exportText(r, { format: 'md' });
        }
        return view;
    }

    function statusSection(v) {
        var r = objOf(v.result) || {};
        return {
            text: textOf(v.text),
            rows: [
                { key: '预设', value: r.preset ? textOf(r.preset) : '没选' },
                { key: '预设表', value: v.touched.presets ? (String(listOf(v.presets).length) + ' 套') : '没给' },
                { key: '这批行', value: v.touched.rows ? String(listOf(v.rows).length) : '没给' },
                { key: '上限内参与', value: fmt(numOf(r.counts ? r.counts.rows : 0)) + (numOf(r.droppedRows) ? ('（另有 ' + r.droppedRows + ' 行被上限截掉）') : '') }
            ]
        };
    }

    function presetSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.presets).map(function (p) {
            return {
                id: textOf(p.id) + (p.chosen ? '（已选）' : ''),
                label: textOf(p.label),
                ruleCount: fmt(numOf(p.ruleCount)),
                kinds: textOf(listOf(p.kinds).join(' / '))
            };
        });
        var text = rows.length
            ? ('每套预设是一串可点名的规则；被选中的那套会对这批行逐条跑一遍')
            : '一套预设都没有（这不等于「没有东西要脱」）';
        return { text: text, rows: rows };
    }

    function hitSection(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        return {
            text: '命中 ' + fmt(numOf(c.hitTotal)) + ' 处；残留查漏 ' + fmt(numOf(c.leaked)) + ' 处（残留不是 0 就不叫脱敏完成）',
            rows: [
                { key: '换名', value: fmt(numOf(c.maskHits)) },
                { key: '去字', value: fmt(numOf(c.dropHits)) },
                { key: '数字', value: fmt(numOf(c.digitHits)) },
                { key: '截断', value: fmt(numOf(c.truncations)) },
                { key: '脱过的行', value: fmt(numOf(c.redactedRows)) },
                { key: '本来就干净', value: fmt(numOf(c.cleanRows)) }
            ]
        };
    }

    function rowSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.rows).map(function (x) {
            return { id: textOf(x.id), hits: fmt(numOf(x.hits)), text: textOf(x.preview) };
        });
        var text = rows.length
            ? ('逐行给脱敏后的样子（预览最多 ' + numOf(r.previewCap) + ' 字）；命中 0 的行是原文本来就没这套规则要找的东西')
            : '还没有逐行读数（先选一套预设）';
        return { text: text, rows: rows };
    }

    function leakSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.leaks).map(function (x) {
            return { id: textOf(x.id), kind: textOf(x.kind), needle: textOf(x.needle) };
        });
        var text = rows.length
            ? ('改完再扫一遍还在：这些 needle 没被真正换掉（常见原因：占位符里又写了原名、规则顺序反了、needle 相互包含）' +
               (r.leakTruncated ? '（只列前 ' + rows.length + ' 条）' : ''))
            : '残留查漏为零——按这套规则跑完，完整 needle 一处都不剩（边界：半截名、同音、缩写查不出来）';
        return { text: text, rows: rows };
    }

    function verifySection(v) {
        var chk = objOf(v.check);
        if (!chk) return { text: '没有可自证的读数', ok: null, mode: '', rows: [] };
        var modeText = chk.mode === 'recomputed'
            ? '拿了预设与原始行重算再逐行对'
            : (chk.mode === 'internal' ? '只验了账平（没给预设或原始行，**验不了内容**）' : '没跑自证');
        var text = chk.ok
            ? ('自证通过：' + modeText + '，覆盖 ' + fmt(chk.checked) + ' 项')
            : ('自证不过（' + modeText + '）：' + listOf(chk.problems).join('；'));
        return {
            text: text, ok: chk.ok === true, mode: textOf(chk.mode),
            rows: listOf(chk.problems).map(function (p, i) { return { key: 'p' + (i + 1), why: textOf(p) }; })
        };
    }

    function exportSection(v) {
        var md = textOf(v.exportMd);
        if (!md) return { text: '还没跑出读数，没有可导出的结果', preview: '' };
        return {
            text: 'md 导出预览（前 ' + PREVIEW_CHARS + ' 字；tsv 走导出动作拿全文）',
            preview: clip(md, PREVIEW_CHARS)
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份脱敏回执（只含状态 / 预设 id / 计数 / 残留 needle，不含行正文）',
            rows: [
                { key: '状态', value: fmt(rc.face) },
                { key: '预设', value: fmt(rc.preset) },
                { key: '行', value: fmt(rc.rows) },
                { key: '命中', value: fmt(rc.hitTotal) },
                { key: '残留', value: fmt(rc.leaked) },
                { key: '残留 needle', value: listOf(rc.needles).length ? listOf(rc.needles).join('、') : '（无）' }
            ]
        };
    }

    function receiptOf(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        var needles = listOf(r.leaks).map(function (x) { return textOf(x.needle); }).slice(0, RECEIPT_NEEDLE_CAP);
        return {
            face: textOf(v.face),
            preset: textOf(r.preset),
            rows: textOf(numOf(c.rows)), redactedRows: textOf(numOf(c.redactedRows)),
            hitTotal: textOf(numOf(c.hitTotal)), maskHits: textOf(numOf(c.maskHits)),
            digitHits: textOf(numOf(c.digitHits)), truncations: textOf(numOf(c.truncations)),
            leaked: textOf(numOf(c.leaked)), needles: needles,
            needlesTruncated: numOf(c.leaked) > needles.length
        };
    }

    function persistResult(plugin, receipt) {
        var S = storeOf();
        if (!S || !plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
        var w = null;
        try { w = S.write(plugin, PAGE_ID, { receipt: receipt }); }
        catch (err) { return Promise.resolve({ ok: false, persisted: false, reason: 'store-threw:' + textOf(err && err.message) }); }
        return Promise.resolve(w).then(function (r0) {
            return { ok: !!(r0 && r0.ok), persisted: !!(r0 && r0.persisted), reason: textOf(r0 && r0.reason) || 'stored' };
        }, function (err) {
            return { ok: false, persisted: false, reason: 'store-rejected:' + textOf(err && err.message) };
        });
    }

    function envOf(plugin, value) {
        var o = objOf(value) || {};
        return {
            plugin: plugin, presets: o.presets, rows: o.rows, preset: o.preset,
            current: o.current, lastReceipt: o.lastReceipt
        };
    }

    function actRedact(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        var chk = objOf(v.check) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face, face: v.face,
            preset: textOf(r.preset) || '', rows: numOf(c.rows),
            hitTotal: numOf(c.hitTotal), maskHits: numOf(c.maskHits),
            digitHits: numOf(c.digitHits), leaked: numOf(c.leaked),
            verified: chk.ok === true, mode: textOf(chk.mode),
            text: textOf(v.text)
        };
    }

    function actExport(env, format) {
        var K = kernelOf();
        var v = buildView(env);
        var r = objOf(v.result);
        if (!K || !r) return Promise.resolve({ ok: false, persisted: false, reason: textOf(v.face) || 'kernel-absent', format: format });
        var t = K.exportText(r, { format: format });
        return Promise.resolve({
            ok: true, persisted: false, reason: 'exported', format: format,
            chars: t.length, text: t, face: v.face
        });
    }

    function actSaveReceipt(env) {
        var v = buildView(env);
        var rc = receiptOf(v);
        return persistResult(env.plugin, rc).then(function (w) {
            return { ok: !!(w && w.ok), persisted: !!(w && w.persisted), reason: textOf(w && w.reason), receipt: rc, face: v.face };
        });
    }

    var PAGES = {
        Q64: {
            id: PAGE_ID,
            title: '分享脱敏预设',
            plan: 'L30-FA16',
            engine: { global: 'LonShaRedactionPresets', part: 'plan', file: 'redaction-presets.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(envOf(env.plugin, {
                    presets: env.presets, rows: env.rows, preset: env.preset,
                    current: env.current, lastReceipt: env.lastReceipt
                }));
                if (v.face === 'kernel-absent') {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只算脱敏：不改写任何记忆（applied 恒 false），也不自己读时钟。'
                    ]);
                }
                var s0 = statusSection(v);
                var s1 = presetSection(v);
                var s2 = hitSection(v);
                var s3 = rowSection(v);
                var s4 = leakSection(v);
                var s5 = verifySection(v);
                var s6 = exportSection(v);
                var s7 = receiptSection(v);

                if (v.face === 'absent' || v.face === 'broken' || v.face === 'empty') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '状态', value: textOf(v.face) },
                            { label: '预设', value: v.touched.presets ? String(listOf(v.presets).length) : '没给' },
                            { label: '行', value: v.touched.rows ? String(listOf(v.rows).length) : '没给' }
                        ],
                        sections: [
                            { kind: 'note', title: '算不了', text: textOf(v.text) },
                            {
                                kind: 'table', title: '这批与预设',
                                columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                                rows: s0.rows, emptyText: '（无）'
                            },
                            {
                                kind: 'note', title: '为什么缺这些就不算',
                                text: '没有预设、没有这批行、预设没有 id 或 id 重复、某套预设零规则、规则类型不认识、mask/drop 缺 needle、占位符与原文相同、截断长度不是正数——这些都说明规则集没对齐，此时「已脱敏」是空的。'
                            }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'redact', act: 'redact', label: '再算一遍（只读）' }]
                    });
                }

                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '预设', value: textOf(objOf(v.result) && objOf(v.result).preset) || '没选' },
                        { label: '行', value: fmt(numOf(objOf(v.result) && objOf(v.result).counts ? v.result.counts.rows : 0)) },
                        { label: '命中', value: fmt(numOf(objOf(v.result) && objOf(v.result).counts ? v.result.counts.hitTotal : 0)) },
                        { label: '残留', value: fmt(numOf(objOf(v.result) && objOf(v.result).counts ? v.result.counts.leaked : 0)) },
                        { label: '自证', value: s5.ok === true ? '通过' : (s5.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        {
                            kind: 'table', title: '这批与预设',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s0.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '预设表', text: s1.text },
                        {
                            kind: 'table', title: '可选预设',
                            columns: [
                                { key: 'id', label: '预设' }, { key: 'label', label: '说明' },
                                { key: 'ruleCount', label: '规则数' }, { key: 'kinds', label: '规则类型' }
                            ],
                            rows: s1.rows, emptyText: '（一套都没有）'
                        },
                        { kind: 'note', title: '命中', text: s2.text },
                        {
                            kind: 'table', title: '逐类命中',
                            columns: [{ key: 'key', label: '类' }, { key: 'value', label: '次数' }],
                            rows: s2.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '逐行预览', text: s3.text },
                        {
                            kind: 'table', title: '脱敏后的样子',
                            columns: [{ key: 'id', label: '行' }, { key: 'hits', label: '命中' }, { key: 'text', label: '脱敏后' }],
                            rows: s3.rows, emptyText: '（还没有逐行读数）'
                        },
                        { kind: 'note', title: '残留查漏', text: s4.text },
                        {
                            kind: 'table', title: '还在的 needle',
                            columns: [{ key: 'id', label: '行' }, { key: 'kind', label: '类' }, { key: 'needle', label: '残留' }],
                            rows: s4.rows, emptyText: '（一处都不剩）'
                        },
                        { kind: 'note', title: '自证', text: s5.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s5.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '导出', text: s6.text },
                        { kind: 'note', title: '导出预览', text: s6.preview },
                        { kind: 'note', title: '回执', text: s7.text },
                        {
                            kind: 'table', title: '最近一次落盘',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s7.rows, emptyText: '（还没落过盘）'
                        },
                        { kind: 'note', title: '边界', text: '只查完整残留：被截成半截的名字、同音、缩写、中间插空格的写法都查不出来。查漏保证的是「这套规则真跑过了」，不是「保证匿名」。' }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'redact', act: 'redact', label: '只算一遍（只读）' },
                        { id: 'export-tsv', act: 'export-tsv', label: '导出 tsv' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份脱敏回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'redact') return Promise.resolve(actRedact(env));
                if (actId === 'export-tsv') return actExport(env, 'tsv');
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, PREVIEW_CHARS: PREVIEW_CHARS,
        presetsOf: presetsOf, rowsOf: rowsOf, lastReceiptOf: lastReceiptOf, buildView: buildView,
        statusSection: statusSection, presetSection: presetSection, hitSection: hitSection,
        rowSection: rowSection, leakSection: leakSection, verifySection: verifySection,
        exportSection: exportSection, receiptSection: receiptSection,
        receiptOf: receiptOf, persistResult: persistResult, PAGES: PAGES
    });
}));