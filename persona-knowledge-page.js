/* ============================================================
 * persona-knowledge-page.js — [L30-FA7] 谁知道什么（Q55）
 * ------------------------------------------------------------
 * 【这一页回答什么】把「这条事实谁听说过、谁还不知道」摊成一张表；
 *   缺口（有人知道有人不知道）与孤证（一条谁都不知道）分开列，因为处置相反。
 *
 * 【四道闸】
 *   (1) 没给事实 = no-facts（不是「谁都不知道」）；有事实但没人被写进去 = no-knower（两句不同的话）；
 *   (2) 重复 id 判 broken，先修档；不静默取后写的那条；
 *   (3) 声称知道但不在人物表里的人被点名，不替他建档；
 *   (4) 回执只写 id / 人数 / 姓名，不抄正文。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaPersonaKnowledgePage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa7';
    var PAGE_ID = 'Q55';

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPersonaKnowledge) return globalThis.LonShaPersonaKnowledge;
            if (typeof window !== 'undefined' && window.LonShaPersonaKnowledge) return window.LonShaPersonaKnowledge;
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

    function factsOf(env) {
        var e = objOf(env) || {};
        var forced = listOf(e.facts);
        if (forced.length) return forced;
        var cur = objOf(e.current) || {};
        return listOf(cur.facts);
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
        var e = objOf(env) || {};
        var K = kernelOf();
        var facts = factsOf(env);
        var declared = listOf(e.personas);
        var who = textOf(e.persona);
        var view = {
            kernel: !!K, factCount: facts.length, persona: who, ledger: null, view: null,
            facts: facts, personas: declared, receipt: lastReceiptOf(env), text: ''
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 persona-knowledge-ledger.js，本页判不了——不是「谁都不知道」';
            return view;
        }
        if (!facts.length) {
            view.face = 'no-facts';
            view.text = '没有事实可对（不是「谁都不知道」，是没给数据）。';
            return view;
        }
        var L = K.audit({ facts: facts, personas: declared });
        view.ledger = L;
        view.face = L.face;
        view.text = K.stateLine(L);
        if (who) view.view = K.view(L, who);
        return view;
    }

    function personaSection(v) {
        var L = objOf(v.ledger) || {};
        var ps = listOf(L.personas);
        var total = listOf(L.facts).length;
        return {
            text: ps.length ? ('人物表 ' + ps.length + ' 人：' + ps.join(' / ')) : '人物表是空的（没人被写进任何一条事实）',
            rows: ps.map(function (p) {
                var known = listOf(L.facts).filter(function (f) { return listOf(f.knowers).indexOf(p) >= 0; }).length;
                return { key: p, known: String(known), total: String(total), gap: String(total - known) };
            })
        };
    }

    function matrixSection(v) {
        var L = objOf(v.ledger) || {};
        var rows = listOf(L.facts).map(function (f) {
            return {
                key: textOf(f.id),
                knows: listOf(f.knowers).join(',') || '（没有人）',
                missing: listOf(f.missing).join(',') || '（无缺口）',
                preview: textOf(f.preview)
            };
        });
        return {
            text: listOf(L.facts).length ? '每条事实一行：谁知道 / 谁还不知道（同一行来自同一份矩阵）' : '还没有矩阵',
            rows: rows
        };
    }

    function gapSection(v) {
        var L = objOf(v.ledger) || {};
        var rows = listOf(L.gaps).map(function (g) {
            return { key: textOf(g.id), missing: listOf(g.missing).join(','), preview: textOf(g.preview) };
        });
        return {
            text: listOf(L.gaps).length ? ('缺口 ' + listOf(L.gaps).length + ' 条：有人知道、有人还不知道（补场景或补注入）') : '没有缺口',
            rows: rows
        };
    }

    function orphanSection(v) {
        var L = objOf(v.ledger) || {};
        var rows = listOf(L.orphans).map(function (o) { return { key: textOf(o.id), preview: textOf(o.preview) }; });
        return {
            text: listOf(L.orphans).length ? ('孤证 ' + listOf(L.orphans).length + ' 条：一条谁都不知道（查设定是否漏了，或注入没进来）') : '没有孤证',
            rows: rows
        };
    }

    function viewSection(v) {
        var vv = objOf(v.view);
        if (!vv) return { text: '没指定人物：下面是全量矩阵；要看某一个人的视角就指定一个名字', rows: [] };
        var c = objOf(vv.counts) || {};
        return {
            text: textOf(vv.persona) + ' 知道 ' + textOf(c.known) + ' 条、还不知道 ' + textOf(c.missing) + ' 条',
            rows: [
                { key: '知道', value: listOf(vv.known).join(',') || '（无）' },
                { key: '不知道', value: listOf(vv.missing).join(',') || '（无）' }
            ]
        };
    }

    function verifySection(v) {
        var K = kernelOf();
        var L = objOf(v.ledger);
        if (!K || !L) return { text: '没有可自证的台账', ok: null, rows: [] };
        var out = K.verify(L, { facts: v.facts, personas: v.personas });
        return {
            text: out.ok ? '自证通过：矩阵、缺口、孤证与人物表都是同一份输入重算出来的' : ('自证不过：' + out.problems.join('；')),
            ok: out.ok,
            rows: out.problems.map(function (p, i) { return { key: 'p' + (i + 1), why: p }; })
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份人物-事实台账回执（只含 id / 人数 / 姓名）',
            rows: [
                { key: '事实', value: fmt(rc.facts) },
                { key: '人物', value: fmt(rc.personas) },
                { key: '缺口', value: fmt(rc.gaps) },
                { key: '孤证', value: fmt(rc.orphans) }
            ]
        };
    }

    function reportText(v) {
        var K = kernelOf();
        var L = objOf(v.ledger);
        return (K && L) ? K.exportText(L) : '—（还没有读数）';
    }

    function receiptOf(v) {
        var L = objOf(v.ledger) || {};
        var c = objOf(L.counts) || {};
        return {
            facts: textOf(c.facts), personas: textOf(c.personas),
            gaps: textOf(c.gaps), orphans: textOf(c.orphans), face: textOf(v.face),
            names: listOf(L.personas), ids: listOf(L.facts).map(function (f) { return textOf(f.id); })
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
        return { plugin: plugin, facts: o.facts, personas: o.personas, persona: o.persona, current: o.current, lastReceipt: o.lastReceipt };
    }

    function actAudit(env) {
        var v = buildView(env);
        var L = objOf(v.ledger) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face,
            counts: objOf(L.counts) || null, personas: listOf(L.personas),
            gaps: listOf(L.gaps).map(function (g) { return textOf(g.id); }),
            orphans: listOf(L.orphans).map(function (o) { return textOf(o.id); }),
            text: textOf(v.text)
        };
    }

    function actView(env) {
        var v = buildView(env);
        var vv = objOf(v.view);
        return {
            ok: !!vv, persisted: false, reason: vv ? (vv.why || 'ok') : 'persona-absent',
            persona: vv ? textOf(vv.persona) : '',
            known: vv ? listOf(vv.known) : [], missing: vv ? listOf(vv.missing) : []
        };
    }

    function actSaveReceipt(env) {
        var v = buildView(env);
        var rc = receiptOf(v);
        return persistResult(env.plugin, rc).then(function (w) {
            return { ok: !!(w && w.ok), persisted: !!(w && w.persisted), reason: textOf(w && w.reason), receipt: rc, face: v.face };
        });
    }

    var PAGES = {
        Q55: {
            id: PAGE_ID,
            title: '谁知道什么',
            plan: 'L30-FA7',
            engine: { global: 'LonShaPersonaKnowledge', part: 'audit', file: 'persona-knowledge-ledger.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView({ plugin: env.plugin, facts: env.facts, personas: env.personas, persona: env.persona, current: env.current, lastReceipt: env.lastReceipt });
                var K = kernelOf();
                if (!K) {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只摊开「谁知道什么」：不改谁记得、不写记忆、不评价剧情。'
                    ]);
                }
                if (v.face === 'no-facts') {
                    return kit.page({
                        title: this.title,
                        kpis: [{ label: '事实', value: '未载入' }, { label: '人物', value: '-' }],
                        sections: [
                            { kind: 'note', title: '没有可对的事实', text: textOf(v.text) },
                            { kind: 'note', title: '为什么不在宿主里自己找', text: '宿主主循环里没有「谁知道」这个读数；事实与知道的人只能从注入的记录里来。' }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'audit', act: 'audit', label: '只看台账（只读）' }]
                    });
                }
                var s1 = personaSection(v);
                var s2 = matrixSection(v);
                var s3 = gapSection(v);
                var s4 = orphanSection(v);
                var s5 = viewSection(v);
                var s6 = verifySection(v);
                var s7 = receiptSection(v);
                var L = objOf(v.ledger) || {};
                var c = objOf(L.counts) || {};
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '事实', value: fmt(c.facts) },
                        { label: '人物', value: fmt(c.personas) },
                        { label: '缺口', value: fmt(c.gaps) },
                        { label: '孤证', value: fmt(c.orphans) },
                        { label: '自证', value: s6.ok === true ? '通过' : (s6.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        { kind: 'note', title: '人物表', text: s1.text },
                        {
                            kind: 'table', title: '每个人知道几条',
                            columns: [{ key: 'key', label: '人物' }, { key: 'known', label: '知道' }, { key: 'total', label: '总数' }, { key: 'gap', label: '缺口' }],
                            rows: s1.rows, emptyText: '（人物表是空的）'
                        },
                        { kind: 'note', title: '矩阵', text: s2.text },
                        {
                            kind: 'table', title: '事实与人物',
                            columns: [{ key: 'key', label: '事实' }, { key: 'knows', label: '谁知道' }, { key: 'missing', label: '谁不知道' }, { key: 'preview', label: '开头' }],
                            rows: s2.rows, emptyText: '（还没有矩阵）'
                        },
                        { kind: 'note', title: '缺口', text: s3.text },
                        {
                            kind: 'table', title: '缺口逐条',
                            columns: [{ key: 'key', label: '事实' }, { key: 'missing', label: '谁不知道' }, { key: 'preview', label: '开头' }],
                            rows: s3.rows, emptyText: '（没有缺口）'
                        },
                        { kind: 'note', title: '孤证', text: s4.text },
                        {
                            kind: 'table', title: '孤证逐条',
                            columns: [{ key: 'key', label: '事实' }, { key: 'preview', label: '开头' }],
                            rows: s4.rows, emptyText: '（没有孤证）'
                        },
                        { kind: 'note', title: '人物视角', text: s5.text },
                        {
                            kind: 'table', title: '这一个人知道 / 不知道',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '事实' }],
                            rows: s5.rows, emptyText: '（没指定人物）'
                        },
                        { kind: 'note', title: '自证', text: s6.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s6.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '回执', text: s7.text },
                        {
                            kind: 'table', title: '最近一次落盘',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s7.rows, emptyText: '（还没落过盘）'
                        },
                        { kind: 'note', title: '报告', text: reportText(v) }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'audit', act: 'audit', label: '只看台账（只读）' },
                        { id: 'view', act: 'view', label: '看某一个人的视角（只读）' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份台账回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'audit') return Promise.resolve(actAudit(env));
                if (actId === 'view') return Promise.resolve(actView(env));
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, factsOf: factsOf, buildView: buildView,
        personaSection: personaSection, matrixSection: matrixSection, gapSection: gapSection,
        orphanSection: orphanSection, viewSection: viewSection, verifySection: verifySection,
        receiptSection: receiptSection, reportText: reportText, persistResult: persistResult, PAGES: PAGES
    });
}));
