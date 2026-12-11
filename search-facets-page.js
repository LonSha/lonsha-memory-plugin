/* ============================================================
 * search-facets-page.js — [L30-FA13] 搜索分面（Q61）
 * ------------------------------------------------------------
 * 【这一页做什么】把「这批命中按每个字段各有多少条」摊成表（每个取值一行），
 *   缺失 / 空数组 / 多值 / 行内重复各自单独写清；选取值就收窄，收窄的每一步都留痕。
 *
 * 【四道闸】
 *   (1) **缺字段不是零**：没有这个字段的行进 `missing` 桶，不混进取值桶——
 *       否则「6 条里 1 条没层」会被读成「这 6 条只有 5 条」。
 *   (2) **多值按行计一次**：数组取值每个元素只计一次，重复的另报；
 *       桶和大于行数时必须写「这个字段是多值的」，不许让玩家以为数错了。
 *   (3) **收窄是减法**：收窄到 0 条要说「这次筛选一条也不匹配」，不是「这批没有行」；
 *       每一步 before/after 都摆出来，after 不会比 before 大。
 *   (4) **回执只写账**：face / 字段 / 取值计数 / 收窄步数 / 命中 id（截到 40），不抄记忆正文。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则；不写任何记忆（applied 恒 false）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaSearchFacetsPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa13';
    var PAGE_ID = 'Q61';
    var PREVIEW_CHARS = 1200;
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
            if (typeof globalThis !== 'undefined' && globalThis.LonShaSearchFacets) return globalThis.LonShaSearchFacets;
            if (typeof window !== 'undefined' && window.LonShaSearchFacets) return window.LonShaSearchFacets;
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

    function rowsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.rows)) return e.rows;
        var c = curOf(e);
        if (Array.isArray(c.rows)) return c.rows;
        if (Array.isArray(c.hits)) return c.hits;
        return undefined;
    }
    function fieldsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.fields)) return e.fields;
        var c = curOf(e);
        if (Array.isArray(c.fields)) return c.fields;
        return undefined;
    }
    function selectOf(env) {
        var e = objOf(env) || {};
        var s = e.select !== undefined ? e.select : curOf(e).select;
        if (s === undefined || s === null) return [];
        return Array.isArray(s) ? s : [s];
    }
    function maxValuesOf(env) {
        var e = objOf(env) || {};
        if (e.maxValues !== undefined && e.maxValues !== null) return e.maxValues;
        return curOf(e).maxValues;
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
        var rows = rowsOf(e);
        var fields = fieldsOf(e);
        var select = selectOf(e);
        var view = {
            kernel: !!K, rows: rows, fields: fields, select: select,
            maxValues: maxValuesOf(e), result: null, check: null,
            exportMd: '', face: '', text: '', receipt: lastReceiptOf(e),
            touched: { rows: Array.isArray(rows), fields: Array.isArray(fields) }
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 search-facets.js，本页分不了面——不是「一个取值都没有」';
            return view;
        }
        var r = K.plan({ rows: rows, fields: fields, select: select, maxValues: view.maxValues });
        view.result = r;
        view.face = r.face;
        view.text = K.stateLine(r);
        if (view.touched.rows && view.touched.fields) {
            view.check = K.verify(r, rows, fields, select);
            view.exportMd = K.exportText(r, { format: 'md' });
        }
        return view;
    }

    function statusSection(v) {
        return {
            text: textOf(v.text),
            rows: [
                { key: '这批行', value: v.touched.rows ? String(listOf(v.rows).length) : '没给' },
                { key: '分面字段', value: v.touched.fields ? (listOf(v.fields).map(function (f) { return textOf(f.field || f); }).join('、') || '（空）') : '没声明' },
                { key: '已选', value: listOf(v.select).length ? String(listOf(v.select).length) + ' 步' : '没选（全在）' },
                { key: '每字段取值上限', value: fmt(v.maxValues) + '（未给则 12）' }
            ]
        };
    }

    function facetSection(v) {
        var r = objOf(v.result) || {};
        var rows = [];
        var notes = [];
        var fs = listOf(r.facets);
        for (var i = 0; i < fs.length; i++) {
            var f = objOf(fs[i]) || {};
            var vals = listOf(f.values);
            for (var j = 0; j < vals.length; j++) {
                var val = objOf(vals[j]) || {};
                rows.push({
                    field: textOf(f.field),
                    value: textOf(val.value) === '' ? '（空）' : textOf(val.value),
                    kind: textOf(val.kind),
                    count: textOf(val.count),
                    id: textOf(val.id)
                });
            }
            var extra = [];
            if (numOf(f.missing)) extra.push('缺这个字段 ' + f.missing + ' 行');
            if (numOf(f.emptyArray)) extra.push('空数组 ' + f.emptyArray + ' 行');
            if (numOf(f.multiRows)) extra.push('多值 ' + f.multiRows + ' 行（每行每值只计一次）');
            if (numOf(f.dupInRow)) extra.push('行内重复 ' + f.dupInRow + ' 次（已折叠）');
            if (numOf(f.moreValues)) extra.push('另有 ' + f.moreValues + ' 个取值未列出');
            notes.push(textOf(f.field) + '：' + textOf(f.valueCount) + ' 个取值 / 计入 ' + textOf(f.countedRows) + ' 行' + (extra.length ? ('；' + extra.join('；')) : ''));
        }
        return {
            text: notes.length ? notes.join(String.fromCharCode(10)) : '没有可分的字段',
            rows: rows
        };
    }

    function narrowSection(v) {
        var r = objOf(v.result) || {};
        var nar = objOf(r.narrowed);
        if (!nar) {
            return { text: '还没分面，收窄无从谈起（不是「全都在」）', rows: [] };
        }
        var trace = listOf(nar.trace);
        var rows = trace.map(function (t) {
            return {
                field: textOf(t.field),
                ids: listOf(t.ids).join('、'),
                before: textOf(t.before),
                after: textOf(t.after)
            };
        });
        var text = trace.length
            ? ('收窄到 ' + fmt(nar.matched) + ' 条（原 ' + fmt(r.rowCount) + ' 行，剔掉 ' + fmt(nar.dropped) + ' 行）' + (numOf(nar.matched) === 0 ? '——这次筛选一条也不匹配' : ''))
            : ('没选任何取值：' + fmt(r.rowCount) + ' 行全在');
        return { text: text, rows: rows };
    }

    function verifySection(v) {
        var chk = objOf(v.check);
        if (!chk) return { text: '没有可自证的读数', ok: null, mode: '', rows: [] };
        var modeText = chk.mode === 'recomputed'
            ? '拿了原始行重算再逐项对'
            : (chk.mode === 'internal' ? '只验了账平（没给原始行，**验不了内容**）' : '没跑自证');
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
        if (!md) return { text: '还没算出分面，没有可导出的读数', preview: '' };
        return {
            text: 'md 导出预览（前 ' + PREVIEW_CHARS + ' 字；tsv 走导出动作拿全文）',
            preview: clip(md, PREVIEW_CHARS)
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份分面回执（只含状态 / 字段 / 取值计数 / 收窄步数 / 命中 id，不含记忆正文）',
            rows: [
                { key: '状态', value: fmt(rc.face) },
                { key: '这批', value: fmt(rc.rows) + ' 行 / ' + fmt(rc.fields) + ' 个字段' },
                { key: '取值数', value: fmt(rc.values) },
                { key: '命中', value: fmt(rc.matched) },
                { key: '收窄步数', value: fmt(rc.steps) },
                { key: '命中 id', value: listOf(rc.ids).length ? listOf(rc.ids).join('、') : '（无）' }
            ]
        };
    }

    function reportText(v) {
        return textOf(v.exportMd) || '—（还没有读数）';
    }

    function receiptOf(v) {
        var r = objOf(v.result) || {};
        var nar = objOf(r.narrowed) || {};
        var ids = listOf(nar.ids).slice(0, RECEIPT_ID_CAP);
        return {
            face: textOf(v.face),
            rows: textOf(r.rowCount),
            fields: textOf(listOf(r.fields).length),
            values: textOf(r.totalValues),
            matched: textOf(numOf(nar.matched)),
            dropped: textOf(numOf(nar.dropped)),
            steps: textOf(listOf(r.select).length),
            ids: ids.map(function (x) { return textOf(x); }),
            idsTruncated: listOf(nar.ids).length > ids.length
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
            plugin: plugin, rows: o.rows, fields: o.fields, select: o.select,
            maxValues: o.maxValues, current: o.current, lastReceipt: o.lastReceipt
        };
    }

    function actFacets(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        var chk = objOf(v.check) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face, face: v.face,
            rows: numOf(r.rowCount), fields: listOf(r.fields).length,
            values: numOf(r.totalValues), matched: numOf((objOf(r.narrowed) || {}).matched),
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
        Q61: {
            id: PAGE_ID,
            title: '搜索分面',
            plan: 'L30-FA13',
            engine: { global: 'LonShaSearchFacets', part: 'plan', file: 'search-facets.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(envOf(env.plugin, {
                    rows: env.rows, fields: env.fields, select: env.select,
                    maxValues: env.maxValues, current: env.current, lastReceipt: env.lastReceipt
                }));
                if (v.face === 'kernel-absent') {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只统计与收窄：不改写任何记忆（applied 恒 false）。'
                    ]);
                }
                var r = objOf(v.result) || {};
                var s0 = statusSection(v);
                var s1 = facetSection(v);
                var s2 = narrowSection(v);
                var s3 = verifySection(v);
                var s4 = exportSection(v);
                var s5 = receiptSection(v);

                if (v.face === 'absent' || v.face === 'broken' || v.face === 'empty') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '状态', value: textOf(v.face) },
                            { label: '这批', value: v.touched.rows ? String(listOf(v.rows).length) : '没给' },
                            { label: '字段', value: v.touched.fields ? String(listOf(v.fields).length) : '没声明' }
                        ],
                        sections: [
                            { kind: 'note', title: '分不了面', text: textOf(v.text) },
                            {
                                kind: 'table', title: '这批给没给',
                                columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                                rows: s0.rows, emptyText: '（无）'
                            },
                            {
                                kind: 'note', title: '为什么缺这些就不算',
                                text: '没给这批行，分面无从算起；没声明字段，就不知道该按什么分；声明里字段名重复或选择面用了没声明的字段，说明账本身有问题——先修账，不替玩家猜。'
                            }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'facets', act: 'facets', label: '再分一遍（只读）' }]
                    });
                }

                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '这批', value: fmt(r.rowCount) },
                        { label: '字段', value: fmt(listOf(r.fields).length) },
                        { label: '取值', value: fmt(r.totalValues) },
                        { label: '命中', value: fmt((objOf(r.narrowed) || {}).matched) },
                        { label: '收窄步数', value: fmt(listOf(r.select).length) },
                        { label: '自证', value: s3.ok === true ? '通过' : (s3.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        {
                            kind: 'table', title: '这批与声明',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s0.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '分面读数', text: s1.text },
                        {
                            kind: 'table', title: '每个取值各有多少条',
                            columns: [
                                { key: 'field', label: '字段' },
                                { key: 'value', label: '取值' },
                                { key: 'kind', label: '类型' },
                                { key: 'count', label: '条数' }
                            ],
                            rows: s1.rows, emptyText: '（没有取值可列）'
                        },
                        { kind: 'note', title: '收窄', text: s2.text },
                        {
                            kind: 'table', title: '收窄每一步',
                            columns: [
                                { key: 'field', label: '字段' },
                                { key: 'ids', label: '选的取值' },
                                { key: 'before', label: '之前' },
                                { key: 'after', label: '之后' }
                            ],
                            rows: s2.rows, emptyText: '（没选任何取值）'
                        },
                        { kind: 'note', title: '自证', text: s3.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s3.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '导出', text: s4.text },
                        { kind: 'note', title: '导出预览', text: s4.preview },
                        { kind: 'note', title: '回执', text: s5.text },
                        {
                            kind: 'table', title: '最近一次落盘',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s5.rows, emptyText: '（还没落过盘）'
                        },
                        { kind: 'note', title: '报告', text: reportText(v) }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'facets', act: 'facets', label: '只分一遍面（只读）' },
                        { id: 'narrow', act: 'narrow', label: '按当前选择收窄（只读）' },
                        { id: 'clear', act: 'clear', label: '清掉选择（回全量）' },
                        { id: 'export-tsv', act: 'export-tsv', label: '导出 tsv' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份分面回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'facets') return Promise.resolve(actFacets(env));
                if (actId === 'narrow') {
                    var v = buildView(env);
                    return Promise.resolve({
                        ok: true, persisted: false, reason: 'narrowed', face: v.face,
                        matched: numOf((objOf(v.result) || {}).narrowed && (objOf(v.result) || {}).narrowed.matched),
                        steps: listOf(v.select).length,
                        text: textOf(v.text)
                    });
                }
                if (actId === 'clear') {
                    var v2 = buildView({ plugin: plugin, rows: env.rows, fields: env.fields, select: [], maxValues: env.maxValues, lastReceipt: env.lastReceipt });
                    return Promise.resolve({
                        ok: true, persisted: false, reason: 'cleared', face: v2.face,
                        rows: numOf((objOf(v2.result) || {}).rowCount),
                        text: textOf(v2.text)
                    });
                }
                if (actId === 'export-tsv') return actExport(env, 'tsv');
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, PREVIEW_CHARS: PREVIEW_CHARS,
        rowsOf: rowsOf, fieldsOf: fieldsOf, selectOf: selectOf, maxValuesOf: maxValuesOf,
        lastReceiptOf: lastReceiptOf, buildView: buildView,
        statusSection: statusSection, facetSection: facetSection, narrowSection: narrowSection,
        verifySection: verifySection, exportSection: exportSection, receiptSection: receiptSection,
        reportText: reportText, receiptOf: receiptOf, persistResult: persistResult, PAGES: PAGES
    });
}));