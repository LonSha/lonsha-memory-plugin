/* ============================================================
 * long-term-digest-page.js — [L30-FA17] 长期摘要（Q65）
 * ------------------------------------------------------------
 * 【这一页做什么】把一窗楼层压成一份摘要，并把「每楼留了几个字、少了几个字、
 *   哪几楼因为没给权重所以没敢裁」一次摊开。玩家看到的不是「大概保留了主要内容」，
 *   而是逐楼三项账。
 *
 * 【四道闸】
 *   (1) **没预算就不压**：只列读数，face 是 broken，不猜一个预算出来。
 *   (2) **必留项装不下就报缺口**：face 是 short，正文一栏明写「这一面没有正文」，
 *       不产出半截的必留线索。
 *   (3) **折掉 ≠ 待定**：被折的是「额度不够」，待定的是「权重没给所以没敢裁」，
 *       两张表分开列，不许并成一句「部分内容已省略」。
 *   (4) **回执只写账**：face / 楼数 / 留折待定字数 / 覆盖两项 / 缺口，不抄正文。
 *
 * 【边界（诚实）】摘要只按 `salience` 排，不判断哪条「重要」；覆盖是字数与楼层两个数，
 *   可以一个高一个低。`verify` 没给原始行时只验账平，**验不了内容**。
 * 【确定性】不读时钟、不用随机数、不用正则；不写任何记忆（applied 恒 false）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaLongTermDigestPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa17';
    var PAGE_ID = 'Q65';
    var PREVIEW_CHARS = 1200;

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
            if (typeof globalThis !== 'undefined' && globalThis.LonShaLongTermDigest) return globalThis.LonShaLongTermDigest;
            if (typeof window !== 'undefined' && window.LonShaLongTermDigest) return window.LonShaLongTermDigest;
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
        if (Array.isArray(c.floors)) return c.floors;
        return undefined;
    }
    function mustKeepOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.mustKeep)) return e.mustKeep;
        var c = curOf(e);
        if (Array.isArray(c.mustKeep)) return c.mustKeep;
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
        var rows = rowsOf(e);
        var mustKeep = mustKeepOf(e);
        var budget = fieldOf(e, 'budget');
        var view = {
            kernel: !!K, rows: rows, mustKeep: mustKeep, budget: budget,
            result: null, check: null, exportMd: '', face: '', text: '',
            receipt: lastReceiptOf(e),
            touched: { rows: Array.isArray(rows), budget: budget !== undefined }
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 long-term-digest.js，本页算不了摘要——不是「这一段没什么可留」';
            return view;
        }
        var r = K.plan({ rows: rows, budget: budget, mustKeep: mustKeep });
        view.result = r;
        view.face = r.face;
        view.text = textOf(r.why);
        if (view.touched.rows && view.touched.budget) {
            view.check = K.verify(r, rows, { budget: budget, mustKeep: mustKeep });
            view.exportMd = K.exportText(r, { format: 'md' });
        }
        return view;
    }

    function statusSection(v) {
        var r = objOf(v.result) || {};
        return {
            text: textOf(v.text),
            rows: [
                { key: '状态', value: textOf(v.face) },
                { key: '预算', value: v.touched.budget ? (fmt(numOf(r.budget)) + ' 字') : '没给' },
                { key: '这批楼', value: v.touched.rows ? String(listOf(v.rows).length) : '没给' },
                { key: '必留标签', value: listOf(r.mustKeep).length ? listOf(r.mustKeep).join('、') : '（没设）' }
            ]
        };
    }

    function ledgerSection(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        return {
            text: '逐楼三项账：留下 + 折掉 + 待定 = 原字数（这一条不平就不是摘要，是丢字）',
            rows: [
                { key: '原字数', value: fmt(numOf(c.totalChars)) },
                { key: '留下', value: fmt(numOf(c.keptChars)) },
                { key: '折掉', value: fmt(numOf(c.droppedChars)) },
                { key: '待定', value: fmt(numOf(c.deferredChars)) },
                { key: '余量（没人要的额度）', value: fmt(numOf(c.spareChars)) },
                { key: '缺口（必留项差多少）', value: fmt(numOf(c.gap)) },
                { key: '楼号前缀合计', value: fmt(numOf(c.prefixChars)) },
                { key: '省略号合计', value: fmt(numOf(c.markerChars)) }
            ]
        };
    }

    function coverageSection(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        return {
            text: '两个覆盖分开报：字数覆盖高不等于楼层覆盖高（几楼很长时字数能到 0.9，楼层可能只有 0.1）',
            rows: [
                { key: '字数覆盖', value: fmt(numOf(c.coverage)) },
                { key: '楼层覆盖', value: fmt(numOf(c.rowCoverage)) },
                { key: '进了正文的楼', value: fmt(numOf(c.keptRows)) + ' / ' + fmt(numOf(c.rows)) }
            ]
        };
    }

    function rowSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.rows).map(function (x) {
            return {
                floor: textOf(x.floor), len: fmt(numOf(x.len)), kept: fmt(numOf(x.kept)),
                dropped: fmt(numOf(x.dropped)), deferred: fmt(numOf(x.deferred)),
                reason: textOf(x.reason) + (x.must ? '（必留）' : '')
            };
        });
        var text = rows.length
            ? '逐楼读数；reason 说明这楼为什么只留这一点（must / fits / cut / narrow / unweighted / over-budget）'
            : '还没有逐楼读数';
        return { text: text, rows: rows };
    }

    function digestSection(v) {
        var r = objOf(v.result) || {};
        var t = textOf(r.digestText);
        if (v.face === 'short') {
            return { text: '这一面没有正文：必留项自己就超预算，硬压成半截比没有更坏（见下面的让序）', preview: '' };
        }
        if (!t) return { text: '还没有正文（先给这批楼和一个预算）', preview: '' };
        return {
            text: '正文预览（前 ' + PREVIEW_CHARS + ' 字；md / tsv 走导出动作拿全文）',
            preview: clip(t, PREVIEW_CHARS)
        };
    }

    function dropSection(v) {
        var r = objOf(v.result) || {};
        var dropped = listOf(r.dropped).map(function (x) {
            return { id: textOf(x.id), len: fmt(numOf(x.len)), kept: fmt(numOf(x.kept)), dropped: fmt(numOf(x.dropped)), reason: textOf(x.reason) };
        });
        var deferred = listOf(r.deferred).map(function (x) {
            return { id: textOf(x.id), len: fmt(numOf(x.len)), reason: textOf(x.reason) };
        });
        var order = listOf(r.shortOrder).map(function (x) {
            return { id: textOf(x.id), len: fmt(numOf(x.len)), over: fmt(numOf(x.over)) };
        });
        return {
            droppedText: dropped.length
                ? '这些楼被折断了（额度不够）：留前多少字、少多少字都在账上'
                : '没有楼被折（这不等于「压缩无损」，看待定那栏）',
            deferredText: deferred.length
                ? '这些楼整条待定：没给权重，所以没把它们当成「最不重要」丢掉'
                : '没有待定楼',
            orderText: order.length
                ? ('必留项差 ' + fmt(numOf(r.gap)) + ' 字——要谁让：按长度降序列，over 是这一楼单独超出的量（不是让你砍这么多，是报未满足量）')
                : '',
            dropped: dropped, deferred: deferred, order: order
        };
    }

    function verifySection(v) {
        var chk = objOf(v.check);
        if (!chk) return { text: '没有可自证的读数', ok: null, mode: '', rows: [] };
        var modeText = chk.mode === 'recomputed'
            ? '拿了这批楼与预算重算再逐项对'
            : (chk.mode === 'internal' ? '只验了账平（没给这批楼或预算，**验不了内容**）' : '没跑自证');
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
            text: '已落盘一份摘要回执（只含状态 / 楼数 / 留折待定字数 / 覆盖两项 / 缺口，不含正文）',
            rows: [
                { key: '状态', value: fmt(rc.face) },
                { key: '楼', value: fmt(rc.rows) },
                { key: '留 / 折 / 待定', value: fmt(rc.keptChars) + ' / ' + fmt(rc.droppedChars) + ' / ' + fmt(rc.deferredChars) },
                { key: '缺口', value: fmt(rc.gap) },
                { key: '余量', value: fmt(rc.spareChars) },
                { key: '字数覆盖 / 楼层覆盖', value: fmt(rc.coverage) + ' / ' + fmt(rc.rowCoverage) }
            ]
        };
    }

    function receiptOf(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        return {
            face: textOf(v.face),
            rows: textOf(numOf(c.rows)),
            totalChars: textOf(numOf(c.totalChars)),
            keptChars: textOf(numOf(c.keptChars)),
            droppedChars: textOf(numOf(c.droppedChars)),
            deferredChars: textOf(numOf(c.deferredChars)),
            droppedRows: textOf(numOf(c.droppedRows)),
            deferredRows: textOf(numOf(c.deferredRows)),
            gap: textOf(numOf(r.gap)),
            spareChars: textOf(numOf(c.spareChars)),
            coverage: textOf(numOf(c.coverage)),
            rowCoverage: textOf(numOf(c.rowCoverage))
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
            plugin: plugin, rows: o.rows, budget: o.budget, mustKeep: o.mustKeep,
            current: o.current, lastReceipt: o.lastReceipt
        };
    }

    function actDigest(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        var chk = objOf(v.check) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face, face: v.face,
            rows: numOf(c.rows), budget: numOf(c.budget),
            keptChars: numOf(c.keptChars), droppedChars: numOf(c.droppedChars),
            deferredChars: numOf(c.deferredChars), spareChars: numOf(c.spareChars),
            gap: numOf(r.gap), coverage: numOf(c.coverage), rowCoverage: numOf(c.rowCoverage),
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
        Q65: {
            id: PAGE_ID,
            title: '长期摘要',
            plan: 'L30-FA17',
            engine: { global: 'LonShaLongTermDigest', part: 'plan', file: 'long-term-digest.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(envOf(env.plugin, {
                    rows: env.rows, budget: env.budget, mustKeep: env.mustKeep,
                    current: env.current, lastReceipt: env.lastReceipt
                }));
                if (v.face === 'kernel-absent') {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只算摘要：不改写任何记忆（applied 恒 false），也不自己读时钟。'
                    ]);
                }
                var s0 = statusSection(v);
                var s1 = ledgerSection(v);
                var s2 = coverageSection(v);
                var s3 = rowSection(v);
                var s4 = dropSection(v);
                var s5 = verifySection(v);
                var s6 = digestSection(v);
                var s7 = exportSection(v);
                var s8 = receiptSection(v);

                if (v.face === 'absent' || v.face === 'broken' || v.face === 'empty') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '状态', value: textOf(v.face) },
                            { label: '楼', value: v.touched.rows ? String(listOf(v.rows).length) : '没给' },
                            { label: '预算', value: v.touched.budget ? fmt(numOf(v.budget)) : '没给' }
                        ],
                        sections: [
                            { kind: 'note', title: '算不了', text: textOf(v.text) },
                            {
                                kind: 'table', title: '这批与预算',
                                columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                                rows: s0.rows, emptyText: '（无）'
                            },
                            {
                                kind: 'note', title: '为什么缺这些就不算',
                                text: '没有这楼、楼层不是严格递增整数、某一楼没有正文、权重落在 0..1 之外、预算是 0 或不是正整数——这些都说明输入没对齐，此时「已压缩」是空的。'
                            }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'digest', act: 'digest', label: '再算一遍（只读）' }]
                    });
                }

                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '状态', value: textOf(v.face) },
                        { label: '楼', value: fmt(numOf(objOf(v.result) && objOf(v.result).counts ? v.result.counts.rows : 0)) },
                        { label: '留字', value: fmt(numOf(objOf(v.result) && objOf(v.result).counts ? v.result.counts.keptChars : 0)) },
                        { label: '折 / 待定', value: fmt(numOf(objOf(v.result) && objOf(v.result).counts ? v.result.counts.droppedChars : 0)) + ' / ' + fmt(numOf(objOf(v.result) && objOf(v.result).counts ? v.result.counts.deferredChars : 0)) },
                        { label: '自证', value: s5.ok === true ? '通过' : (s5.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        {
                            kind: 'table', title: '这批与预算',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s0.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '三项账', text: s1.text },
                        {
                            kind: 'table', title: '逐项读数',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s1.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '覆盖（两个数）', text: s2.text },
                        {
                            kind: 'table', title: '覆盖读数',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s2.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '摘要正文', text: s6.text },
                        { kind: 'note', title: '正文预览', text: s6.preview || '（没有正文）' },
                        {
                            kind: 'table', title: '逐楼读数',
                            columns: [
                                { key: 'floor', label: '楼' }, { key: 'len', label: '原字数' },
                                { key: 'kept', label: '留' }, { key: 'dropped', label: '折' },
                                { key: 'deferred', label: '待定' }, { key: 'reason', label: '为什么' }
                            ],
                            rows: s3.rows, emptyText: '（还没读数）'
                        },
                        { kind: 'note', title: '被折掉的楼', text: s4.droppedText },
                        {
                            kind: 'table', title: '折掉清单',
                            columns: [
                                { key: 'id', label: '楼' }, { key: 'len', label: '原字数' },
                                { key: 'kept', label: '留' }, { key: 'dropped', label: '折' },
                                { key: 'reason', label: '为什么' }
                            ],
                            rows: s4.dropped, emptyText: '（没有被折掉的楼）'
                        },
                        { kind: 'note', title: '待定（权重没给）', text: s4.deferredText },
                        {
                            kind: 'table', title: '待定清单',
                            columns: [
                                { key: 'id', label: '楼' }, { key: 'len', label: '原字数' },
                                { key: 'reason', label: '为什么' }
                            ],
                            rows: s4.deferred, emptyText: '（没有待定楼）'
                        },
                        { kind: 'note', title: '让序（必留项装不下时）', text: s4.orderText || '（必留项装下了，没有要谁让的问题）' },
                        {
                            kind: 'table', title: '让序清单',
                            columns: [
                                { key: 'id', label: '楼' }, { key: 'len', label: '原字数' },
                                { key: 'over', label: '超出量（未满足）' }
                            ],
                            rows: s4.order, emptyText: '（没有缺口）'
                        },
                        { kind: 'note', title: '自证', text: s5.text },
                        {
                            kind: 'table', title: '自证问题',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s5.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '导出', text: s7.text },
                        { kind: 'note', title: '导出预览', text: s7.preview },
                        { kind: 'note', title: '回执', text: s8.text },
                        {
                            kind: 'table', title: '最近一次落盘',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s8.rows, emptyText: '（还没落过盘）'
                        },
                        {
                            kind: 'note', title: '边界',
                            text: '摘要只按给定的 salience 排，不判断哪条「更重要」；没给权重的楼一律进待定，不会被当成最不重要丢掉。覆盖是字数与楼层两个数，可以一个高一个低。边界之外：不查摘要正文是否「读得通顺」，也不查是否与楼层事实相符——那是摘要来源溯源与考古面的活。'
                        }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'digest', act: 'digest', label: '只算一遍（只读）' },
                        { id: 'export-tsv', act: 'export-tsv', label: '导出 tsv' },
                        { id: 'export-md', act: 'export-md', label: '导出 md' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份摘要回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'digest') return Promise.resolve(actDigest(env));
                if (actId === 'export-tsv') return actExport(env, 'tsv');
                if (actId === 'export-md') return actExport(env, 'md');
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, PREVIEW_CHARS: PREVIEW_CHARS,
        rowsOf: rowsOf, mustKeepOf: mustKeepOf, lastReceiptOf: lastReceiptOf, buildView: buildView,
        statusSection: statusSection, ledgerSection: ledgerSection, coverageSection: coverageSection,
        rowSection: rowSection, digestSection: digestSection, dropSection: dropSection,
        verifySection: verifySection, exportSection: exportSection, receiptSection: receiptSection,
        receiptOf: receiptOf, persistResult: persistResult, PAGES: PAGES
    });
}));