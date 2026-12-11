/* ============================================================
 * budget-autopilot-page.js — [L30-FA9] 记忆预算自动驾驶（Q57）
 * ------------------------------------------------------------
 * 【这一页做什么】把「这次生成会把哪些记忆带进去、哪些被挤出去」摊成两列账，
 *   每条被挤出的都带字数与原因；再给一个撤销口，算清「全放回去会超多少字」。
 *
 * 【四道闸】
 *   (1) **不冒充**：没候选 = no-candidates（不是「全放得下」）；没预算 = refused
 *       （不是「零淘汰」）；账本重复 id = broken（先修账）。
 *   (2) **回执只写账**：id / 层 / 字数 / 原因 / 计数，不抄记忆正文。
 *   (3) **撤销不改预算**：它只告诉玩家放回去要付多少代价，不帮忙重排。
 *   (4) **漂移四类分开**：没有上一次可对时直说「不适用」，不是「没漂移」。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaBudgetAutopilotPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa9';
    var PAGE_ID = 'Q57';

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaBudgetAutopilot) return globalThis.LonShaBudgetAutopilot;
            if (typeof window !== 'undefined' && window.LonShaBudgetAutopilot) return window.LonShaBudgetAutopilot;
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

    function candidatesOf(env) {
        var e = objOf(env) || {};
        var forced = listOf(e.candidates);
        if (forced.length) return forced;
        return listOf(curOf(e).candidates);
    }
    function budgetOf(env) {
        var e = objOf(env) || {};
        if (e.budgetChars !== undefined && e.budgetChars !== null) return e.budgetChars;
        var c = curOf(e);
        if (c.budgetChars !== undefined && c.budgetChars !== null) return c.budgetChars;
        if (c.budget !== undefined && c.budget !== null) return c.budget;
        return undefined;
    }
    function lockedOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.locked)) return e.locked;
        return listOf(curOf(e).locked);
    }
    function previousOf(env) {
        var e = objOf(env) || {};
        var p = objOf(e.previous);
        if (p) return p;
        return objOf(curOf(e).previous);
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
        var cands = candidatesOf(env);
        var budget = budgetOf(env);
        var locked = lockedOf(env);
        var view = {
            kernel: !!K, candidates: cands, budget: budget, locked: locked,
            previous: previousOf(env), result: null, undoResult: null, drift: null,
            receipt: lastReceiptOf(env), face: '', text: ''
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 budget-autopilot.js，本页算不了账——不是「全放得下」';
            return view;
        }
        if (!cands.length) {
            view.face = 'no-candidates';
            view.text = '没有候选可编排（不是「全放得下」，是没给数据）。';
            return view;
        }
        var r = K.plan({ candidates: cands, budgetChars: budget, locked: locked });
        view.result = r;
        view.face = r.face;
        view.text = K.stateLine(r);
        view.undoResult = K.undo(r);
        view.drift = view.previous ? K.driftOf(view.previous, r) : null;
        return view;
    }

    function tierSection(v) {
        var r = objOf(v.result) || {};
        var order = ['mandatory', 'optional', 'conflict', 'unknown'];
        var rows = order.map(function (t) {
            var n = 0;
            var chars = 0;
            var adm = 0;
            var rs = listOf(r.rows);
            for (var i = 0; i < rs.length; i++) {
                if (textOf(rs[i].tier) !== t) continue;
                n++;
                chars += Number(rs[i].chars) || 0;
                if (rs[i].admitted === true) adm++;
            }
            return { tier: t, count: String(n), admitted: String(adm), chars: String(chars) };
        });
        var rs2 = listOf(r.rows);
        var unt = rs2.filter(function (x) { return !textOf(x.tier); });
        if (unt.length) rows.push({ tier: '（未声明层）', count: String(unt.length), admitted: String(unt.filter(function (x) { return x.admitted; }).length), chars: '-' });
        return { rows: rows, text: '层顺序是闭集：mandatory -> optional -> conflict -> unknown；没写层的排最后且会在自证里留痕' };
    }

    function admittedSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.admitted).map(function (x) {
            return { id: textOf(x.id), tier: textOf(x.tier) || '（未声明）', chars: textOf(x.chars), locked: x.locked === true ? '锁定' : '-' };
        });
        return { rows: rows, text: rows.length ? ('放进来的 ' + rows.length + ' 条：下面就是这次生成会看到的') : '一条也没放进来' };
    }

    function evictionSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.evictions).map(function (x) {
            return { id: textOf(x.id), tier: textOf(x.tier) || '（未声明）', chars: textOf(x.chars), reason: textOf(x.reason) || '（缺原因）' };
        });
        return { rows: rows, text: rows.length ? ('挤出去的 ' + rows.length + ' 条：逐条带字数与原因，可对账') : '没有东西被挤出' };
    }

    function undoSection(v) {
        var u = objOf(v.undoResult);
        if (!u) return { text: '没有可撤销的编排', rows: [] };
        var rows = [
            { key: '放回条数', value: String(listOf(u.restored).length) },
            { key: '放回字数', value: textOf(u.restoredChars) },
            { key: '放回后合计', value: fmt(u.admittedCharsAfter) },
            { key: '会超预算', value: textOf(u.overflow) + ' 字' },
            { key: '原因', value: textOf(u.reason) }
        ];
        var text = u.reason === 'nothing-evicted'
            ? '没有东西被挤出，撤销无事可做'
            : ('全放回去会超 ' + textOf(u.overflow) + ' 字：本页不帮你重排，代价摆在这里');
        return { text: text, rows: rows };
    }

    function driftSection(v) {
        var d = objOf(v.drift);
        if (!d) {
            return { text: '没有上一次编排可对：漂移警报不适用（不是「没漂移」）', level: 'n/a', rows: [] };
        }
        var rows = listOf(d.alerts).map(function (a, i) {
            return {
                key: textOf(a.kind) || ('a' + (i + 1)),
                id: a.id === undefined || a.id === null ? '-' : textOf(a.id),
                value: a.delta === undefined ? (a.from === undefined ? '-' : (fmt(a.from) + ' -> ' + fmt(a.to))) : textOf(a.delta)
            };
        });
        return { text: '漂移等级 ' + textOf(d.level) + '（阈值 ' + textOf(d.threshold) + ' 字）', level: textOf(d.level), rows: rows };
    }

    function verifySection(v) {
        var K = kernelOf();
        var r = objOf(v.result);
        if (!K || !r) return { text: '没有可自证的读数', ok: null, rows: [] };
        var out = K.verify(r);
        return {
            text: out.ok ? '自证通过：两侧字数重算一致，回执逐条对上，无人挨饿也没人偷放' : ('自证不过：' + out.problems.join('；')),
            ok: out.ok,
            rows: out.problems.map(function (p, i) { return { key: 'p' + (i + 1), why: p }; })
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份预算回执（只含 id / 层 / 字数 / 原因与计数）',
            rows: [
                { key: '预算', value: fmt(rc.budget) },
                { key: '放进', value: fmt(rc.admitted) },
                { key: '挤出', value: fmt(rc.evicted) },
                { key: '字数', value: fmt(rc.admittedChars) + '+' + fmt(rc.evictedChars) },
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
        var ch = objOf(r.chars) || {};
        return {
            budget: textOf(r.budget), admitted: textOf(c.admitted), evicted: textOf(c.evicted),
            admittedChars: textOf(ch.admitted), evictedChars: textOf(ch.evicted),
            face: textOf(v.face),
            evictedIds: listOf(r.evictions).map(function (x) { return textOf(x.id); })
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
            plugin: plugin, candidates: o.candidates, budgetChars: o.budgetChars,
            locked: o.locked, current: o.current, previous: o.previous, lastReceipt: o.lastReceipt
        };
    }

    function actPlan(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        var dr = objOf(v.drift) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face, face: v.face,
            counts: objOf(r.counts) || null, chars: objOf(r.chars) || null,
            evicted: listOf(r.evictions).map(function (x) { return textOf(x.id); }),
            drift: dr.level === undefined ? 'n/a' : textOf(dr.level),
            text: textOf(v.text)
        };
    }

    function actUndo(env) {
        var K = kernelOf();
        var v = buildView(env);
        var r = objOf(v.result);
        if (!K || !r) return Promise.resolve({ ok: false, persisted: false, reason: textOf(v.face) || 'kernel-absent' });
        var u = K.undo(r);
        var check = K.verifyUndo(r, u);
        return Promise.resolve({
            ok: u.ok === true, persisted: false, reason: textOf(u.reason),
            restored: listOf(u.restored), restoredChars: textOf(u.restoredChars),
            overflow: textOf(u.overflow), verified: check.ok === true,
            problems: listOf(check.problems)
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
        Q57: {
            id: PAGE_ID,
            title: '记忆预算自动驾驶',
            plan: 'L30-FA9',
            engine: { global: 'LonShaBudgetAutopilot', part: 'plan', file: 'budget-autopilot.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(envOf(env.plugin, {
                    candidates: env.candidates, budgetChars: env.budgetChars, locked: env.locked,
                    current: env.current, previous: env.previous, lastReceipt: env.lastReceipt
                }));
                var K = kernelOf();
                if (!K) {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只算账：不改写记忆、不改预算，放不放回去由玩家决定。'
                    ]);
                }
                var r = objOf(v.result) || {};
                var s0 = { text: textOf(v.text), rows: [] };
                var s1 = tierSection(v);
                var s2 = admittedSection(v);
                var s3 = evictionSection(v);
                var s4 = undoSection(v);
                var s5 = driftSection(v);
                var s6 = verifySection(v);
                var s7 = receiptSection(v);
                var c = objOf(r.counts) || {};
                var ch = objOf(r.chars) || {};
                if (v.face === 'no-candidates') {
                    return kit.page({
                        title: this.title,
                        kpis: [{ label: '候选', value: '未载入' }, { label: '预算', value: fmt(v.budget) }],
                        sections: [
                            { kind: 'note', title: '没有可编排的候选', text: textOf(v.text) },
                            { kind: 'note', title: '为什么不在宿主里自己找', text: '宿主的注入预算只报「砍了几条」，不报「哪几条、各占多少字」；两列账只能从候选清单算。' }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'plan', act: 'plan', label: '只编排一遍（只读）' }]
                    });
                }
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '预算', value: fmt(r.budget) },
                        { label: '候选', value: fmt(c.candidates) },
                        { label: '放进', value: fmt(c.admitted) },
                        { label: '挤出', value: fmt(c.evicted) },
                        { label: '超', value: fmt(ch.over) },
                        { label: '自证', value: s6.ok === true ? '通过' : (s6.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: s0.text },
                        { kind: 'note', title: '分层规则', text: s1.text },
                        {
                            kind: 'table', title: '四层的账',
                            columns: [{ key: 'tier', label: '层' }, { key: 'count', label: '条' }, { key: 'admitted', label: '放进' }, { key: 'chars', label: '字' }],
                            rows: s1.rows, emptyText: '（这一面没有读数）'
                        },
                        { kind: 'note', title: '放进来的', text: s2.text },
                        {
                            kind: 'table', title: '放进来的逐条',
                            columns: [{ key: 'id', label: '条' }, { key: 'tier', label: '层' }, { key: 'chars', label: '字' }, { key: 'locked', label: '锁定' }],
                            rows: s2.rows, emptyText: '（一条也没放进来）'
                        },
                        { kind: 'note', title: '挤出去的', text: s3.text },
                        {
                            kind: 'table', title: '淘汰回执（逐条）',
                            columns: [{ key: 'id', label: '条' }, { key: 'tier', label: '层' }, { key: 'chars', label: '字' }, { key: 'reason', label: '原因' }],
                            rows: s3.rows, emptyText: '（没有东西被挤出）'
                        },
                        { kind: 'note', title: '撤销', text: s4.text },
                        {
                            kind: 'table', title: '撤销代价',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s4.rows, emptyText: '（无事可做）'
                        },
                        { kind: 'note', title: '漂移警报', text: s5.text },
                        {
                            kind: 'table', title: '漂移逐条',
                            columns: [{ key: 'key', label: '类' }, { key: 'id', label: '条' }, { key: 'value', label: '读数' }],
                            rows: s5.rows, emptyText: '（没有上一次可对，或没有漂移）'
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
                        { id: 'plan', act: 'plan', label: '只编排一遍（只读）' },
                        { id: 'undo', act: 'undo', label: '算一下全放回去的代价' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份预算回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'plan') return Promise.resolve(actPlan(env));
                if (actId === 'undo') return actUndo(env);
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, candidatesOf: candidatesOf, budgetOf: budgetOf,
        lockedOf: lockedOf, previousOf: previousOf, buildView: buildView,
        tierSection: tierSection, admittedSection: admittedSection, evictionSection: evictionSection,
        undoSection: undoSection, driftSection: driftSection, verifySection: verifySection,
        receiptSection: receiptSection, reportText: reportText, persistResult: persistResult, PAGES: PAGES
    });
}));
