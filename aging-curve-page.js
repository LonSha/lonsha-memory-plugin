/* ============================================================
 * aging-curve-page.js — [L30-FA14] 记忆老化曲线（Q62）
 * ------------------------------------------------------------
 * 【这一页做什么】给定 now 与半衰期，把这一批行按年龄摊成三样东西：
 *   曲线点表（age -> 权重）、年龄分布（每段各几行）、以及**逐行点名**的冷 / 温 / 之间。
 *   另外把「没记时间」「时钟倒退」两类算不出年龄的行单独列出来，不混进分布。
 *
 * 【四道闸】
 *   (1) **不读时钟**：now 由调用方给；没给且行里没有显式 age = 算不了，明说（不是「都还新」）。
 *   (2) **算不清的行不冒充**：没记时间的行不进年龄段、不按 age=0 算满分；时钟倒退单列。
 *   (3) **冷热不合并**：冷（< coldAt）/ 温（>= warmAt）/ 之间各一档，逐行点名；
 *       全冷不能报 fresh（face 由读数推出来，不由文案决定）。
 *   (4) **回执只写账**：face / 计数 / 半衰期 / 冷行 id（截到 40），不抄记忆正文。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则；不写任何记忆（applied 恒 false）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaAgingCurvePage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa14';
    var PAGE_ID = 'Q62';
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
            if (typeof globalThis !== 'undefined' && globalThis.LonShaAgingCurve) return globalThis.LonShaAgingCurve;
            if (typeof window !== 'undefined' && window.LonShaAgingCurve) return window.LonShaAgingCurve;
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
    function numFieldOf(env, name) {
        var e = objOf(env) || {};
        if (e[name] !== undefined) return e[name];
        var c = curOf(e);
        if (c[name] !== undefined) return c[name];
        return undefined;
    }
    function bandsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.bands)) return e.bands;
        var c = curOf(e);
        if (Array.isArray(c.bands)) return c.bands;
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
        var rows = rowsOf(e);
        var view = {
            kernel: !!K, rows: rows, now: numFieldOf(e, 'now'), halfLife: numFieldOf(e, 'halfLife'),
            bands: bandsOf(e), warmAt: numFieldOf(e, 'warmAt'), coldAt: numFieldOf(e, 'coldAt'),
            points: Array.isArray(e.points) ? e.points : (Array.isArray(curOf(e).points) ? curOf(e).points : undefined),
            result: null, check: null, exportMd: '', face: '', text: '',
            receipt: lastReceiptOf(e),
            touched: { rows: Array.isArray(rows) }
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 aging-curve.js，本页算不了年龄——不是「都还很新」';
            return view;
        }
        var r = K.plan({
            rows: rows, now: view.now, halfLife: view.halfLife, bands: view.bands,
            warmAt: view.warmAt, coldAt: view.coldAt, points: view.points
        });
        view.result = r;
        view.face = r.face;
        view.text = K.stateLine(r);
        if (view.touched.rows) {
            view.check = K.verify(r, rows);
            view.exportMd = K.exportText(r, { format: 'md' });
        }
        return view;
    }

    function statusSection(v) {
        var r = objOf(v.result) || {};
        return {
            text: textOf(v.text),
            rows: [
                { key: '这批行', value: v.touched.rows ? String(listOf(v.rows).length) : '没给' },
                { key: 'now', value: r.now === null ? '没给（只按显式 age 算）' : fmt(r.now) },
                { key: '半衰期', value: fmt(r.halfLife) },
                { key: '冷 / 温 门槛', value: '< ' + fmt(r.coldAt) + ' 冷 / >= ' + fmt(r.warmAt) + ' 温' },
                { key: '年龄段', value: (listOf(r.bands).join(' / ') || '（空）') + (numOf(r.bandsDropped) ? ('（另有 ' + r.bandsDropped + ' 个被上限截掉）') : '') }
            ]
        };
    }

    function curveSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.curve).map(function (x) {
            return { age: textOf(x.age), weight: x.weight === null ? '（半衰期无效）' : textOf(x.weight) };
        });
        return {
            text: '权重 = 0.5 ^ (age / 半衰期)；半衰期越长，掉得越慢',
            rows: rows
        };
    }

    function bandSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.bandCounts).map(function (x) {
            return { band: textOf(x.band), count: textOf(x.count) };
        });
        var text = rows.length
            ? ('计入 ' + fmt(r.weighted) + ' 行分布在 ' + rows.length + ' 段；平均权重 ' + (r.avgWeight === null ? '（没有计入的行）' : fmt(r.avgWeight)))
            : '没有可计入的行（这不等于「都还很新」）';
        return { text: text, rows: rows };
    }

    function tierSection(v, tier) {
        var r = objOf(v.result) || {};
        var key = tier === 'cold' ? 'cold' : (tier === 'warm' ? 'warm' : 'middle');
        var count = tier === 'cold' ? r.coldCount : (tier === 'warm' ? r.warmCount : r.middleCount);
        var rows = listOf(r[key]).map(function (x) {
            return { id: textOf(x.id), age: textOf(x.age), weight: textOf(x.weight) };
        });
        var label = tier === 'cold' ? '冷（权重 < ' + fmt(r.coldAt) + '）' : (tier === 'warm' ? '温（权重 >= ' + fmt(r.warmAt) + '）' : '之间');
        var text = fmt(count) + ' 行' + (rowCountShown(rows, count) ? ('（下表只列 ' + rows.length + ' 行，余 ' + (numOf(count) - rows.length) + ' 行未列）') : '');
        return { text: label + '：' + text, rows: rows };
    }
    function rowCountShown(rows, count) { return numOf(count) > rows.length; }

    function unagedSection(v) {
        var r = objOf(v.result) || {};
        var rows = [];
        if (numOf(r.noAge)) rows.push({ key: '没记时间', value: fmt(r.noAge) + ' 行：' + (listOf(r.noAgeIds).join('、') || '（id 也读不出）') });
        if (numOf(r.future)) rows.push({ key: '时钟倒退', value: fmt(r.future) + ' 行：' + (listOf(r.futureIds).join('、') || '（id 也读不出）') });
        if (numOf(r.invalidRow)) rows.push({ key: '不是对象', value: fmt(r.invalidRow) + ' 行' });
        var text = rows.length
            ? '这些行算不出年龄，**没有**进上面的分布（不是 age=0，也不是「已经很久了」）'
            : '每一行都算得出年龄';
        return { text: text, rows: rows };
    }

    function verifySection(v) {
        var chk = objOf(v.check);
        if (!chk) return { text: '没有可自证的读数', ok: null, mode: '', rows: [] };
        var modeText = chk.mode === 'recomputed'
            ? '拿了原始行重算再逐项对'
            : (chk.mode === 'internal' ? '只验了账平（没给原始行，**验不了内容**）' : '没跑自证');
        var text = chk.ok
            ? ('自证通过：' + modeText + '，覆盖 ' + fmt(chk.checked) + ' 行')
            : ('自证不过（' + modeText + '）：' + listOf(chk.problems).join('；'));
        return {
            text: text, ok: chk.ok === true, mode: textOf(chk.mode),
            rows: listOf(chk.problems).map(function (p, i) { return { key: 'p' + (i + 1), why: textOf(p) }; })
        };
    }

    function exportSection(v) {
        var md = textOf(v.exportMd);
        if (!md) return { text: '还没算出曲线，没有可导出的读数', preview: '' };
        return {
            text: 'md 导出预览（前 ' + PREVIEW_CHARS + ' 字；tsv 走导出动作拿全文）',
            preview: clip(md, PREVIEW_CHARS)
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份老化回执（只含状态 / 计数 / 半衰期 / 冷行 id，不含记忆正文）',
            rows: [
                { key: '状态', value: fmt(rc.face) },
                { key: '这批', value: fmt(rc.rows) + ' 行 / 计入 ' + fmt(rc.weighted) },
                { key: '半衰期', value: fmt(rc.halfLife) },
                { key: '冷/温/之间', value: fmt(rc.cold) + ' / ' + fmt(rc.warm) + ' / ' + fmt(rc.middle) },
                { key: '平均权重', value: fmt(rc.avgWeight) },
                { key: '冷行 id', value: listOf(rc.ids).length ? listOf(rc.ids).join('、') : '（无）' }
            ]
        };
    }

    function reportText(v) {
        return textOf(v.exportMd) || '—（还没有读数）';
    }

    function receiptOf(v) {
        var r = objOf(v.result) || {};
        var ids = listOf(r.cold).map(function (x) { return textOf(x.id); }).slice(0, RECEIPT_ID_CAP);
        return {
            face: textOf(v.face),
            rows: textOf(r.rowCount), weighted: textOf(r.weighted),
            noAge: textOf(r.noAge), future: textOf(r.future),
            halfLife: textOf(r.halfLife), avgWeight: textOf(r.avgWeight),
            cold: textOf(r.coldCount), warm: textOf(r.warmCount), middle: textOf(r.middleCount),
            ids: ids,
            idsTruncated: numOf(r.coldCount) > ids.length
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
            plugin: plugin, rows: o.rows, now: o.now, halfLife: o.halfLife, bands: o.bands,
            warmAt: o.warmAt, coldAt: o.coldAt, points: o.points,
            current: o.current, lastReceipt: o.lastReceipt
        };
    }

    function actCurve(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        var chk = objOf(v.check) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face, face: v.face,
            rows: numOf(r.rowCount), weighted: numOf(r.weighted),
            cold: numOf(r.coldCount), warm: numOf(r.warmCount), middle: numOf(r.middleCount),
            noAge: numOf(r.noAge), future: numOf(r.future), avgWeight: r.avgWeight,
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
        Q62: {
            id: PAGE_ID,
            title: '记忆老化曲线',
            plan: 'L30-FA14',
            engine: { global: 'LonShaAgingCurve', part: 'plan', file: 'aging-curve.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(envOf(env.plugin, {
                    rows: env.rows, now: env.now, halfLife: env.halfLife, bands: env.bands,
                    warmAt: env.warmAt, coldAt: env.coldAt, points: env.points,
                    current: env.current, lastReceipt: env.lastReceipt
                }));
                if (v.face === 'kernel-absent') {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只按半衰期算账：不改写任何记忆（applied 恒 false），也不自己读时钟。'
                    ]);
                }
                var r = objOf(v.result) || {};
                var s0 = statusSection(v);
                var s1 = curveSection(v);
                var s2 = bandSection(v);
                var s3 = tierSection(v, 'cold');
                var s4 = tierSection(v, 'warm');
                var s5 = tierSection(v, 'middle');
                var s6 = unagedSection(v);
                var s7 = verifySection(v);
                var s8 = exportSection(v);
                var s9 = receiptSection(v);

                if (v.face === 'absent' || v.face === 'broken' || v.face === 'empty') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '状态', value: textOf(v.face) },
                            { label: '这批', value: v.touched.rows ? String(listOf(v.rows).length) : '没给' },
                            { label: '半衰期', value: fmt(r.halfLife) }
                        ],
                        sections: [
                            { kind: 'note', title: '算不了', text: textOf(v.text) },
                            {
                                kind: 'table', title: '这批与刻度',
                                columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                                rows: s0.rows, emptyText: '（无）'
                            },
                            {
                                kind: 'note', title: '为什么缺这些就不算',
                                text: '没有这批行、没有半衰期（或不是正数）、没给 now 又没有显式 age、年龄段边界不递增、warm 门槛不高于 cold 门槛——这些都说明刻度和账没对齐，此时算出来的分数是编的。'
                            }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'curve', act: 'curve', label: '再算一遍（只读）' }]
                    });
                }

                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '这批', value: fmt(r.rowCount) },
                        { label: '计入', value: fmt(r.weighted) },
                        { label: '冷', value: fmt(r.coldCount) },
                        { label: '温', value: fmt(r.warmCount) },
                        { label: '没记时间', value: fmt(r.noAge) },
                        { label: '自证', value: s7.ok === true ? '通过' : (s7.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        {
                            kind: 'table', title: '这批与刻度',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s0.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '曲线', text: s1.text },
                        {
                            kind: 'table', title: '曲线点',
                            columns: [{ key: 'age', label: 'age' }, { key: 'weight', label: '权重' }],
                            rows: s1.rows, emptyText: '（没有曲线点）'
                        },
                        { kind: 'note', title: '年龄分布', text: s2.text },
                        {
                            kind: 'table', title: '每段各几行',
                            columns: [{ key: 'band', label: '年龄段' }, { key: 'count', label: '行数' }],
                            rows: s2.rows, emptyText: '（没有计入的行）'
                        },
                        { kind: 'note', title: '冷的', text: s3.text },
                        {
                            kind: 'table', title: '冷行点名',
                            columns: [{ key: 'id', label: 'id' }, { key: 'age', label: 'age' }, { key: 'weight', label: '权重' }],
                            rows: s3.rows, emptyText: '（没有一行冷下来）'
                        },
                        { kind: 'note', title: '温的', text: s4.text },
                        {
                            kind: 'table', title: '温行点名',
                            columns: [{ key: 'id', label: 'id' }, { key: 'age', label: 'age' }, { key: 'weight', label: '权重' }],
                            rows: s4.rows, emptyText: '（没有一行还热着）'
                        },
                        { kind: 'note', title: '之间的', text: s5.text },
                        {
                            kind: 'table', title: '之间点名',
                            columns: [{ key: 'id', label: 'id' }, { key: 'age', label: 'age' }, { key: 'weight', label: '权重' }],
                            rows: s5.rows, emptyText: '（没有落在中间的）'
                        },
                        { kind: 'note', title: '算不出年龄的', text: s6.text },
                        {
                            kind: 'table', title: '没记时间 / 时钟倒退',
                            columns: [{ key: 'key', label: '类' }, { key: 'value', label: '读数' }],
                            rows: s6.rows, emptyText: '（每一行都算得出年龄）'
                        },
                        { kind: 'note', title: '自证', text: s7.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s7.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '导出', text: s8.text },
                        { kind: 'note', title: '导出预览', text: s8.preview },
                        { kind: 'note', title: '回执', text: s9.text },
                        {
                            kind: 'table', title: '最近一次落盘',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s9.rows, emptyText: '（还没落过盘）'
                        },
                        { kind: 'note', title: '报告', text: reportText(v) }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'curve', act: 'curve', label: '只算一遍（只读）' },
                        { id: 'export-tsv', act: 'export-tsv', label: '导出 tsv' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份老化回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'curve') return Promise.resolve(actCurve(env));
                if (actId === 'export-tsv') return actExport(env, 'tsv');
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, PREVIEW_CHARS: PREVIEW_CHARS,
        rowsOf: rowsOf, bandsOf: bandsOf, lastReceiptOf: lastReceiptOf, buildView: buildView,
        statusSection: statusSection, curveSection: curveSection, bandSection: bandSection,
        tierSection: tierSection, unagedSection: unagedSection, verifySection: verifySection,
        exportSection: exportSection, receiptSection: receiptSection, reportText: reportText,
        receiptOf: receiptOf, persistResult: persistResult, PAGES: PAGES
    });
}));