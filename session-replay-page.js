/* ============================================================
 * session-replay-page.js — [L30-FA10] 会话回放（Q58）
 * ------------------------------------------------------------
 * 【这一页做什么】把「一层一层往下走」做成可停可续的会话：
 *   现在在第几层、走过哪几层、停在哪一层、从停住处继续后到了哪里。
 *
 * 【四道闸】
 *   (1) **停就是停**：停住时往前翻会被拒（reason=stopped），文案不会说「已继续」。
 *   (2) **边界不赖给别人**：到第一层往前 / 到最后一层往后，返回 at-start / at-end，状态不变。
 *   (3) **跨会话续读**：落过盘的回执里存着停在哪一层；下次打开就从那一层接着，不是从头。
 *   (4) **不让页面自已编状态**：显示的状态只能来自内核，且内核自证（事件日志重放）。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaSessionReplayPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa10';
    var PAGE_ID = 'Q58';

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaSessionReplay) return globalThis.LonShaSessionReplay;
            if (typeof window !== 'undefined' && window.LonShaSessionReplay) return window.LonShaSessionReplay;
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

    function floorsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.floors)) return e.floors;
        return listOf(curOf(e).floors);
    }
    function framesOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.frames)) return e.frames;
        return listOf(curOf(e).frames);
    }
    function sessionOf(env) {
        var e = objOf(env) || {};
        return objOf(e.session) || objOf(curOf(e).session);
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

    /* 会话从哪来：显式给的优先；其次落盘回执里的停住层；都没有就是没开始。 */
    function resolveSession(K, env) {
        var given = sessionOf(env);
        if (given && given.kind === K.KIND) return given;
        var floors = floorsOf(env);
        var frames = framesOf(env);
        var rc = lastReceiptOf(env);
        var start = null;
        var stopped = false;
        if (rc) {
            var at = Number(rc.at);
            if (isFinite(at)) start = at;
            stopped = rc.stopped === true || rc.stopped === 'true';
        }
        var st = K.open({ floors: floors, frames: frames, start: start });
        if (stopped && st.cursor !== null) {
            var s1 = K.stop(st);
            if (s1.ok) st = s1.state;
        }
        return st;
    }

    function buildView(env) {
        var K = kernelOf();
        var view = { kernel: !!K, session: null, state: null, receipt: lastReceiptOf(env), face: '', text: '' };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 session-replay.js，本页走不了——不是「没有楼层」';
            return view;
        }
        var st = resolveSession(K, env);
        view.session = st;
        var s = K.stateOf(st);
        view.state = s;
        view.face = s.face;
        view.text = s.text;
        return view;
    }

    function floorSection(v) {
        var st = objOf(v.session) || {};
        var s = objOf(v.state) || {};
        var rows = listOf(st.floors).map(function (f) {
            var frames = objOf(st.frames) || {};
            var n = frames[String(f)];
            return {
                floor: textOf(f),
                lines: n === undefined ? '-' : textOf(n),
                seen: listOf(st.played).indexOf(f) >= 0 ? '走过' : '-',
                here: f === s.at ? '在这层' : '-'
            };
        });
        return { rows: rows, text: rows.length ? ('楼层表 ' + rows.length + ' 层（升序）') : '楼层表是空的' };
    }

    function nowSection(v) {
        var s = objOf(v.state) || {};
        var rows = [
            { key: '现在', value: s.at === null || s.at === undefined ? '未开始' : ('第 ' + textOf(s.at) + ' 层') },
            { key: '这一层的行数', value: s.lines === null || s.lines === undefined ? '（未给帧）' : textOf(s.lines) },
            { key: '走过', value: textOf(s.played) + ' / ' + textOf(s.total) },
            { key: '后面还有', value: textOf(s.remaining) + ' 层' },
            { key: '停住', value: s.stopped ? ('是（第 ' + textOf(s.stopAt) + ' 层）') : '否' }
        ];
        return { rows: rows, text: textOf(s.text) };
    }

    function playedSection(v) {
        var st = objOf(v.session) || {};
        var rows = listOf(st.played).map(function (f, i) { return { idx: String(i + 1), floor: textOf(f) }; });
        return { rows: rows, text: rows.length ? ('走过的 ' + rows.length + ' 层（去重，按走的顺序）') : '一步没走' };
    }

    function verifySection(v) {
        var K = kernelOf();
        var st = objOf(v.session);
        if (!K || !st) return { text: '没有可自证的会话', ok: null, rows: [] };
        var out = K.verify(st);
        return {
            text: out.ok ? '自证通过：拿事件日志从头重放一遍，位置 / 走过的路 / 停住面逐项对得上' : ('自证不过：' + out.problems.join('；')),
            ok: out.ok,
            rows: out.problems.map(function (p, i) { return { key: 'p' + (i + 1), why: p }; })
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份会话回执（停在哪一层、走过多少层、是否停着）',
            rows: [
                { key: '停在哪层', value: fmt(rc.at) },
                { key: '走过', value: fmt(rc.played) + ' / ' + fmt(rc.total) },
                { key: '停着', value: rc.stopped === true || rc.stopped === 'true' ? '是' : '否' },
                { key: '楼层数', value: fmt(rc.floors) }
            ]
        };
    }

    function reportText(v) {
        var K = kernelOf();
        var st = objOf(v.session);
        return (K && st) ? K.exportText(st) : '—（还没有会话）';
    }

    function receiptOf(v) {
        var s = objOf(v.state) || {};
        var st = objOf(v.session) || {};
        return {
            at: s.at === null || s.at === undefined ? '' : textOf(s.at),
            played: textOf(s.played), total: textOf(s.total),
            stopped: s.stopped === true, stopAt: textOf(s.stopAt),
            floors: textOf(listOf(st.floors).length), face: textOf(v.face)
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
            plugin: plugin, floors: o.floors, frames: o.frames, session: o.session,
            current: o.current, lastReceipt: o.lastReceipt
        };
    }

    function actStep(env, value) {
        var K = kernelOf();
        var v = buildView(env);
        if (!K) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
        var dir = textOf(objOf(value) && objOf(value).dir) === 'prev' ? 'prev' : 'next';
        var out = K.step(v.session, dir);
        var s = K.stateOf(out.state);
        return Promise.resolve({
            ok: out.ok === true, persisted: false, reason: textOf(out.reason),
            face: textOf(s.face), at: s.at, played: s.played, total: s.total,
            stopped: s.stopped, state: out.state, text: textOf(s.text)
        });
    }

    function actStop(env) {
        var K = kernelOf();
        var v = buildView(env);
        if (!K) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
        var out = K.stop(v.session);
        var s = K.stateOf(out.state);
        return Promise.resolve({
            ok: out.ok === true, persisted: false, reason: textOf(out.reason),
            stopped: s.stopped, stopAt: s.stopAt, at: s.at, state: out.state, text: textOf(s.text)
        });
    }

    function actResume(env) {
        var K = kernelOf();
        var v = buildView(env);
        if (!K) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
        var out = K.resume(v.session);
        var s = K.stateOf(out.state);
        return Promise.resolve({
            ok: out.ok === true, persisted: false, reason: textOf(out.reason),
            resumedAt: out.resumedAt === undefined ? null : out.resumedAt,
            stopped: s.stopped, at: s.at, state: out.state, text: textOf(s.text)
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
        Q58: {
            id: PAGE_ID,
            title: '会话回放',
            plan: 'L30-FA10',
            engine: { global: 'LonShaSessionReplay', part: 'open', file: 'session-replay.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(envOf(env.plugin, {
                    floors: env.floors, frames: env.frames, session: env.session,
                    current: env.current, lastReceipt: env.lastReceipt
                }));
                var K = kernelOf();
                if (!K) {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只走楼层：不改写任何记忆，也不替玩家决定停在哪一层。'
                    ]);
                }
                var s1 = floorSection(v);
                var s2 = nowSection(v);
                var s3 = playedSection(v);
                var s4 = verifySection(v);
                var s5 = receiptSection(v);
                if (v.face === 'absent') {
                    return kit.page({
                        title: this.title,
                        kpis: [{ label: '楼层', value: '未载入' }, { label: '现在', value: '-' }],
                        sections: [
                            { kind: 'note', title: '没有楼层可走', text: textOf(v.text) },
                            { kind: 'note', title: '为什么不自己编楼层', text: '楼层表只能从宿主给出的消息行里来；没有就不猜，也不把「没数据」写成「看完了」。' }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'step', act: 'step', label: '往前翻一层（只读）' }]
                    });
                }
                var s = objOf(v.state) || {};
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '现在', value: s.at === null || s.at === undefined ? '未开始' : textOf(s.at) },
                        { label: '走过', value: textOf(s.played) + '/' + textOf(s.total) },
                        { label: '后面', value: textOf(s.remaining) },
                        { label: '停着', value: s.stopped ? '是' : '否' },
                        { label: '自证', value: s4.ok === true ? '通过' : (s4.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        { kind: 'note', title: '楼层表', text: s1.text },
                        {
                            kind: 'table', title: '逐层',
                            columns: [{ key: 'floor', label: '层' }, { key: 'lines', label: '行数' }, { key: 'seen', label: '走过' }, { key: 'here', label: '位置' }],
                            rows: s1.rows, emptyText: '（楼层表是空的）'
                        },
                        { kind: 'note', title: '现在这一层', text: s2.text },
                        {
                            kind: 'table', title: '读数',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s2.rows, emptyText: '（没有读数）'
                        },
                        { kind: 'note', title: '走过的路', text: s3.text },
                        {
                            kind: 'table', title: '走过的逐层',
                            columns: [{ key: 'idx', label: '第几步' }, { key: 'floor', label: '层' }],
                            rows: s3.rows, emptyText: '（一步没走）'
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
                        { id: 'step', act: 'step', label: '往前翻一层（只读）' },
                        { id: 'prev', act: 'step', label: '往回翻一层（只读）' },
                        { id: 'stop', act: 'stop', label: '就停在这一层' },
                        { id: 'resume', act: 'resume', label: '从这里继续' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把停在哪一层落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'step') return actStep(env, value);
                if (actId === 'stop') return actStop(env);
                if (actId === 'resume') return actResume(env);
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, floorsOf: floorsOf, framesOf: framesOf,
        sessionOf: sessionOf, lastReceiptOf: lastReceiptOf, resolveSession: resolveSession,
        buildView: buildView, floorSection: floorSection, nowSection: nowSection,
        playedSection: playedSection, verifySection: verifySection, receiptSection: receiptSection,
        reportText: reportText, persistResult: persistResult, PAGES: PAGES
    });
}));
