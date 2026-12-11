/* ============================================================
 * recall-citation-page.js — [L30-FA6] 召回出处台（为什么它被用上了）
 * ------------------------------------------------------------
 * 【这一页回答什么】玩家问一句，页面上要能指出「这句话是从哪几条记忆里读出来的、
 *   哪条路由带它上来的、证据是问题里的哪个词落在原文第几个字」。
 *
 * 【四道闸，一道也不省】
 *   (1) **出处必须可复核**：表里每一行都带「词项@下标」，不是一句「已引用」；
 *   (2) **没候选 ≠ 没出处**：四档各写各的话（没数据 / 问题里没词项 / 查了没落 / 真有出处），
 *       绝不把「没给数据」渲染成「它不在记忆里」；
 *   (3) **不编路由**：候选行自己没声明路由就记未声明，不替它填一个好看的名字；
 *   (4) **回执不抄正文**：落盘的只有 id / 路由 / 词项 / 计数（出处回执不是第二个正文面）。
 *
 * 【与相邻页的分工】X8 的 injection-explain 回答「为什么没被用」（七阶段归因），
 *   本页回答「被用了的那条是谁指定的」——两页互不替代。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则（词项靠逐字扫描）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaRecallCitationPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa6';
    var PAGE_ID = 'Q54';

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }
    function hasLeak(s) {
        var t = textOf(s);
        if (t.indexOf('/ho' + 'me/') >= 0) return true;
        if (t.indexOf('node_' + 'modules') >= 0) return true;
        return t.indexOf('object ' + 'Object') >= 0;
    }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaRecallCitation) return globalThis.LonShaRecallCitation;
            if (typeof window !== 'undefined' && window.LonShaRecallCitation) return window.LonShaRecallCitation;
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

    /* ---------------- 取数（只认显式注入，不从别的面板猜） ---------------- */
    function poolOf(env) {
        var e = objOf(env) || {};
        var forced = listOf(e.pool);
        if (forced.length) return forced;
        var cur = objOf(e.current) || {};
        return listOf(cur.pool);
    }
    function lastReceiptOf(env) {
        var e = objOf(env) || {};
        var r = objOf(e.lastReceipt);
        if (r) return r;
        var S = storeOf();
        var plugin = e.plugin;
        if (!S || !plugin) return null;
        try {
            var page = S.read(plugin, PAGE_ID);
            if (page && typeof page.then === 'function') return null;
            return objOf(page) ? objOf(page.receipt) : null;
        } catch (err) { return null; }
    }

    /* ---------------- 读面 ---------------- */
    function buildView(env) {
        var e = objOf(env) || {};
        var K = kernelOf();
        var pool = poolOf(env);
        var question = textOf(e.question);
        var view = {
            kernel: !!K, poolSize: pool.length, question: question, pool: pool,
            result: null, receipt: lastReceiptOf(env), text: ''
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 recall-citation.js，本页判不了——不是「没有出处」';
            return view;
        }
        if (!pool.length) {
            view.face = 'no-pool';
            view.text = '没有候选可对（不是「没有出处」，是没给数据）。';
            return view;
        }
        var r = K.ask(pool, question);
        view.result = r;
        view.face = r.face;
        view.text = K.stateLine(r);
        return view;
    }

    function tokenSection(v) {
        var r = objOf(v.result) || {};
        var toks = listOf(r.tokens);
        return {
            text: toks.length ? ('问题拆成 ' + toks.length + ' 个词项：' + toks.join(' / '))
                : '问题里没拆出词项（中文取相邻二字，英文取整词）',
            rows: toks.map(function (t, i) { return { key: 't' + (i + 1), term: t }; })
        };
    }

    function citeSection(v) {
        var r = objOf(v.result) || {};
        var cites = listOf(r.citations);
        var rows = cites.map(function (c) {
            var ev = listOf(c.matched).map(function (m) { return textOf(m.term) + '@' + textOf(m.at); }).join(' ');
            return {
                key: textOf(c.id),
                routes: listOf(c.routes).length ? listOf(c.routes).join(' & ') : '（未声明路由）',
                score: textOf(c.score),
                evidence: ev,
                preview: textOf(c.preview)
            };
        });
        var text = cites.length
            ? ('问题里的词真落在了 ' + cites.length + ' 条候选上（同一 id 只算一条）')
            : '这次一条出处都没有（原因看「四档说明」）';
        return { text: text, rows: rows };
    }

    function routeSection(v) {
        var r = objOf(v.result) || {};
        var table = listOf(r.routeTable);
        var rows = table.map(function (t) {
            return {
                key: textOf(t.route) || '（未声明）',
                count: textOf(t.count),
                ids: listOf(t.ids).join(', ')
            };
        });
        return {
            text: table.length ? ('共 ' + table.length + ' 条路由参与（同一 id 被两条路由带上来只算一条出处）')
                : '还没算出路由表（候选里没有可引用的行）',
            rows: rows
        };
    }

    function faceSection(v) {
        var r = objOf(v.result) || {};
        var lines = [];
        if (v.face === 'no-pool') {
            lines.push('没给候选：此时说「没有出处」是错的，只能报「没数据」');
        } else if (v.face === 'kernel-absent') {
            lines.push('内核缺席：判不了不等于干净');
        } else if (v.face === 'empty-question') {
            lines.push('问题里没有一个可比对的词项 —— 这不算「查了没有」，是「没东西可查」');
        } else if (v.face === 'unanswered') {
            lines.push('查了，但词项一条也没落在候选里 —— 这是「记忆里没有」，不是「没查」');
        } else {
            lines.push('有出处：下面每条都能在原文里指到字');
        }
        if (r.why) lines.push('判定码：' + textOf(r.why));
        return { text: lines.join(' ； ') };
    }

    function verifySection(v) {
        var K = kernelOf();
        var r = objOf(v.result);
        if (!K || !r) return { text: '没有可自证的读数', ok: null, rows: [] };
        var out = K.verify(r, listOf(v.pool));
        return {
            text: out.ok ? '自证通过：每条出处的 id 在候选里、预览是原文切片、分数重算一致'
                : '自证不过：' + out.problems.join('；'),
            ok: out.ok,
            rows: out.problems.map(function (p, i) { return { key: 'p' + (i + 1), why: p }; })
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        var rows = [];
        rows.push({ key: '问句', value: textOf(rc.question) || '-' });
        rows.push({ key: '候选', value: fmt(rc.poolSize) });
        rows.push({ key: '出处', value: fmt(rc.citeCount) });
        rows.push({ key: '读取时间', value: '不定时（本页不读时钟）' });
        return { text: '已落盘一份出处回执（只含 id / 路由 / 词项 / 计数）', rows: rows };
    }

    function reportText(v) {
        var r = objOf(v.result);
        var K = kernelOf();
        return (K && r) ? K.exportText(r) : '—（还没有读数）';
    }

    function receiptOf(v) {
        var r = objOf(v.result) || {};
        return {
            question: textOf(v.question), poolSize: v.poolSize, face: textOf(v.face),
            tokens: listOf(r.tokens), citeCount: textOf(r.citeCount),
            ids: listOf(r.citations).map(function (c) { return textOf(c.id); }),
            routes: listOf(r.routeTable).map(function (t) { return textOf(t.route); })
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

    /* ---------------- 环境与动作 ---------------- */
    function envOf(plugin, value) {
        var o = objOf(value) || {};
        return {
            plugin: plugin, pool: o.pool, current: o.current, question: o.question,
            lastReceipt: o.lastReceipt
        };
    }

    function actAsk(env) {
        var v = buildView(env);
        return {
            ok: v.face !== 'kernel-absent',
            persisted: false, reason: v.face,
            face: v.face, question: textOf(v.question),
            citeCount: v.result ? textOf(v.result.citeCount) : '0',
            ids: v.result ? listOf(v.result.citations).map(function (c) { return textOf(c.id); }) : [],
            text: textOf(v.text)
        };
    }

    function actRoutes(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        var table = listOf(r.routeTable);
        return {
            ok: !!v.result, persisted: false, reason: v.face,
            routes: table.map(function (t) { return textOf(t.route) || '（未声明）'; }),
            counts: table.map(function (t) { return textOf(t.count); }),
            text: (table.length ? table.map(function (t) { return (textOf(t.route) || '（未声明）') + ':' + textOf(t.count); }).join(' ') : '（还没有路由表）')
        };
    }

    function actSaveReceipt(env) {
        var v = buildView(env);
        var rc = receiptOf(v);
        return persistResult(env.plugin, rc).then(function (w) {
            return {
                ok: !!(w && w.ok), persisted: !!(w && w.persisted), reason: textOf(w && w.reason),
                receipt: rc, face: v.face
            };
        });
    }

    /* ---------------- 页面登记 ---------------- */
    var PAGES = {
        Q54: {
            id: PAGE_ID,
            title: '召回出处',
            plan: 'L30-FA6',
            engine: { global: 'LonShaRecallCitation', part: 'ask', file: 'recall-citation.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView({ plugin: env.plugin, pool: env.pool, current: env.current, question: env.question, lastReceipt: env.lastReceipt });
                var K = kernelOf();
                if (!K) {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只读出「谁引用了谁」：不重排召回、不评价分数，也不改记忆。'
                    ]);
                }
                if (v.face === 'no-pool') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '候选', value: '未载入' },
                            { label: '词项上限', value: fmt(K.MAX_TOKENS) }
                        ],
                        sections: [
                            { kind: 'note', title: '没有可对的候选', text: textOf(v.text) },
                            {
                                kind: 'note', title: '为什么不在宿主里自己找',
                                text: '宿主主循环里没有「citation」这个读数（全仓只命中本页与本内核）；候选只能从注入的记录里来。'
                            }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'ask', act: 'ask', label: '问一句（只读）' }]
                    });
                }
                var s1 = faceSection(v);
                var s2 = tokenSection(v);
                var s3 = citeSection(v);
                var s4 = routeSection(v);
                var s5 = verifySection(v);
                var s6 = receiptSection(v);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '候选', value: fmt(v.poolSize) },
                        { label: '词项', value: v.result ? fmt(listOf(v.result.tokens).length) : '-' },
                        { label: '出处', value: v.result ? fmt(v.result.citeCount) : '-' },
                        { label: '路由', value: v.result ? fmt(listOf(v.result.routeTable).length) : '-' },
                        { label: '自证', value: s5.ok === true ? '通过' : (s5.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        { kind: 'note', title: '四档说明', text: s1.text },
                        { kind: 'note', title: '词项', text: s2.text },
                        {
                            kind: 'table', title: '逐词项',
                            columns: [{ key: 'key', label: '序号' }, { key: 'term', label: '词项' }],
                            rows: s2.rows, emptyText: '（没拆出词项）'
                        },
                        { kind: 'note', title: '出处', text: s3.text },
                        {
                            kind: 'table', title: '每条出处（证据可在原文里指到字）',
                            columns: [
                                { key: 'key', label: '条目' }, { key: 'routes', label: '路由' },
                                { key: 'score', label: '命中率' }, { key: 'evidence', label: '词项@下标' },
                                { key: 'preview', label: '原文开头' }
                            ],
                            rows: s3.rows, emptyText: '（没有出处）'
                        },
                        { kind: 'note', title: '路由表', text: s4.text },
                        {
                            kind: 'table', title: '哪条路由带了哪几条',
                            columns: [{ key: 'key', label: '路由' }, { key: 'count', label: '条数' }, { key: 'ids', label: '条目' }],
                            rows: s4.rows, emptyText: '（还没有路由表）'
                        },
                        { kind: 'note', title: '自证', text: s5.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s5.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '回执', text: s6.text },
                        {
                            kind: 'table', title: '最近一次落盘',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s6.rows, emptyText: '（还没落过盘）'
                        },
                        { kind: 'note', title: '报告', text: reportText(v) }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'ask', act: 'ask', label: '问一句（只读）' },
                        { id: 'routes', act: 'routes', label: '只看路由表（只读）' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份出处回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'ask') return Promise.resolve(actAsk(env));
                if (actId === 'routes') return Promise.resolve(actRoutes(env));
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID,
        poolOf: poolOf, buildView: buildView, hasLeak: hasLeak,
        faceSection: faceSection, tokenSection: tokenSection, citeSection: citeSection,
        routeSection: routeSection, verifySection: verifySection, receiptSection: receiptSection,
        reportText: reportText, persistResult: persistResult, PAGES: PAGES
    });
}));
