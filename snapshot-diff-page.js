/* ============================================================
 * snapshot-diff-page.js — [L30-FA12] 记忆快照对比（Q60）
 * ------------------------------------------------------------
 * 【这一页做什么】把两份快照摊成三张表：**新增**、**消失**、**变更（逐行逐格并排）**，
 *   再报一行「多少行没变」，最后一键导出 md / tsv。
 *
 * 【四道闸】
 *   (1) **缺一侧就不比**：只给 after 只能数出「after 有几行」，算不出「新增几行」；
 *       所以缺任一侧 = absent，并把缺的是哪一侧说出来（不是「没有差异」）。
 *   (2) **重复 / 缺 id 先修账**：行身份不明时对齐结果是猜的，一律 broken。
 *   (3) **截断只报数**：每桶最多列 maxRows 行，余下的如实报条数——不许写「就这些」。
 *   (4) **回执只写账**：face / 计数 / 截断数 / 变更行 id（截到 40 条），不抄记忆正文。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则；不写任何记忆（applied 恒 false）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaSnapshotDiffPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa12';
    var PAGE_ID = 'Q60';
    var PREVIEW_CHARS = 1400;
    var RECEIPT_ID_CAP = 40;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }
    function clip(s, n) {
        var t = textOf(s);
        if (t.length <= n) return t;
        return t.slice(0, n) + '…（预览截断，导出拿全文）';
    }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaSnapshotRowDiff) return globalThis.LonShaSnapshotRowDiff;
            if (typeof window !== 'undefined' && window.LonShaSnapshotRowDiff) return window.LonShaSnapshotRowDiff;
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

    function sideOf(env, which) {
        var e = objOf(env) || {};
        if (e[which] !== undefined && e[which] !== null) return e[which];
        var c = curOf(e);
        if (c[which] !== undefined && c[which] !== null) return c[which];
        var pair = objOf(c.pair) || objOf(e.pair) || {};
        if (pair[which] !== undefined && pair[which] !== null) return pair[which];
        return undefined;
    }

    function maxRowsOf(env) {
        var e = objOf(env) || {};
        if (e.maxRows !== undefined && e.maxRows !== null) return e.maxRows;
        var c = curOf(e);
        return c.maxRows;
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
        var before = sideOf(e, 'before');
        var after = sideOf(e, 'after');
        var view = {
            kernel: !!K, before: before, after: after, maxRows: maxRowsOf(e),
            result: null, check: null, exportMd: '', face: '', text: '',
            receipt: lastReceiptOf(e), touched: {
                beforeGiven: before !== undefined && before !== null,
                afterGiven: after !== undefined && after !== null
            }
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 snapshot-row-diff.js，本页比不了——不是「两侧一样」';
            return view;
        }
        if (!view.touched.beforeGiven || !view.touched.afterGiven) {
            var r0 = K.plan({ before: before, after: after, maxRows: view.maxRows });
            view.result = r0;
            view.face = r0.face;
            view.text = K.stateLine(r0);
            return view;
        }
        var r = K.plan({ before: before, after: after, maxRows: view.maxRows });
        view.result = r;
        view.face = r.face;
        view.text = K.stateLine(r);
        view.check = K.verify(r, before, after);
        view.exportMd = K.exportText(r, { format: 'md' });
        return view;
    }

    function statusSection(v) {
        var t = v.touched;
        return {
            text: textOf(v.text),
            rows: [
                { key: 'before', value: t.beforeGiven ? '给了' : '没给（缺这一侧就比不了）' },
                { key: 'after', value: t.afterGiven ? '给了' : '没给（缺这一侧就比不了）' },
                { key: '每桶上限', value: fmt(v.maxRows) + ' 行（未给则 200）' }
            ]
        };
    }

    function countsSection(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        return {
            text: '新增 / 消失 / 变更 / 未变 四项之和必须能对回两侧行数（自证会重算）',
            rows: [
                { key: 'before 行数', value: fmt(c.beforeRows) },
                { key: 'after 行数', value: fmt(c.afterRows) },
                { key: '新增', value: fmt(c.added) },
                { key: '消失', value: fmt(c.removed) },
                { key: '变更行', value: fmt(c.changed) },
                { key: '变更格', value: fmt(c.fields) },
                { key: '未变', value: fmt(c.unchanged) },
                { key: '没 id 的行', value: fmt(c.noId) },
                { key: '不是对象的行', value: fmt(c.invalidRows) }
            ]
        };
    }

    function addedSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(objOf(r.rows) && r.rows.added).map(function (x) {
            return { id: textOf(x.id), label: textOf(x.label) };
        });
        var rest = numOf((objOf(r.truncatedCounts) || {}).added);
        return {
            text: rows.length ? ('after 有、before 没有的 ' + fmt((objOf(r.counts) || {}).added) + ' 行' + (rest ? ('（下表只列前 ' + rows.length + ' 行，余 ' + rest + ' 行未列）') : '')) : '没有新增',
            rows: rows
        };
    }

    function removedSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(objOf(r.rows) && r.rows.removed).map(function (x) {
            return { id: textOf(x.id), label: textOf(x.label) };
        });
        var rest = numOf((objOf(r.truncatedCounts) || {}).removed);
        return {
            text: rows.length ? ('before 有、after 没有的 ' + fmt((objOf(r.counts) || {}).removed) + ' 行' + (rest ? ('（下表只列前 ' + rows.length + ' 行，余 ' + rest + ' 行未列）') : '')) : '没有消失',
            rows: rows
        };
    }

    function changedSection(v) {
        var r = objOf(v.result) || {};
        var rows = [];
        var cs = listOf(objOf(r.rows) && r.rows.changed);
        for (var i = 0; i < cs.length; i++) {
            var c = objOf(cs[i]) || {};
            var fs = listOf(c.fields);
            for (var j = 0; j < fs.length; j++) {
                var f = objOf(fs[j]) || {};
                var b = objOf(f.before) || {};
                var a = objOf(f.after) || {};
                rows.push({
                    id: textOf(c.id),
                    field: textOf(f.field) + (f.kindChanged === true ? '（类型变了）' : ''),
                    before: textOf(b.kind) + ':' + textOf(b.value),
                    after: textOf(a.kind) + ':' + textOf(a.value)
                });
            }
            if (numOf(c.moreFields)) {
                rows.push({ id: textOf(c.id), field: '（另有 ' + textOf(c.moreFields) + ' 格未列出）', before: '', after: '' });
            }
        }
        var rest = numOf((objOf(r.truncatedCounts) || {}).changed);
        var text = rows.length
            ? ('逐行逐格并排：前值是 before，后值是 after' + (rest ? ('；另有 ' + rest + ' 行变更未列出（每桶上限 ' + fmt(r.maxRows) + '）') : ''))
            : '没有改动';
        return { text: text, rows: rows };
    }

    function unchangedSection(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        var ids = listOf(r.unchangedIds);
        var text = fmt(c.unchanged) + ' 行未变' + (r.unchangedIdsTruncated ? ('（样本只列前 ' + ids.length + ' 条，余下不列）') : '');
        return {
            text: text,
            rows: ids.length ? [{ key: '样本', value: ids.join('、') }] : []
        };
    }

    function verifySection(v) {
        var chk = objOf(v.check);
        if (!chk) return { text: '没有可自证的读数', ok: null, mode: '', rows: [] };
        var modeText = chk.mode === 'recomputed'
            ? '拿了原始两侧重算再逐项对'
            : (chk.mode === 'internal' ? '只验了账平（没给原始两侧，**验不了内容**）' : '没跑自证');
        var text = chk.ok
            ? ('自证通过：' + modeText + '，逐项 ' + fmt(chk.checked) + ' 处')
            : ('自证不过（' + modeText + '）：' + listOf(chk.problems).join('；'));
        return {
            text: text, ok: chk.ok === true, mode: textOf(chk.mode),
            rows: listOf(chk.problems).map(function (p, i) { return { key: 'p' + (i + 1), why: textOf(p) }; })
        };
    }

    function exportSection(v) {
        var md = textOf(v.exportMd);
        if (!md) return { text: '两侧没齐，没有可导出的对照', preview: '' };
        return {
            text: 'md 导出预览（前 ' + PREVIEW_CHARS + ' 字；tsv 走导出动作拿全文）',
            preview: clip(md, PREVIEW_CHARS)
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份对比回执（只含状态 / 计数 / 截断数 / 变更行 id，不含记忆正文）',
            rows: [
                { key: '状态', value: fmt(rc.face) },
                { key: '新增/消失/变更', value: fmt(rc.added) + ' / ' + fmt(rc.removed) + ' / ' + fmt(rc.changed) },
                { key: '未变', value: fmt(rc.unchanged) },
                { key: '截断（增/消/变）', value: fmt(rc.truncated) },
                { key: '变更行 id', value: listOf(rc.changedIds).length ? listOf(rc.changedIds).join('、') : '（无）' }
            ]
        };
    }

    function reportText(v) {
        var r = objOf(v.result);
        if (!r || !textOf(v.exportMd)) return '—（还没有读数）';
        return textOf(v.exportMd);
    }

    function receiptOf(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        var tr = objOf(r.truncatedCounts) || {};
        var ids = listOf(objOf(r.ids) && r.ids.changed).slice(0, RECEIPT_ID_CAP);
        return {
            face: textOf(v.face),
            added: textOf(c.added), removed: textOf(c.removed), changed: textOf(c.changed),
            unchanged: textOf(c.unchanged), beforeRows: textOf(c.beforeRows), afterRows: textOf(c.afterRows),
            truncated: textOf(tr.added) + '/' + textOf(tr.removed) + '/' + textOf(tr.changed),
            capped: r.capped === true,
            changedIds: ids.map(function (x) { return textOf(x); }),
            changedIdsTruncated: listOf(objOf(r.ids) && r.ids.changed).length > ids.length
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
            plugin: plugin, before: o.before, after: o.after, current: o.current,
            pair: o.pair, maxRows: o.maxRows, lastReceipt: o.lastReceipt
        };
    }

    function actPreview(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        var chk = objOf(v.check) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face, face: v.face,
            counts: objOf(r.counts) || null,
            added: textOf(c.added), removed: textOf(c.removed), changed: textOf(c.changed),
            capped: r.capped === true,
            changedIds: listOf(objOf(r.ids) && r.ids.changed),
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
        Q60: {
            id: PAGE_ID,
            title: '记忆快照对比',
            plan: 'L30-FA12',
            engine: { global: 'LonShaSnapshotRowDiff', part: 'plan', file: 'snapshot-row-diff.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(envOf(env.plugin, {
                    before: env.before, after: env.after, current: env.current,
                    pair: env.pair, maxRows: env.maxRows, lastReceipt: env.lastReceipt
                }));
                if (v.face === 'kernel-absent') {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只对照、只导出：不改写任何记忆（applied 恒 false）。'
                    ]);
                }
                var r = objOf(v.result) || {};
                var c = objOf(r.counts) || {};
                var s0 = statusSection(v);
                var s1 = countsSection(v);
                var s2 = addedSection(v);
                var s3 = removedSection(v);
                var s4 = changedSection(v);
                var s5 = unchangedSection(v);
                var s6 = verifySection(v);
                var s7 = exportSection(v);
                var s8 = receiptSection(v);

                if (v.face === 'absent' || v.face === 'broken') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '状态', value: textOf(v.face) },
                            { label: 'before', value: v.touched.beforeGiven ? fmt(c.beforeRows) : '没给' },
                            { label: 'after', value: v.touched.afterGiven ? fmt(c.afterRows) : '没给' }
                        ],
                        sections: [
                            { kind: 'note', title: '比不了', text: textOf(v.text) },
                            {
                                kind: 'table', title: '两侧给没给',
                                columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                                rows: s0.rows, emptyText: '（无）'
                            },
                            {
                                kind: 'table', title: '账本',
                                columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                                rows: s1.rows, emptyText: '（无）'
                            },
                            { kind: 'note', title: '为什么缺一侧就不比', text: '只给 after 只能数出「after 有几行」，算不出「新增几行」——那需要知道 before 有什么。所以缺任一侧一律比不了，而不是「没有差异」。' }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'preview', act: 'preview', label: '再算一遍（只读）' }]
                    });
                }

                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '新增', value: fmt(c.added) },
                        { label: '消失', value: fmt(c.removed) },
                        { label: '变更', value: fmt(c.changed) },
                        { label: '未变', value: fmt(c.unchanged) },
                        { label: '截断', value: r.capped === true ? '有' : '无' },
                        { label: '自证', value: s6.ok === true ? '通过' : (s6.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        {
                            kind: 'table', title: '两侧',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s0.rows, emptyText: '（无）'
                        },
                        {
                            kind: 'table', title: '四项计数',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s1.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '新增', text: s2.text },
                        {
                            kind: 'table', title: '新增逐行',
                            columns: [{ key: 'id', label: 'id' }, { key: 'label', label: '摘要' }],
                            rows: s2.rows, emptyText: '（没有新增）'
                        },
                        { kind: 'note', title: '消失', text: s3.text },
                        {
                            kind: 'table', title: '消失逐行',
                            columns: [{ key: 'id', label: 'id' }, { key: 'label', label: '摘要' }],
                            rows: s3.rows, emptyText: '（没有消失）'
                        },
                        { kind: 'note', title: '变更', text: s4.text },
                        {
                            kind: 'table', title: '变更逐格并排',
                            columns: [
                                { key: 'id', label: 'id' },
                                { key: 'field', label: '字段' },
                                { key: 'before', label: 'before' },
                                { key: 'after', label: 'after' }
                            ],
                            rows: s4.rows, emptyText: '（没有改动）'
                        },
                        { kind: 'note', title: '未变', text: s5.text },
                        {
                            kind: 'table', title: '未变样本',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s5.rows, emptyText: '（没有未变的行）'
                        },
                        { kind: 'note', title: '自证', text: s6.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s6.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '导出', text: s7.text },
                        { kind: 'note', title: '导出预览', text: s7.preview },
                        { kind: 'note', title: '回执', text: s8.text },
                        {
                            kind: 'table', title: '最近一次落盘',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s8.rows, emptyText: '（还没落过盘）'
                        },
                        { kind: 'note', title: '报告', text: reportText(v) }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'preview', act: 'preview', label: '只对比一遍（只读）' },
                        { id: 'export-md', act: 'export-md', label: '导出 markdown' },
                        { id: 'export-tsv', act: 'export-tsv', label: '导出 tsv' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份对比回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'preview') return Promise.resolve(actPreview(env));
                if (actId === 'export-md') return actExport(env, 'md');
                if (actId === 'export-tsv') return actExport(env, 'tsv');
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, PREVIEW_CHARS: PREVIEW_CHARS,
        sideOf: sideOf, maxRowsOf: maxRowsOf, lastReceiptOf: lastReceiptOf,
        buildView: buildView, statusSection: statusSection, countsSection: countsSection,
        addedSection: addedSection, removedSection: removedSection, changedSection: changedSection,
        unchangedSection: unchangedSection, verifySection: verifySection, exportSection: exportSection,
        receiptSection: receiptSection, reportText: reportText, receiptOf: receiptOf,
        persistResult: persistResult, PAGES: PAGES
    });
}));