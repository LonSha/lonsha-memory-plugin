/* ============================================================
 * chatlog-import-page.js — [L30-FA11] 聊天记录导入（Q59）
 * ------------------------------------------------------------
 * 【这一页做什么】把一坨聊天记录摊成三张表：分段、重复、映射预演。
 *   玩家先看清「会变成哪几条记忆」，再决定要不要写；本页自己不写。
 *
 * 【四道闸】
 *   (1) **没归到人的行单列**：不假装成「未知角色」的台词，也不静默丢掉。
 *   (2) **重复段不进映射表**：页面上分两边，重复那条只写「重复自哪一段」。
 *   (3) **预演不是结果**：文案只说「会创建」，不说「已创建」（本页没有写口）。
 *   (4) **同一份记录导两遍不产生新段**：已在记忆里的归一文本由 known 挡掉。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaChatlogImportPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa11';
    var PAGE_ID = 'Q59';

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaChatlogImport) return globalThis.LonShaChatlogImport;
            if (typeof window !== 'undefined' && window.LonShaChatlogImport) return window.LonShaChatlogImport;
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

    function curOf(env) { return objOf((objOf(env) || {}).current) || {}; }
    function textOfEnv(env) {
        var e = objOf(env) || {};
        if (typeof e.text === 'string') return e.text;
        return textOf(curOf(e).text);
    }
    function knownOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.known)) return e.known;
        return listOf(curOf(e).known);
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
        var text = textOfEnv(env);
        var known = knownOf(env);
        var view = { kernel: !!K, text: text, known: known, result: null, undoResult: null, receipt: lastReceiptOf(env), face: '', line: '' };
        if (!K) {
            view.face = 'kernel-absent';
            view.line = '读不到 chatlog-import.js，本页导不了——不是「没有新内容」';
            return view;
        }
        var r = K.plan({ text: text, known: known });
        view.result = r;
        view.face = r.face;
        view.line = K.stateLine(r);
        view.undoResult = K.undo(r);
        return view;
    }

    function parseSection(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        var rows = [
            { key: '行数', value: fmt(c.lines) },
            { key: '空行', value: fmt(c.blank) },
            { key: '没归到人', value: fmt(c.loose) },
            { key: '分段', value: fmt(c.segments) },
            { key: '总字数', value: fmt(c.chars) }
        ];
        return { rows: rows, text: textOf(v.line) };
    }

    function segmentSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.segments).map(function (s) {
            return {
                id: textOf(s.id), speaker: textOf(s.speaker), lines: textOf(s.lines), chars: textOf(s.chars),
                floor: textOf(s.floor), state: textOf(s.duplicateOf) ? '重复' : '新段'
            };
        });
        return { rows: rows, text: rows.length ? ('分段 ' + rows.length + ' 段（同一人连着的几行算一段）') : '一段都没分出来' };
    }

    function dupSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.duplicates).map(function (d) {
            return {
                id: textOf(d.id), floor: textOf(d.floor),
                origin: textOf(d.origin) === 'memory' ? '记忆里已有' : ('重复自 ' + textOf(d.duplicateOf))
            };
        });
        return { rows: rows, text: rows.length ? ('挡掉的 ' + rows.length + ' 段：它们不进映射表') : '没有重复段' };
    }

    function looseSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.loose).map(function (x) { return { line: textOf(x.line), text: textOf(x['text']) }; });
        return { rows: rows, text: rows.length ? ('没归到人的 ' + rows.length + ' 行：不假装成台词，原样列出') : '每一行都归到了人' };
    }

    function mappingSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.mapping).map(function (m) {
            return { id: textOf(m.id), speaker: textOf(m.speaker), floor: textOf(m.floor), chars: textOf(m.chars), preview: textOf(m.preview) };
        });
        return { rows: rows, text: rows.length ? ('会创建 ' + rows.length + ' 条记忆（预演：还没写）') : '不会创建任何东西' };
    }

    function undoSection(v) {
        var u = objOf(v.undoResult);
        if (!u) return { text: '没有可撤的预演', rows: [] };
        var rows = [
            { key: '要撤的条数', value: String(listOf(u.restored).length) },
            { key: '要撤的字数', value: textOf(u.restoredChars) },
            { key: '原因', value: textOf(u.reason) }
        ];
        var text = u.reason === 'nothing-to-undo'
            ? '没有东西要撤：这份记录一条新的都没带来'
            : ('如果真写了，撤回要撤这 ' + listOf(u.restored).length + ' 条（本页只列单，不动手）');
        return { text: text, rows: rows };
    }

    function verifySection(v) {
        var K = kernelOf();
        var r = objOf(v.result);
        if (!K || !r) return { text: '没有可自证的读数', ok: null, rows: [] };
        var out = K.verify(r);
        var uo = K.verifyUndo(r, objOf(v.undoResult));
        var problems = listOf(out.problems).concat(listOf(uo.problems));
        return {
            text: problems.length ? ('自证不过：' + problems.join('；')) : '自证通过：分段 / 去重 / 映射 / 字数四本账互相对得上，撤销单也恰好是新建的那批',
            ok: problems.length === 0,
            rows: problems.map(function (p, i) { return { key: 'p' + (i + 1), why: p }; })
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份导入预演回执（只含计数与段 id）',
            rows: [
                { key: '分段', value: fmt(rc.segments) },
                { key: '会创建', value: fmt(rc.created) },
                { key: '重复', value: fmt(rc.duplicates) },
                { key: '没归到人', value: fmt(rc.loose) },
                { key: '状态', value: fmt(rc.face) }
            ]
        };
    }

    function reportText(v) {
        var K = kernelOf();
        var r = objOf(v.result);
        return (K && r) ? K.exportText(r) : '—（还没有读数）';
    }

    function receiptOf(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        return {
            segments: textOf(c.segments), created: textOf(c.created), duplicates: textOf(c.duplicates),
            loose: textOf(c.loose), face: textOf(v.face),
            createdIds: listOf(r.mapping).map(function (m) { return textOf(m.id); })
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
        return { plugin: plugin, text: o.text, known: o.known, current: o.current, lastReceipt: o.lastReceipt };
    }

    function actPreview(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face, face: v.face,
            counts: objOf(r.counts) || null,
            created: listOf(r.mapping).map(function (m) { return textOf(m.id); }),
            duplicates: listOf(r.duplicates).map(function (d) { return textOf(d.id); }),
            text: textOf(v.line)
        };
    }

    function actUndoList(env) {
        var v = buildView(env);
        var u = objOf(v.undoResult) || {};
        return Promise.resolve({
            ok: u.ok === true, persisted: false, reason: textOf(u.reason),
            restored: listOf(u.restored), restoredChars: textOf(u.restoredChars), face: v.face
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
        Q59: {
            id: PAGE_ID,
            title: '聊天记录导入',
            plan: 'L30-FA11',
            engine: { global: 'LonShaChatlogImport', part: 'plan', file: 'chatlog-import.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(envOf(env.plugin, {
                    text: env.text, known: env.known, current: env.current, lastReceipt: env.lastReceipt
                }));
                var K = kernelOf();
                if (!K) {
                    return kit.blank('absent', this.title, textOf(v.line), [
                        '这一页只做预演：不删、不改、不替玩家决定要不要导。'
                    ]);
                }
                var s1 = parseSection(v);
                var s2 = segmentSection(v);
                var s3 = dupSection(v);
                var s4 = looseSection(v);
                var s5 = mappingSection(v);
                var s6 = undoSection(v);
                var s7 = verifySection(v);
                var s8 = receiptSection(v);
                var c = objOf(objOf(v.result) || {}) .counts ? objOf((objOf(v.result) || {}).counts) : {};
                if (v.face === 'absent') {
                    return kit.page({
                        title: this.title,
                        kpis: [{ label: '文本', value: '未载入' }, { label: '分段', value: '-' }],
                        sections: [
                            { kind: 'note', title: '没有文本可导', text: textOf(v.line) },
                            { kind: 'note', title: '为什么不自己找聊天记录', text: '聊天文本只能由玩家或宿主给进来；本页不去读聊天库，也不把「没给」写成「没有新内容」。' }
                        ],
                        notes: [textOf(v.line)],
                        actions: [{ id: 'preview', act: 'preview', label: '只预演一遍（只读）' }]
                    });
                }
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '分段', value: fmt(c.segments) },
                        { label: '会创建', value: fmt(c.created) },
                        { label: '重复', value: fmt(c.duplicates) },
                        { label: '没归到人', value: fmt(c.loose) },
                        { label: '自证', value: s7.ok === true ? '通过' : (s7.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.line) },
                        { kind: 'note', title: '解析概览', text: '行数 / 空行 / 没归到人 / 分段 / 字数' },
                        {
                            kind: 'table', title: '解析读数',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s1.rows, emptyText: '（没有读数）'
                        },
                        { kind: 'note', title: '分段', text: s2.text },
                        {
                            kind: 'table', title: '逐段',
                            columns: [{ key: 'id', label: '段' }, { key: 'speaker', label: '说话人' }, { key: 'lines', label: '行' }, { key: 'chars', label: '字' }, { key: 'floor', label: '序' }, { key: 'state', label: '判定' }],
                            rows: s2.rows, emptyText: '（一段都没分出来）'
                        },
                        { kind: 'note', title: '重复', text: s3.text },
                        {
                            kind: 'table', title: '挡掉的段',
                            columns: [{ key: 'id', label: '段' }, { key: 'floor', label: '序' }, { key: 'origin', label: '来源' }],
                            rows: s3.rows, emptyText: '（没有重复段）'
                        },
                        { kind: 'note', title: '没归到人的行', text: s4.text },
                        {
                            kind: 'table', title: '逐行',
                            columns: [{ key: 'line', label: '行号' }, { key: 'text', label: '原文（截断）' }],
                            rows: s4.rows, emptyText: '（每一行都归到了人）'
                        },
                        { kind: 'note', title: '映射预演', text: s5.text },
                        {
                            kind: 'table', title: '会创建的条目（预演）',
                            columns: [{ key: 'id', label: '段' }, { key: 'speaker', label: '说话人' }, { key: 'floor', label: '序' }, { key: 'chars', label: '字' }, { key: 'preview', label: '开头' }],
                            rows: s5.rows, emptyText: '（不会创建任何东西）'
                        },
                        { kind: 'note', title: '撤销单', text: s6.text },
                        {
                            kind: 'table', title: '撤销读数',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s6.rows, emptyText: '（无事可撤）'
                        },
                        { kind: 'note', title: '自证', text: s7.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s7.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '回执', text: s8.text },
                        {
                            kind: 'table', title: '最近一次落盘',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s8.rows, emptyText: '（还没落过盘）'
                        },
                        { kind: 'note', title: '报告', text: reportText(v) }
                    ],
                    notes: [textOf(v.line)],
                    actions: [
                        { id: 'preview', act: 'preview', label: '只预演一遍（只读）' },
                        { id: 'undo-list', act: 'undo-list', label: '列一份撤销单（只读）' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份预演回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'preview') return Promise.resolve(actPreview(env));
                if (actId === 'undo-list') return actUndoList(env);
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, textOfEnv: textOfEnv, knownOf: knownOf,
        lastReceiptOf: lastReceiptOf, buildView: buildView, parseSection: parseSection,
        segmentSection: segmentSection, dupSection: dupSection, looseSection: looseSection,
        mappingSection: mappingSection, undoSection: undoSection, verifySection: verifySection,
        receiptSection: receiptSection, reportText: reportText, persistResult: persistResult, PAGES: PAGES
    });
}));
