/* ============================================================
 * first-run-tour-page.js — [L30-FA18] 首次上手引导（Q66）
 * ------------------------------------------------------------
 * 【这一页做什么】把「现在该做什么、做到哪了、能不能说看完了」摊开成三块：
 *   步骤表逐行三项账（做过 / 带理由跳过 / 还没着落）、当前步卡在哪、以及
 *   收尾（finish）到底是「可以收尾但还没收尾」还是「被拒绝并说明为什么」。
 *
 * 【四道闸】
 *   (1) **没有引导 ≠ 引导走完**：没给步骤是 absent，全被跳过是 dismissed，二者分开报，
 *       不许都写成「已完成」。
 *   (2) **跳过不是做过**：每一步要么 done、要么带理由 skipped、要么 remaining，三者互斥；
 *       跳过清单逐行带理由，理由为空的那一行在自证里翻红。
 *   (3) **前置挡住就说缺谁**：当前步若有未满足的 requires，点名缺哪一步，
 *       不把「做不了」画成 walkin 面。
 *   (4) **回执只写账**：face / 总步 / 做过 / 跳过 / 剩 / 覆盖 / 当前步 / 可收尾，
 *       不抄任何步骤正文。
 *
 * 【边界（诚实）】页面只读内核：步骤表由调用方声明，本页不判断哪一步「值得做」。
 *   verify 只给读数、不给事件日志时是 internal 面（验不了过程），页面上明写这一点，
 *   不把 internal 当成 recomputed 用。
 * 【确定性】不读系统时钟、不用随机数、不用正则；不写任何记忆（applied 恒 false）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaFirstRunTourPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa18';
    var PAGE_ID = 'Q66';
    var PREVIEW_CHARS = 1200;
    var RECEIPT_ID_CAP = 40;

    /* 内核八档 face -> 页面四态。页面四态是判据与渲染共用的唯一真源，
       映射一旦写错，「没有引导」就会显示成「引导走完了」。 */
    var FACE_MAP = {
        absent: 'absent',
        broken: 'error',
        'not-started': 'empty',
        walking: 'ok',
        skipped: 'ok',
        ready: 'ok',
        dismissed: 'empty',
        finished: 'ok'
    };

    /* 八档各自的人话标题：四态标题只到「能不能读数」，这一步说清「到底走到哪了」。 */
    var TOUR_TITLE = {
        absent: '没有引导可走',
        broken: '步骤表坏了',
        'not-started': '一步没做',
        walking: '正在走',
        skipped: '正在走（有跳过）',
        ready: '可以收尾',
        dismissed: '全被跳过了',
        finished: '已收尾'
    };

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function fmt(v) { return v === null || v === undefined ? '没给' : String(v); }
    function clip(s, n) {
        var t = textOf(s);
        if (t.length <= n) return t;
        return t.slice(0, n) + '…（预览截断，导出拿全文）';
    }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaFirstRunTour) return globalThis.LonShaFirstRunTour;
            if (typeof window !== 'undefined' && window.LonShaFirstRunTour) return window.LonShaFirstRunTour;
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

    /* 骨架从三处之一取：env.kit、plugin.kit、全局注册。取不到就返回 null，
       页面用「画不出来」报 absent，不许当成空白 ok 页交出去。 */
    function kitOf(env) {
        var e = objOf(env) || {};
        if (e.kit && typeof e.kit.page === 'function') return e.kit;
        var p = objOf(e.plugin);
        if (p && p.kit && typeof p.kit.page === 'function') return p.kit;
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPageKit &&
                typeof globalThis.LonShaPlayerPageKit.page === 'function') return globalThis.LonShaPlayerPageKit;
            if (typeof window !== 'undefined' && window.LonShaPlayerPageKit &&
                typeof window.LonShaPlayerPageKit.page === 'function') return window.LonShaPlayerPageKit;
        } catch (err) { /* 缺席 */ }
        return null;
    }

    function stepsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.steps)) return e.steps;
        var c = curOf(e);
        if (Array.isArray(c.steps)) return c.steps;
        return undefined;
    }
    function fieldOf(env, name) {
        var e = objOf(env) || {};
        if (e[name] !== undefined) return e[name];
        var c = curOf(e);
        if (c[name] !== undefined) return c[name];
        return undefined;
    }

    /* 事件日志（自证重放用）：页面不造，调用方给多少用多少。 */
    function eventsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.events)) return e.events;
        var c = curOf(e);
        if (Array.isArray(c.events)) return c.events;
        return undefined;
    }
    /* 现场会话：只读模式下页面只读数，不给 session。
       给了 session 才谈得上「停在哪、能不能收尾」；没给就是「没开过这一步」。 */
    function sessionOf(env) {
        var e = objOf(env) || {};
        if (e.session && objOf(e.session)) return e.session;
        var c = curOf(e);
        if (c.session && objOf(c.session)) return c.session;
        return null;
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

    /* 三步走完一份会话来读数：enter -> done -> finish（缺一不可，各步只跑一次）。
       每一步都只看「还剩下的」：已经 done / 已 skipped 的步骤不再送进内核，
       否则内核如实拒绝（step-done / step-skipped），而页面会把拒绝当成「没走完」。 */
    function walkOf(K, session) {
        var st = objOf(session) || {};
        var steps = listOf(st.steps);
        var out = { entered: null, done: null, finished: null };
        if (!steps.length) return out;
        var doneIds = listOf(st.done);
        var skippedIds = listOf(st.skippedIds).length ? listOf(st.skippedIds) : Object.keys(objOf(st.skipped) || {});
        var left = [];
        var i;
        for (i = 0; i < steps.length; i += 1) {
            var id = textOf(steps[i].id);
            if (doneIds.indexOf(id) < 0 && skippedIds.indexOf(id) < 0) left.push(id);
        }
        var first = K.enter(session, left.length ? left[0] : textOf(steps[0].id));
        out.entered = first;
        if (!first.ok) return out;
        var d = first;
        var guard = 0;
        while (d && d.ok && left.length && guard <= left.length) {
            var nd = K.done(d.state, left[guard]);
            out.done = nd;
            if (!nd.ok) break;
            d = nd;
            guard += 1;
            if (d.reading && d.reading.canFinish) break;
        }
        if (d && d.ok && d.reading && d.reading.canFinish) {
            out.finished = K.finish(d.state);
        }
        /* 全部做完了才谈收尾：剩下的步不是全都有着落，就不送 finish
           （内核会如实拒绝，页面把拒绝原样带出来，不自己编一个 finished 面）。 */
        if (!(out.finished && out.finished.ok) && d && d.ok && d.reading &&
            d.reading.remaining === 0 && d.reading.done > 0 && d.reading.remainingIds.length === 0) {
            out.finished = K.finish(d.state);
        }
        /* 走完之后把最后一份 state 交出来：调用方拿 out.state 才是「走过之后」的会话。
           内核是纯函数，不就地改 session；页面若只读原 session，就会显示成一步没走。
           放在所有 return 之前：少这一行，「刚走过」就会退回「一步没做」。 */
        out.state = (out.finished && objOf(out.finished.state)) ||
            (d && objOf(d.state)) || (first && objOf(first.state)) || objOf(session);
        return out;
    }

    function buildView(env) {
        var K = kernelOf();
        var e = objOf(env) || {};
        var steps = stepsOf(e);
        var session = sessionOf(e);
        var events = eventsOf(e);
        var view = {
            kernel: !!K, steps: steps, session: session, events: events,
            result: null, reading: null, walk: null, check: null,
            exportMd: '', exportTsv: '',
            face: '', tourFace: '', text: '', receipt: lastReceiptOf(e),
            touched: { steps: Array.isArray(steps), session: !!session }
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.tourFace = 'absent';
            view.text = '读不到 first-run-tour.js，本页算不了引导读数——不是「引导已经走完」';
            return view;
        }
        if (!view.touched.steps) {
            view.face = 'absent';
            view.tourFace = 'absent';
            view.text = '没给步骤表：这是「没有引导可走」，不是「引导已经走完」';
            return view;
        }
        var opened = K.open({ steps: steps });
        view.result = opened;
        view.tourFace = textOf(opened.face);
        view.face = textOf(FACE_MAP[view.tourFace]) || 'error';
        view.text = textOf(opened.why);
        if (session) {
            /* 默认只读送进来的 session：walkOf 是「再走一遍」的动作，不是读数的前提。
               若在 buildView 里自动 walk，一个只读视图就会把「走到一半」显示成「已收尾」——
               那是替玩家做了决定。 */
            view.walk = null;
            view.walked = objOf(session);
            view.reading = K.stateOf(view.walked);
            if (view.reading && view.reading.face) {
                view.tourFace = textOf(view.reading.face);
                view.face = textOf(FACE_MAP[view.tourFace]) || 'error';
                view.text = textOf(view.reading.text);
            }
            /* 自证要能重放，就得把事件日志显式递进去。
               会话 state 里自带 events，但页面若只管读自己的 env.events，就永远停在 internal——
               那等于明明有过程却只说「账看着平」，把 recomputed 白白丢了。 */
            view.check = K.verify(view.reading, view.walked,
                events && events.length ? events : view.walked.events);
            view.exportMd = K.exportText(view.reading, { state: view.walked });
            view.exportTsv = K.exportText(view.reading, { state: view.walked, format: 'tsv' });
        } else {
            view.check = K.verify(K.stateOf(opened));
            view.exportMd = K.exportText(K.stateOf(opened), { state: opened });
            view.exportTsv = K.exportText(K.stateOf(opened), { state: opened, format: 'tsv' });
        }
        return view;
    }

    /* ---------------- 各板块：判据按 section 逐块断 ---------------- */

    function statusSection(v) {
        return {
            kind: 'kpi', title: '状态',
            items: [
                { key: 'face', label: '页面四态', value: textOf(v.face) },
                { key: 'tour', label: '引导档位', value: textOf(v.tourFace) },
                { key: 'title', label: '档位人话', value: textOf(TOUR_TITLE[v.tourFace]) || '未量' }
            ]
        };
    }

    function ledgerSection(v) {
        var rd = v.reading;
        /* 账要落在「走过之后」的会话上：v.walked 是 walk 的产物，v.session 是送进去的原样。 */
        var st = objOf(v.walked) || objOf(v.session);
        var order = st ? listOf(st.order) : listOf(v.result && v.result.order);
        var rows = [];
        var i;
        for (i = 0; i < order.length; i += 1) {
            var id = textOf(order[i]);
            var state = 'remaining';
            var why = '';
            if (rd) {
                if (listOf(rd.doneIds).indexOf(id) >= 0) state = 'done';
                else if (listOf(rd.skippedIds).indexOf(id) >= 0) state = 'skipped';
            }
            if (state === 'skipped') why = textOf((objOf(st && st.skipped) || {})[id]);
            var blocked = rd && id === textOf(rd.cursor) ? listOf(rd.currentBlocked) : [];
            rows.push({
                id: id,
                state: state,
                why: state === 'skipped' && !why ? '（跳过没给理由）' : why,
                cursor: id === textOf(rd && rd.cursor) ? '是' : '',
                blocked: blocked.length ? blocked.join('、') : ''
            });
        }
        return {
            kind: 'table', title: '逐步骤三项账（做过 / 带理由跳过 / 还没着落）',
            columns: [
                { key: 'id', label: '步骤' },
                { key: 'state', label: '着落' },
                { key: 'cursor', label: '当前步' },
                { key: 'blocked', label: '被前置挡住（缺谁）' },
                { key: 'why', label: '跳过理由' }
            ],
            rows: rows,
            emptyText: '（没有步骤：不是「引导走完」，是没有引导）'
        };
    }

    function coverageSection(v) {
        var rd = v.reading;
        if (!rd) {
            return {
                kind: 'kpi', title: '覆盖',
                items: [{ key: 'total', label: '总步', value: fmt(listOf(v.result && v.result.order).length) }]
            };
        }
        return {
            kind: 'kpi', title: '覆盖',
            items: [
                { key: 'total', label: '总步', value: fmt(rd.total) },
                { key: 'done', label: '做过', value: fmt(rd.done) },
                { key: 'skipped', label: '跳过', value: fmt(rd.skipped) },
                { key: 'remaining', label: '还没着落', value: fmt(rd.remaining) },
                { key: 'coverage', label: '覆盖率', value: fmt(rd.coverage) },
                { key: 'canFinish', label: '可收尾', value: rd.canFinish === true ? '是（但还得声明一次）' : '否' }
            ]
        };
    }

    function walkSection(v) {
        var rd = v.reading;
        var rows = [];
        var w = objOf(v.walk) || {};
        ['entered', 'done', 'finished'].forEach(function (key) {
            var o = objOf(w[key]);
            if (!o) return;
            rows.push({
                step: key === 'entered' ? '进入第一步' : (key === 'done' ? '逐步做过' : '声明收尾'),
                ok: o.ok === true ? '是' : '否',
                reason: textOf(o.reason),
                face: textOf(o.face) || ''
            });
        });
        return {
            kind: 'table', title: '现场会话三步（enter / done / finish）',
            columns: [
                { key: 'step', label: '动作' },
                { key: 'ok', label: '被接受' },
                { key: 'reason', label: '由头' },
                { key: 'face', label: '之后档位' }
            ],
            rows: rows,
            emptyText: '（没给现场会话：页面只读数，不动引导状态）'
        };
    }

    function verifySection(v) {
        var c = objOf(v.check) || {};
        var probs = listOf(c.problems).map(function (p) { return { key: '问题', why: textOf(p) }; });
        var mode = textOf(c.mode) || 'internal';
        return {
            kind: 'note', title: '自证',
            text: '模式 ' + mode + '：' + (mode === 'recomputed'
                ? '给了事件日志，已从头重放逐项对过。'
                : '只给了读数，验的是账平与不变式，验不了过程——这一条不许当成「过程已验」。') +
                ' 检查项 ' + fmt(c.checked) + ' 项。',
            items: probs.length ? probs : undefined
        };
    }

    function exportSection(v) {
        return {
            kind: 'note', title: '导出',
            text: v.exportMd
                ? 'md 全文 ' + textOf(v.exportMd).length + ' 字符；tsv 四列（step / state / requires / skip_reason），' +
                    '含 state 与 requires 两列的原文。预览见下，导出拿全文。'
                : '（还没读数可导出）',
            items: []
        };
    }

    function receiptSection(v) {
        var rd = v.reading;
        var rows = [];
        if (rd) {
            rows.push({ key: 'face', label: '档位', value: textOf(rd.face) });
            rows.push({ key: 'total', label: '总步', value: fmt(rd.total) });
            rows.push({ key: 'done', label: '做过', value: fmt(rd.done) });
            rows.push({ key: 'skipped', label: '跳过', value: fmt(rd.skipped) });
            rows.push({ key: 'remaining', label: '还没着落', value: fmt(rd.remaining) });
            rows.push({ key: 'coverage', label: '覆盖', value: fmt(rd.coverage) });
            rows.push({ key: 'cursor', label: '当前步', value: textOf(rd.cursor) || '（还没停在哪一步上）' });
            rows.push({ key: 'canFinish', label: '可收尾', value: rd.canFinish === true ? 'true' : 'false' });
            rows.push({ key: 'finished', label: '已收尾', value: rd.finished === true ? 'true' : 'false' });
        }
        return {
            kind: 'table', title: '回执（只写账，不抄步骤正文）',
            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
            rows: rows,
            emptyText: '（还没读数：不是「引导走完」，是没开过）'
        };
    }

    function previewSection(v) {
        return {
            kind: 'note', title: '导出预览（md）',
            text: v.exportMd ? clip(v.exportMd, PREVIEW_CHARS) : '（还没读数可导出）'
        };
    }

    function receiptOf(v) {
        var rd = v.reading;
        return {
            face: textOf(rd && rd.face),
            total: fmt(rd && rd.total),
            done: fmt(rd && rd.done),
            skipped: fmt(rd && rd.skipped),
            remaining: fmt(rd && rd.remaining),
            coverage: fmt(rd && rd.coverage),
            cursor: textOf(rd && rd.cursor),
            finished: rd && rd.finished === true ? 'true' : 'false',
            canFinish: rd && rd.canFinish === true ? 'true' : 'false',
            doneIds: listOf(rd && rd.doneIds).slice(0, RECEIPT_ID_CAP),
            skippedIds: listOf(rd && rd.skippedIds).slice(0, RECEIPT_ID_CAP),
            remainingIds: listOf(rd && rd.remainingIds).slice(0, RECEIPT_ID_CAP)
        };
    }

    function persistResult(v, persisted, why) {
        var rc = receiptOf(v);
        return {
            ok: persisted === true,
            persisted: persisted === true,
            reason: textOf(why),
            receipt: rc,
            face: textOf(v.face)
        };
    }

    /* ---------------- 页面装配 ---------------- */

    var PAGES = {
        Q66: {
            id: PAGE_ID,
            title: '首次上手引导',
            plan: 'L30-FA18',
            engine: { global: 'LonShaFirstRunTour', part: 'plan', file: 'first-run-tour.js' },
            read: function (env) {
                /* kit 由宿主给；没给就不许当它有 page() —— 用 blank 报「取不到骨架」。 */
                var kit = kitOf(env);
                if (!kit) {
                    return { face: 'absent', title: this.title, absentText: '取不到 player-page-kit：这一页画不出来，不是「引导走完了」', notes: [], kpis: [], sections: [], actions: [] };
                }
                var v = buildView(envOf(env.plugin, {
                    steps: env.steps, session: env.session, events: env.events,
                    current: env.current, lastReceipt: env.lastReceipt
                }));
                if (v.face === 'kernel-absent') {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只读 first-run-tour.js：不改写任何记忆（applied 恒 false），也不自己读时钟。'
                    ]);
                }
                if (v.face === 'absent' || v.face === 'error' || v.face === 'empty') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '页面四态', value: textOf(v.face) },
                            { label: '引导档位', value: textOf(v.tourFace) },
                            { label: '档位人话', value: textOf(TOUR_TITLE[v.tourFace]) || '未量' },
                            { label: '步骤', value: v.touched.steps ? String(listOf(v.steps).length) : '没给' },
                            { label: '现场会话', value: v.touched.session ? '有' : '没给' }
                        ],
                        sections: [
                            { kind: 'note', title: '为什么是这个档位', text: textOf(v.text) },
                            ledgerSection(v),
                            verifySection(v)
                        ],
                        notes: [textOf(v.text)],
                        actions: [
                            { id: 'walk', act: 'walk', label: '走一遍现场会话（只读）' },
                            { id: 'export-tsv', act: 'export-tsv', label: '导出 tsv' },
                            { id: 'export-md', act: 'export-md', label: '导出 md' },
                            { id: 'save-receipt', act: 'save-receipt', label: '把这份引导回执落盘' }
                        ]
                    });
                }
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '状态', value: textOf(v.tourFace) },
                        { label: '做到哪', value: textOf(v.reading && v.reading.text) },
                        { label: '做过 / 跳过 / 剩', value: fmt(v.reading && v.reading.done) + ' / ' +
                            fmt(v.reading && v.reading.skipped) + ' / ' + fmt(v.reading && v.reading.remaining) },
                        { label: '覆盖', value: fmt(v.reading && v.reading.coverage) },
                        { label: '可收尾', value: v.reading && v.reading.canFinish === true ? '是（还得声明）' : '否' }
                    ],
                    sections: [
                        statusSection(v),
                        coverageSection(v),
                        ledgerSection(v),
                        walkSection(v),
                        { kind: 'note', title: '当前步', text: currentText(v) },
                        verifySection(v),
                        exportSection(v),
                        previewSection(v),
                        receiptSection(v),
                        {
                            kind: 'note', title: '边界',
                            text: '页面只读内核：步骤表由调用方声明，本页不判断哪一步「值得做」。跳过带理由才算跳过，全部跳过不是看完了；剩余为零只是「可以收尾」，收尾仍要声明一次。verify 只给读数时是 internal 面，验不了过程——不许当成 recomputed 用。'
                        }
                    ],
                    notes: [textOf(v.reading && v.reading.text)],
                    actions: [
                        { id: 'walk', act: 'walk', label: '走一遍现场会话（只读）' },
                        { id: 'export-tsv', act: 'export-tsv', label: '导出 tsv' },
                        { id: 'export-md', act: 'export-md', label: '导出 md' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份引导回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'walk') return Promise.resolve(actWalk(env));
                if (actId === 'export-tsv') return Promise.resolve(actExport(env, 'tsv'));
                if (actId === 'export-md') return Promise.resolve(actExport(env, 'md'));
                if (actId === 'save-receipt') return Promise.resolve(actSaveReceipt(env));
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    /* 当前步一句人话：空指等于「还没停在哪一步上」，不是「正在第几步」。 */
    function currentText(v) {
        var rd = objOf(v.reading);
        if (!rd) return '还没开过引导：没有「当前步」可指。';
        var cur = textOf(rd.cursor);
        if (!cur) return '还没停在哪一步上（点 next 或选一步开始）——这不是「正在第 0 步」。';
        var blocked = listOf(rd.currentBlocked);
        if (blocked.length) {
            return '停在第 ' + cur + ' 步，但它被前置挡住：' + blocked.join('、') +
                '。这一步现在做不了，不是「已经做过了」。';
        }
        return '停在第 ' + cur + ' 步：' + fmt(rd.done) + ' / ' + fmt(rd.total) + ' 已做过。';
    }

    function envOf(plugin, value) {
        var o = objOf(value) || {};
        return {
            plugin: plugin, kit: kitOf({ plugin: plugin, kit: o.kit }) || kitOf({ kit: o.kit }),
            steps: o.steps, session: o.session, events: o.events,
            current: o.current, lastReceipt: o.lastReceipt
        };
    }

    function actWalk(env) {
        var K = kernelOf();
        var v = buildView(env);
        if (!K) return { ok: false, persisted: false, reason: 'kernel-absent' };
        if (!v.touched.session) {
            return { ok: false, persisted: false, reason: 'no-session', face: v.face };
        }
        var w = walkOf(K, v.session);
        var last = objOf(w.finished) || objOf(w.done) || objOf(w.entered);
        /* 读数取「走过之后」的 state，不是送进去的原 session：
           内核是纯函数，原 session 一步也没变。 */
        var after = objOf(w.state) || objOf(v.session);
        var rd = K.stateOf(after);
        return {
            ok: !!(last && last.ok),
            persisted: false,
            reason: textOf(last && last.reason),
            reading: rd,
            face: textOf(rd.face),
            session: after
        };
    }

    function actExport(env, format) {
        var v = buildView(env);
        if (v.face === 'kernel-absent') return { ok: false, persisted: false, reason: 'kernel-absent' };
        if (!v.reading) return { ok: false, persisted: false, reason: 'no-reading', face: v.face };
        var body = format === 'tsv' ? v.exportTsv : v.exportMd;
        return {
            ok: true,
            persisted: false,
            reason: format,
            face: v.face,
            preview: clip(body, PREVIEW_CHARS),
            length: textOf(body).length
        };
    }

    function actSaveReceipt(env) {
        var v = buildView(env);
        var S = storeOf();
        var rc = receiptOf(v);
        if (!S || !env.plugin) return persistResult(v, false, 'store-absent');
        try {
            var w = S.write(env.plugin, PAGE_ID, { receipt: rc });
            if (w && typeof w.then === 'function') {
                return w.then(function () { return persistResult(v, true, 'saved'); },
                    function () { return persistResult(v, false, 'write-failed'); });
            }
            return persistResult(v, !!(w && w.persisted), textOf(w && w.reason));
        } catch (err) {
            return persistResult(v, false, textOf((err && err.message) || err));
        }
    }

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, PREVIEW_CHARS: PREVIEW_CHARS,
        FACE_MAP: FACE_MAP, TOUR_TITLE: TOUR_TITLE, kitOf: kitOf,
        stepsOf: stepsOf, eventsOf: eventsOf, sessionOf: sessionOf, lastReceiptOf: lastReceiptOf,
        buildView: buildView, statusSection: statusSection, ledgerSection: ledgerSection,
        coverageSection: coverageSection, walkSection: walkSection, verifySection: verifySection,
        exportSection: exportSection, receiptSection: receiptSection, previewSection: previewSection,
        currentText: currentText, receiptOf: receiptOf, persistResult: persistResult,
        walkOf: walkOf, PAGES: PAGES
    });
}));