/* ============================================================
 * story-consistency-page.js — [L30-FA8] 剧情一致性审计（Q56）
 * ------------------------------------------------------------
 * 【这一页做什么】把「哪两条说法对不上」摊成表：两侧的 id / 楼层 / 值都要能看到；
 *   同层不同值 = 矛盾，跨层不同值 = 时间线变更（不判矛盾）；缺主语/谓词/值 = 判不了。
 *
 * 【四道闸】
 *   (1) **只报不修**：页面上没有任何「帮我改好」的动作；每条都标「要玩家自己决定」；
 *   (2) **没给说法 = no-claims**（不是「剧情一致」）；
 *   (3) **判不了单列**：incomplete 一条条点名缺什么；
 *   (4) **回执不抄正文**：只写键 / id / 值 / 楼层与计数。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaStoryConsistencyPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa8';
    var PAGE_ID = 'Q56';

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaStoryConsistency) return globalThis.LonShaStoryConsistency;
            if (typeof window !== 'undefined' && window.LonShaStoryConsistency) return window.LonShaStoryConsistency;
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

    function claimsOf(env) {
        var e = objOf(env) || {};
        var forced = listOf(e.claims);
        if (forced.length) return forced;
        var cur = objOf(e.current) || {};
        return listOf(cur.claims);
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
        var claims = claimsOf(env);
        var view = { kernel: !!K, claimCount: claims.length, claims: claims, result: null, receipt: lastReceiptOf(env), text: '' };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 story-consistency-audit.js，本页判不了——不是「剧情一致」';
            return view;
        }
        if (!claims.length) {
            view.face = 'no-claims';
            view.text = '没有说法可审（不是「剧情一致」，是没给数据）。';
            return view;
        }
        var r = K.audit({ claims: claims });
        view.result = r;
        view.face = r.face;
        view.text = K.stateLine(r);
        return view;
    }

    function conflictSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.conflicts).map(function (g) {
            var s = listOf(g.sides);
            return {
                key: textOf(g.key),
                left: s[0] ? (textOf(s[0].id) + '=' + textOf(s[0].value) + '@' + textOf(s[0].floor)) : '-',
                right: s[1] ? (textOf(s[1].id) + '=' + textOf(s[1].value) + '@' + textOf(s[1].floor)) : '-',
                why: textOf(g.why),
                choice: g.requiresUserChoice === true ? '待玩家决定' : '（缺标记）'
            };
        });
        return {
            text: rows.length ? ('矛盾 ' + rows.length + ' 处：两侧都在下面，本页不改写任何一条') : '没有同层矛盾',
            rows: rows
        };
    }

    function timelineSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.timeline).map(function (g) {
            var s = listOf(g.sides);
            return {
                key: textOf(g.key),
                from: s[0] ? (textOf(s[0].id) + '=' + textOf(s[0].value) + '@' + textOf(s[0].floor)) : '-',
                to: s[1] ? (textOf(s[1].id) + '=' + textOf(s[1].value) + '@' + textOf(s[1].floor)) : '-'
            };
        });
        return {
            text: rows.length ? ('跨层变更 ' + rows.length + ' 处：不同楼层的写法不同，算设定演进，不算矛盾') : '没有跨层变更',
            rows: rows
        };
    }

    function incompleteSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.incomplete).map(function (x) { return { key: textOf(x.id), why: textOf(x.why), on: textOf(x.key) }; });
        return {
            text: rows.length ? ('判不了 ' + rows.length + ' 条（缺主语 / 谓词 / 值）—— 不能算进「一致」') : '没有判不了的说法',
            rows: rows
        };
    }

    function verifySection(v) {
        var K = kernelOf();
        var r = objOf(v.result);
        if (!K || !r) return { text: '没有可自证的读数', ok: null, rows: [] };
        var out = K.verify(r, { claims: v.claims });
        return {
            text: out.ok ? '自证通过：两侧的 id / 值 / 楼层都回到原文核过一遍，且没有任何写回' : ('自证不过：' + out.problems.join('；')),
            ok: out.ok,
            rows: out.problems.map(function (p, i) { return { key: 'p' + (i + 1), why: p }; })
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份一致性回执（只含键 / id / 值 / 楼层与计数）',
            rows: [
                { key: '说法', value: fmt(rc.claims) },
                { key: '矛盾', value: fmt(rc.conflicts) },
                { key: '时间线', value: fmt(rc.timeline) },
                { key: '判不了', value: fmt(rc.incomplete) }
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
            claims: textOf(c.claims), conflicts: textOf(c.conflicts),
            timeline: textOf(c.timeline), incomplete: textOf(c.incomplete), face: textOf(v.face),
            keys: listOf(r.conflicts).map(function (g) { return textOf(g.key); })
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
        return { plugin: plugin, claims: o.claims, current: o.current, lastReceipt: o.lastReceipt };
    }

    function actAudit(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face,
            counts: objOf(r.counts) || null, face: v.face,
            conflicts: listOf(r.conflicts).map(function (g) { return textOf(g.key); }),
            text: textOf(v.text)
        };
    }

    function actConflicts(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        return {
            ok: !!v.result, persisted: false, reason: v.face,
            rows: listOf(r.conflicts).map(function (g) {
                var s = listOf(g.sides);
                return {
                    key: textOf(g.key),
                    left: s[0] ? textOf(s[0].id) + '=' + textOf(s[0].value) : '-',
                    right: s[1] ? textOf(s[1].id) + '=' + textOf(s[1].value) : '-'
                };
            }),
            userChoice: true, applied: false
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
        Q56: {
            id: PAGE_ID,
            title: '剧情一致性审计',
            plan: 'L30-FA8',
            engine: { global: 'LonShaStoryConsistency', part: 'audit', file: 'story-consistency-audit.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView({ plugin: env.plugin, claims: env.claims, current: env.current, lastReceipt: env.lastReceipt });
                var K = kernelOf();
                if (!K) {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只指出矛盾：不改写、不建议改哪一边，改哪边由玩家决定。'
                    ]);
                }
                if (v.face === 'no-claims') {
                    return kit.page({
                        title: this.title,
                        kpis: [{ label: '说法', value: '未载入' }, { label: '矛盾', value: '-' }],
                        sections: [
                            { kind: 'note', title: '没有可审的说法', text: textOf(v.text) },
                            { kind: 'note', title: '为什么不在宿主里自己找', text: '宿主主循环里没有「一致性」这个读数；主语 / 谓词 / 值只能从注入的说法里来。' }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'audit', act: 'audit', label: '只审一遍（只读）' }]
                    });
                }
                var s1 = conflictSection(v);
                var s2 = timelineSection(v);
                var s3 = incompleteSection(v);
                var s4 = verifySection(v);
                var s5 = receiptSection(v);
                var r = objOf(v.result) || {};
                var c = objOf(r.counts) || {};
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '说法', value: fmt(c.claims) },
                        { label: '可判', value: fmt(c.judged) },
                        { label: '矛盾', value: fmt(c.conflicts) },
                        { label: '时间线', value: fmt(c.timeline) },
                        { label: '判不了', value: fmt(c.incomplete) },
                        { label: '自证', value: s4.ok === true ? '通过' : (s4.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        { kind: 'note', title: '矛盾', text: s1.text },
                        {
                            kind: 'table', title: '矛盾两侧（证据）',
                            columns: [{ key: 'key', label: '键' }, { key: 'left', label: '一侧' }, { key: 'right', label: '另一侧' }, { key: 'choice', label: '处置' }],
                            rows: s1.rows, emptyText: '（没有同层矛盾）'
                        },
                        { kind: 'note', title: '时间线变更', text: s2.text },
                        {
                            kind: 'table', title: '跨层变更逐条',
                            columns: [{ key: 'key', label: '键' }, { key: 'from', label: '先' }, { key: 'to', label: '后' }],
                            rows: s2.rows, emptyText: '（没有跨层变更）'
                        },
                        { kind: 'note', title: '判不了', text: s3.text },
                        {
                            kind: 'table', title: '判不了的逐条',
                            columns: [{ key: 'key', label: '说法' }, { key: 'why', label: '缺什么' }, { key: 'on', label: '键' }],
                            rows: s3.rows, emptyText: '（没有判不了的）'
                        },
                        { kind: 'note', title: '自证', text: s4.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s4.rows, emptyText: '（没有不一致）'
                        },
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
                        { id: 'audit', act: 'audit', label: '只审一遍（只读）' },
                        { id: 'conflicts', act: 'conflicts', label: '只看矛盾两侧（只读）' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份审计回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'audit') return Promise.resolve(actAudit(env));
                if (actId === 'conflicts') return Promise.resolve(actConflicts(env));
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, claimsOf: claimsOf, buildView: buildView,
        conflictSection: conflictSection, timelineSection: timelineSection, incompleteSection: incompleteSection,
        verifySection: verifySection, receiptSection: receiptSection, reportText: reportText,
        persistResult: persistResult, PAGES: PAGES
    });
}));
