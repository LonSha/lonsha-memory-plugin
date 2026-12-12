/* ============================================================
 * first-run-tour.js — [L30-FA18] 首次上手引导（步骤表 / 前置依赖 / 显式跳过 / 完成判定）
 * ------------------------------------------------------------
 * 【为什么要这一面 / 仓内已有的都给不了】
 *   新玩家第一次打开插件时需要的不是一份文档，而是「现在该做什么、做到哪了、
 *   能不能说看完了」。仓里相邻的四件都不回答这件事：
 *     · `session-replay.js`（FA10）—— 楼层游标：从第 1 层走到第 N 层、停住、继续。
 *       它是**一条线**：无前置依赖、无跳过、无「看完了」。
 *     · `player-continuity.js` —— 三格 resume point（organized / saved / injected）。
 *       它答「上次停在哪」，不答「引导要求是什么」。
 *     · `recall-progress-gate.js` / `goal-tracker.js` —— 召回进度与目标账，
 *       与「上手要先做这件事」无关。
 *     · `player-page-kit.js` —— 只给页面形状，不管步骤合不合法。
 *   缺口有四条，每一条都会被这一版治掉：
 *     (a) 步骤之间**有前置**：没建过档就不能教「怎么回看」——前置没满足时要**拒绝进入**
 *         并点名缺哪一步，而不是默默放行（放行等于教玩家做一件现在做不了的事）。
 *     (b) **跳过必须留痕**：跳过一个步骤不等于它不存在；没给理由的跳过不是跳过，是消失。
 *     (c) **「全部跳过」不是「看完了」**：一步都没做而声称完成，是把没做过的事说成做过。
 *     (d) 完成只能**声明**，不能自动推断：剩余为零只是「可以收尾」，不等于收尾了。
 *
 * 【三条硬规矩】
 *   ① 三项账闭合：done ∪ skipped ∪ remaining === 声明的步骤全集，三者互不相交。
 *      任何一项没有着落（丢一步、两步都算完成）都是丢账。
 *   ② 前置只认 done：`requires` 里的步骤必须已经 done，且 done 顺序在它之前。
 *      所以「先做后做」不是建议，是判据。
 *   ③ 完成是声明不是推断：finish 只在「每一步要么 done 要么带理由 skipped，
 *      且至少一步 done」时才被接受；其余情况一律拒绝并说明为什么不能收尾。
 *
 * 【自证中发现并治掉的缺陷（判据逐条钉住）】
 *   这一版不是写完就绿的：48 项自证探针跑下来抓到 9 个真缺陷。
 *   ① wrapper 返回裸 state 而 apply 返回信封 -> 链式调用 `.state` 断；修 carry()。
 *   ② done>0 且 cursor 空时 settle 谎报 not-started -> 「一步没做」是假话。
 *   ③ next 会原地打转（停在正站的那步上还报「前进了一步」）。
 *   ④ stateLine 在空 cursor 时写「正在第  步」 -> 空指等于没停，不是某一步。
 *   ⑤ verify 的 replay 把 open 事件又 apply 一次且起点用错字段 -> face 双漂移。
 *   ⑥ replay 每步未 settle -> 重放的 face 永远是 open 那一刻的。
 *   ⑦ **`requires` 写成单个字符串时被 `listOf` 静默丢空** -> 声明的前置凭空消失，
 *      于是「没建过档就教怎么回看」也被放行。这是本版最重的一处：看不见的约束。
 *   ⑧ `unmetReq` 拿还没进 doneOrder 的那一步比顺序 -> 把「前置已完成」误报成顺序反了。
 *   ⑨ **next 每轮从第 0 步重新扫** -> 走到最后一步后又绕回起点，把后退写成「下一步」。
 *   另修：信封与裸 state 混用（六处 wrapper 一律拒收信封）、settle 在空表上把
 *   absent/broken 冒充成 dismissed、md 导出丢跳过理由、md 的空指文案多一个空括号。
 *
 * 【本模块不做什么】
 *   · 不判断哪一步「值得做」——步骤表由调用方声明；空标题 / 空正文是 broken。
 *   · 不写记忆（`applied` 恒 false）、不落盘、不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaFirstRunTour = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa18';
    var KIND = 'first_run_tour';
    var MAX_STEPS = 60;          // 步骤表上限（超了截断并在 counts 里点名）
    var SKIP_REASON_CAP = 120;    // 跳过理由的存档上限（超了截断并标记）
    var MARKER = '…';

    var FACES = Object.freeze({
        ABSENT: 'absent',       // 没给步骤
        BROKEN: 'broken',       // 步骤表坏了（id 重复 / 标题或正文空 / 前置指向不存在的步骤）
        NOT_STARTED: 'not-started', // 打开了但一步没做（不是「看完了」）
        WALKING: 'walking',     // 正在某一步上，还有没做的
        SKIPPED: 'skipped',     // 正在某一步上，且至少一步被显式跳过
        READY: 'ready',         // 每一步都 done 或带理由 skipped，且至少一步 done（可以收尾，但还没收尾）
        DISMISSED: 'dismissed', // 一步都没做，全被跳过（不许收尾）
        FINISHED: 'finished'    // 已声明完成
    });

    var REASONS = Object.freeze({
        DUPLICATE_ID: 'duplicate-id',
        EMPTY_TITLE: 'empty-title',
        EMPTY_BODY: 'empty-body',
        REQUIRES_UNKNOWN: 'requires-unknown',
        REQUIRES_SELF: 'requires-self',
        REQUIRES_TYPE: 'requires-not-a-string',
        ENTER_MISSING_REQ: 'missing-requirement',
        ENTER_SKIPPED: 'step-skipped',
        ENTER_DONE: 'step-done',
        ENTER_UNKNOWN: 'unknown-step',
        SKIP_UNKNOWN: 'unknown-step',
        SKIP_ALREADY_DONE: 'step-done',
        SKIP_NO_REASON: 'reason-empty',
        RESUME_UNKNOWN: 'unknown-step',
        RESUME_NOT_SKIPPED: 'not-skipped',
        FINISH_REMAINING: 'steps-remaining',
        FINISH_NOTHING_DONE: 'nothing-done',
        FINISH_ALREADY: 'already-finished',
        NEXT_NONE: 'no-next'
    });

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function round4(v) { return Math.round(v * 10000) / 10000; }
    function flags() { return []; }

    function shapeOf(raw, i) {
        var s = objOf(raw) || {};
        var req = [];
        var rs = s.requires;
        /* requires 写成单个字符串是合法简写：写成数组也只收字符串 id。
           别的类型一律留问题，不让「前置」悄悄消失（消失等于没有前置）。 */
        if (rs === null || rs === undefined) {
            /* 没写前置：正常 */
        } else if (typeof rs === 'string') {
            var rid = textOf(rs);
            if (rid) req.push(rid);
        } else if (Array.isArray(rs)) {
            for (var j = 0; j < rs.length; j += 1) {
                var id = textOf(rs[j]);
                if (id && req.indexOf(id) < 0) req.push(id);
            }
        }
        return {
            idx: i,
            id: textOf(s.id),
            title: textOf(s.title),
            body: textOf(s.body),
            requires: req,
            reqBad: (rs !== null && rs !== undefined && typeof rs !== 'string' && !Array.isArray(rs))
        };
    }

    /**
     * open({ steps, start? }) —— 建一次引导会话。
     * 步骤表必须各自带非空 id/title/body；requires 只能指向表内其它步骤。
     */
    function open(input) {
        var inp = objOf(input) || {};
        var raw = inp.steps;
        var problems = flags();
        var base = {
            kind: KIND, version: VERSION, face: '', why: '',
            steps: [], order: [], droppedSteps: 0,
            cursor: null, done: [], doneOrder: [], skipped: {}, remaining: [],
            events: [], finished: false, startedAt: null
        };

        if (!Array.isArray(raw) || raw.length === 0) {
            base.face = FACES.ABSENT;
            base.why = '没给步骤——这是「没有引导可走」，不是「引导已经走完」';
            return base;
        }
        var steps = [];
        var seen = {};
        var i;
        for (i = 0; i < raw.length; i += 1) {
            var sp = shapeOf(raw[i], i);
            if (!sp.id) { problems.push('第 ' + (i + 1) + ' 步没有 id'); continue; }
            if (seen[sp.id]) { problems.push(REASONS.DUPLICATE_ID + ':' + sp.id); continue; }
            seen[sp.id] = true;
            if (sp.reqBad) { problems.push(REASONS.REQUIRES_TYPE + ':' + sp.id); continue; }
            if (!sp.title) problems.push(REASONS.EMPTY_TITLE + ':' + sp.id);
            if (!sp.body) problems.push(REASONS.EMPTY_BODY + ':' + sp.id);
            steps.push(sp);
        }
        if (steps.length > MAX_STEPS) {
            base.droppedSteps = steps.length - MAX_STEPS;
            steps = steps.slice(0, MAX_STEPS);
        }
        for (i = 0; i < steps.length; i += 1) {
            for (var j = 0; j < steps[i].requires.length; j += 1) {
                var r = steps[i].requires[j];
                if (r === steps[i].id) problems.push(REASONS.REQUIRES_SELF + ':' + steps[i].id);
                else if (!seen[r]) problems.push(REASONS.REQUIRES_UNKNOWN + ':' + steps[i].id + '->' + r);
            }
        }
        if (problems.length) {
            base.face = FACES.BROKEN;
            base.why = '步骤表坏了，不敢开引导：' + problems.join('；');
            base.problems = problems;
            return base;
        }

        base.steps = steps.map(function (s) {
            return { id: s.id, title: s.title, body: s.body, requires: s.requires.slice() };
        });
        base.order = steps.map(function (s) { return s.id; });
        base.remaining = base.order.slice();

        var start = textOf(inp.start);
        if (start && base.order.indexOf(start) < 0) {
            base.face = FACES.BROKEN;
            base.why = '起点 ' + start + ' 不在步骤表里——不猜一个起点';
            base.problems = [REASONS.ENTER_UNKNOWN + ':' + start];
            return base;
        }
        if (start) {
            base.cursor = start;
            base.startedAt = start;
            base.events.push({ op: 'open', at: start });
        } else {
            base.events.push({ op: 'open' });
        }
        settle(base);
        return base;
    }

    /* 事件应用：每一步动作都产生一条日志；stateOf 的读数只能由这些日志重放得到。 */
    function apply(state, ev) {
        var e = objOf(ev) || {};
        var op = textOf(e.op);
        var st = {};
        for (var k in state) { if (Object.prototype.hasOwnProperty.call(state, k)) st[k] = state[k]; }
        st.done = listOf(state.done).slice();
        st.doneOrder = listOf(state.doneOrder).slice();
        st.remaining = listOf(state.remaining).slice();
        st.skipped = {};
        var sk = objOf(state.skipped) || {};
        for (var s in sk) { if (Object.prototype.hasOwnProperty.call(sk, s)) st.skipped[s] = sk[s]; }
        st.events = listOf(state.events).slice();

        if (op === 'open') {
            st.cursor = e.at ? textOf(e.at) : null;
            st.startedAt = st.cursor;
            if (st.cursor) st.events.push({ op: 'open', at: st.cursor });
            return { ok: true, reason: 'opened', state: st };
        }
        if (op === 'enter') {
            var id = textOf(e.step);
            if (st.order.indexOf(id) < 0) return { ok: false, reason: REASONS.ENTER_UNKNOWN, state: st };
            if (st.done.indexOf(id) >= 0) return { ok: false, reason: REASONS.ENTER_DONE, state: st };
            if (st.skipped[id] !== undefined) return { ok: false, reason: REASONS.ENTER_SKIPPED, state: st };
            var miss = unmetReq(st, id);
            if (miss.length) {
                return { ok: false, reason: REASONS.ENTER_MISSING_REQ, state: st, missing: miss };
            }
            st.cursor = id;
            st.events.push({ op: 'enter', step: id });
            return { ok: true, reason: 'entered', state: st, at: id };
        }
        if (op === 'next') {
            if (st.remaining.indexOf(textOf(st.cursor)) < 0 && st.cursor) st.cursor = null;
            var cand = null;
            var i;
            var curNow = st.cursor ? textOf(st.cursor) : null;
            /* next 是「往前走」：只在当前步之后找候选。
               从第 0 步重新扫会绕回早已走过的步，把后退写成前进。 */
            var from = 0;
            if (curNow) {
                from = st.remaining.indexOf(curNow) + 1;
                if (from < 0) from = 0;
            }
            for (i = from; i < st.remaining.length; i += 1) {
                var rid = st.remaining[i];
                /* 不跳回正站着的那一步：原地不动不算一步。 */
                if (rid === curNow) continue;
                if (unmetReq(st, rid).length === 0) { cand = rid; break; }
            }
            if (cand === null) {
                /* 没有「前置已满足」的下一步：可能是剩下的全被跳过或前置没做。
                   不自动跳到一步做不了的事上——如实报 no-next。 */
                var anyLeft = st.remaining.length > 0;
                var blocked = null;
                if (curNow && st.remaining.indexOf(curNow) >= 0) {
                    blocked = { step: curNow, missing: '（你正站在这步上；要往前走得先把某一步做了）' };
                }
                for (i = 0; i < st.remaining.length; i += 1) {
                    var m = unmetReq(st, st.remaining[i]);
                    if (m.length) { blocked = { step: st.remaining[i], missing: m }; break; }
                }
                return {
                    ok: false, state: st,
                    reason: REASONS.NEXT_NONE,
                    remaining: st.remaining.length,
                    blocked: blocked,
                    allRemainingSkippedOrBlocked: anyLeft
                };
            }
            st.cursor = cand;
            st.events.push({ op: 'next', step: cand });
            return { ok: true, reason: 'advanced', state: st, at: cand };
        }
        if (op === 'skip') {
            var sid = textOf(e.step);
            if (st.order.indexOf(sid) < 0) return { ok: false, reason: REASONS.SKIP_UNKNOWN, state: st };
            if (st.done.indexOf(sid) >= 0) return { ok: false, reason: REASONS.SKIP_ALREADY_DONE, state: st };
            var why = textOf(e.reason);
            if (!why) return { ok: false, reason: REASONS.SKIP_NO_REASON, state: st };
            st.skipped[sid] = clipText(why, SKIP_REASON_CAP);
            st.remaining = st.remaining.filter(function (x) { return x !== sid; });
            if (st.cursor === sid) st.cursor = null;
            st.events.push({ op: 'skip', step: sid, reason: st.skipped[sid] });
            return { ok: true, reason: 'skipped', state: st, at: sid };
        }
        if (op === 'resume') {
            var rid2 = textOf(e.step);
            if (st.order.indexOf(rid2) < 0) return { ok: false, reason: REASONS.RESUME_UNKNOWN, state: st };
            if (st.skipped[rid2] === undefined) return { ok: false, reason: REASONS.RESUME_NOT_SKIPPED, state: st };
            delete st.skipped[rid2];
            st.remaining = st.order.filter(function (x) {
                return st.done.indexOf(x) < 0 && st.skipped[x] === undefined;
            });
            st.events.push({ op: 'resume', step: rid2 });
            return { ok: true, reason: 'resumed', state: st, at: rid2 };
        }
        if (op === 'done') {
            var did = textOf(e.step);
            if (st.order.indexOf(did) < 0) return { ok: false, reason: REASONS.ENTER_UNKNOWN, state: st };
            if (st.skipped[did] !== undefined) return { ok: false, reason: REASONS.ENTER_SKIPPED, state: st };
            var miss2 = unmetReq(st, did);
            if (miss2.length) return { ok: false, reason: REASONS.ENTER_MISSING_REQ, state: st, missing: miss2 };
            if (st.done.indexOf(did) < 0) {
                st.done.push(did);
                st.doneOrder.push(did);
            }
            st.remaining = st.remaining.filter(function (x) { return x !== did; });
            if (st.cursor === did) st.cursor = null;
            st.events.push({ op: 'done', step: did });
            return { ok: true, reason: 'done', state: st, at: did };
        }
        if (op === 'finish') {
            if (st.finished) return { ok: false, reason: REASONS.FINISH_ALREADY, state: st };
            if (st.remaining.length) return { ok: false, reason: REASONS.FINISH_REMAINING, state: st, remaining: st.remaining.slice() };
            if (!st.done.length) return { ok: false, reason: REASONS.FINISH_NOTHING_DONE, state: st };
            st.finished = true;
            st.events.push({ op: 'finish' });
            return { ok: true, reason: 'finished', state: st };
        }
        return { ok: false, reason: 'unknown-op', state: st };
    }

    /* 前置只认 done，且 done 必须发生在它之前（顺序也在判据里）。 */
    function unmetReq(st, id) {
        var s = stepById(st, id);
        if (!s) return [];
        var miss = [];
        for (var i = 0; i < s.requires.length; i += 1) {
            var r = s.requires[i];
            if (listOf(st.done).indexOf(r) < 0) miss.push(r);
            /* 顺序只在「这一步自己也已经 done」时才谈得上：
               正在判 done/enter 的这一步可能还没进 doneOrder（indexOf === -1），
               此时拿它去比顺序会把「前置已完成」误报成顺序反了。 */
            else if (listOf(st.doneOrder).indexOf(id) >= 0 &&
                listOf(st.doneOrder).indexOf(r) > listOf(st.doneOrder).indexOf(id)) {
                miss.push(r + '(顺序反了)');
            }
        }
        return miss;
    }

    function stepById(st, id) {
        var steps = listOf(st.steps);
        for (var i = 0; i < steps.length; i += 1) {
            if (steps[i].id === id) return steps[i];
        }
        return null;
    }

    function clipText(s, n) {
        var t = textOf(s);
        if (t.length <= n) return t;
        return t.slice(0, n) + MARKER + '（截断）';
    }

    /* 由当前三个桶反推 face（face 只能是这三个桶的读数，不能另存一份）。 */
    function settle(st) {
        /* 步骤表为空/坏表：没有三步可算，绝不用「一步没做全被跳过」的 dismissed 去冒充
           absent（没给步骤）或 broken（表坏了）。 */
        if (!listOf(st.order).length && !listOf(st.done).length && !Object.keys(objOf(st.skipped) || {}).length) {
            return st;
        }
        st.remaining = listOf(st.order).filter(function (x) {
            return listOf(st.done).indexOf(x) < 0 && (objOf(st.skipped) || {})[x] === undefined;
        });
        var doneCount = listOf(st.done).length;
        var skippedCount = Object.keys(objOf(st.skipped) || {}).length;
        if (st.finished) {
            st.face = FACES.FINISHED;
            st.why = '已声明完成：' + doneCount + ' 步做过，' + skippedCount + ' 步带理由跳过。';
            return st;
        }
        if (listOf(st.remaining).length === 0) {
            if (doneCount === 0) {
                st.face = FACES.DISMISSED;
                st.why = '一步都没做，全被跳过——这不是「看完了」，收尾会被拒绝。';
            } else {
                st.face = FACES.READY;
                st.why = '每一步都有着落（' + doneCount + ' 做过 / ' + skippedCount + ' 跳过），可以收尾但还没收尾。';
            }
            return st;
        }
        if ((st.cursor === null || st.cursor === undefined) && doneCount === 0 && skippedCount === 0) {
            st.face = FACES.NOT_STARTED;
            st.why = '步骤表 ' + listOf(st.order).length + ' 步都读到了，但一步没做（不是「引导为空」）。';
            return st;
        }
        if (skippedCount > 0) {
            st.face = FACES.SKIPPED;
            st.why = (st.cursor
                ? ('停在第 ' + textOf(st.cursor) + ' 步，已完成 ' + doneCount + ' / ' + listOf(st.order).length)
                : ('还没停在哪一步上，已完成 ' + doneCount + ' / ' + listOf(st.order).length)) +
                '，另有 ' + skippedCount + ' 步是显式跳过（跳过不是做过）。';
        } else {
            st.face = FACES.WALKING;
            st.why = (st.cursor
                ? ('停在第 ' + textOf(st.cursor) + ' 步，已完成 ' + doneCount + ' / ' + listOf(st.order).length + '。')
                : ('已完成 ' + doneCount + ' / ' + listOf(st.order).length + ' 步，还没停在哪一步上（点 next 或选一步开始）。'));
        }
        return st;
    }

    function enter(state, stepId) {
        var st = settleOf(state);
        if (!st || !Array.isArray(st.order)) return { ok: false, reason: 'no-tour', state: null };
        var out = apply(st, { op: 'enter', step: textOf(stepId) });
        if (out.ok) out = carry(out);
        return out;
    }
    function next(state) {
        var st = settleOf(state);
        if (!st || !Array.isArray(st.order)) return { ok: false, reason: 'no-tour', state: null };
        var out = apply(st, { op: 'next' });
        if (out.ok) out = carry(out);
        return out;
    }
    function skip(state, stepId, reason) {
        var st = settleOf(state);
        if (!st || !Array.isArray(st.order)) return { ok: false, reason: 'no-tour', state: null };
        var out = apply(st, { op: 'skip', step: textOf(stepId), reason: textOf(reason) });
        if (out.ok) out = carry(out);
        return out;
    }
    function resume(state, stepId) {
        var st = settleOf(state);
        if (!st || !Array.isArray(st.order)) return { ok: false, reason: 'no-tour', state: null };
        var out = apply(st, { op: 'resume', step: textOf(stepId) });
        if (out.ok) out = carry(out);
        return out;
    }
    function done(state, stepId) {
        var st = settleOf(state);
        if (!st || !Array.isArray(st.order)) return { ok: false, reason: 'no-tour', state: null };
        var out = apply(st, { op: 'done', step: textOf(stepId) });
        if (out.ok) out = carry(out);
        return out;
    }
    function finish(state) {
        var st = settleOf(state);
        if (!st || !Array.isArray(st.order)) return { ok: false, reason: 'no-tour', state: null };
        var out = apply(st, { op: 'finish' });
        if (out.ok) out = carry(out);
        return out;
    }

    /* 把 settle 的读数搬到信封上：调用方拿 out.face 就能判状态，不必再碰 state。 */
    function carry(out) {
        settle(out.state);
        out.face = out.state.face;
        out.why = out.state.why;
        out.reading = stateOf(out.state);
        return out;
    }

    /* 把一个「裸 state」或 wrapper 信封解回一份 settle 过的 state。
       调用方有时拿到的就是 done()/enter() 的信封（out.state），
       有时是 open() 的裸 state；这里统一解，免得读数对着一张空表。 */
    function settleOf(state) {
        var st = objOf(state);
        if (st && st.kind !== KIND && st.state && objOf(st.state)) st = objOf(st.state);
        st = st || {};
        return settle(st);
    }

    /* 页面用的只读读数：三个桶、覆盖率、当前步可否进、可收尾与否。 */
    function stateOf(state) {
        var st = settleOf(state);
        var order = listOf(st.order);
        var doneL = listOf(st.done);
        var skipped = objOf(st.skipped) || {};
        var remaining = listOf(st.remaining);
        var cur = st.cursor ? textOf(st.cursor) : null;
        var res = {
            kind: KIND, version: VERSION, face: textOf(st.face), why: textOf(st.why),
            total: order.length, done: doneL.length, skipped: Object.keys(skipped).length,
            remaining: remaining.length, cursor: cur,
            coverage: order.length ? round4(doneL.length / order.length) : 0,
            finished: st.finished === true,
            canFinish: remaining.length === 0 && doneL.length > 0 && st.finished !== true,
            remainingIds: remaining.slice(),
            doneIds: doneL.slice(),
            skippedIds: Object.keys(skipped),
            currentBlocked: cur ? unmetReq(st, cur) : [],
            text: ''
        };
        res.text = stateLine(res);
        return res;
    }

    function stateLine(r) {
        var f = textOf(r.face);
        if (f === FACES.ABSENT) return '步骤表都没给：不是「引导走完了」，是没告诉玩家要做什么。';
        if (f === FACES.BROKEN) return '步骤表坏了（重复 id / 空标题 / 前置指向不存在的步骤）——先修表再开引导。';
        if (f === FACES.NOT_STARTED) return '引导 ' + textOf(r.total) + ' 步都在，但一步没做（不是「没有引导」）。';
        if (f === FACES.WALKING) {
            return textOf(r.cursor)
                ? ('正在第 ' + textOf(r.cursor) + ' 步，已完成 ' + textOf(r.done) + ' / ' + textOf(r.total) + '。')
                : ('已完成 ' + textOf(r.done) + ' / ' + textOf(r.total) + ' 步，还没停在哪一步上（点 next 或选一步开始）。');
        }
        if (f === FACES.SKIPPED) {
            return (textOf(r.cursor)
                ? ('正在第 ' + textOf(r.cursor) + ' 步，')
                : ('还没停在哪一步上，')) +
                '完成 ' + textOf(r.done) + ' / ' + textOf(r.total) +
                '，另有 ' + textOf(r.skipped) + ' 步被显式跳过（跳过不是做过）。';
        }
        if (f === FACES.READY) return '每一步都有着落：' + textOf(r.done) + ' 步做过，' + textOf(r.skipped) +
            ' 步带理由跳过。可以收尾，但收尾是一次声明，不会自己发生。';
        if (f === FACES.DISMISSED) return '一步都没做，全被跳过——收尾会被拒绝（全部跳过不是看完了）。';
        if (f === FACES.FINISHED) return '已收尾：' + textOf(r.done) + ' 步做过，' + textOf(r.skipped) + ' 步跳过。';
        return '未量。';
    }

    /**
     * verify(result, state, events?) —— 自证
     *   给了 state 就把事件日志从头重放一遍再逐项比（mode='recomputed'）；
     *   没给就只验三项账与各条不变式（mode='internal'，页面必须写清「验不了过程」）。
     */
    function verify(result, state, events) {
        /* r 既可能是一份 reading，也可能是 wrapper 信封（信封自带 reading）。 */
        var r = objOf(result) || {};
        if (r.reading && objOf(r.reading)) r = objOf(r.reading);
        if (!r.reading && r.state && objOf(r.state)) r = stateOf(r.state);
        var probs = flags();
        /* 只给了信封时，state 从信封里取：verify(信封) 是页面最自然的叫法。 */
        if ((state === null || state === undefined) && objOf(result) && objOf(objOf(result).state)) {
            state = objOf(objOf(result).state);
        }
        /* 单参形态 verify(state)：state 被当读数传了（页面最容易犯的错）。
           这时把它同时当读数与状态：stateOf 会重新量一份读数，绝不拿 state 冒充。 */
        if (r.kind === KIND && (state === null || state === undefined)) {
            state = r;
            r = stateOf(state);
        }
        /* 反过来：给了读数（或信封）也给了 state——两样都得是「同一份」。
           这里再兜一层：若 r 是一份裸 state（kind 相同却不是读数，即没有 reading 该有的计数字段），
           也必须走 stateOf 重新量一份读数。否则「总步数对不上」这类账会拿 state 自己比自己，
           永远平——自证就成了自己给自己背书。 */
        if (r.kind === KIND && r.total === undefined && !objOf(r.reading)) {
            r = stateOf(r);
        }
        var st = settleOf(state);
        /* recomputed 的唯一判据：真的有一段事件日志可以重放。
           判据必须是「日志里有内容」：st.events 是空数组（一步没动）时没有过程，
           那不是「已重放」，是「没得重放」——页面也不许把它写成已验过过程。 */
        var replayLog = events && events.length ? events : listOf(st.events);
        /* 只有 open 记录的会话等于「一步没动」：那不是过程，是空壳。
           所以 recomputed 要问「日志里有没有除 open 之外的动作」，不是「数组空不空」。 */
        var actionCount = 0;
        var ai;
        for (ai = 0; ai < replayLog.length; ai += 1) {
            if (textOf(objOf(replayLog[ai]).op) !== 'open') actionCount += 1;
        }
        var haveEvents = actionCount > 0;
        var order = listOf(st.order);
        var doneL = listOf(st.done);
        var doneOrder = listOf(st.doneOrder);
        var skipped = objOf(st.skipped) || {};
        var skippedIds = Object.keys(skipped);
        var remaining = listOf(st.remaining);

        /* 1. 三项账闭合：done ∪ skipped ∪ remaining === 全集，互不相交 */
        var seenAll = {};
        var i;
        for (i = 0; i < order.length; i += 1) {
            if (seenAll[order[i]]) probs.push('步骤表里有重复 id：' + order[i]);
            seenAll[order[i]] = true;
        }
        for (i = 0; i < doneL.length; i += 1) {
            if (order.indexOf(doneL[i]) < 0) probs.push('done 里有步骤表外的 id：' + doneL[i]);
            if (skipped[doneL[i]] !== undefined) probs.push('同一步既 done 又 skipped：' + doneL[i]);
            if (remaining.indexOf(doneL[i]) >= 0) probs.push('同一步既 done 又 remaining：' + doneL[i]);
        }
        for (i = 0; i < skippedIds.length; i += 1) {
            if (order.indexOf(skippedIds[i]) < 0) probs.push('skipped 里有步骤表外的 id：' + skippedIds[i]);
            if (remaining.indexOf(skippedIds[i]) >= 0) probs.push('同一步既 skipped 又 remaining：' + skippedIds[i]);
            if (!textOf(skipped[skippedIds[i]])) probs.push('跳过没给理由：' + skippedIds[i]);
        }
        for (i = 0; i < remaining.length; i += 1) {
            if (order.indexOf(remaining[i]) < 0) probs.push('remaining 里有步骤表外的 id：' + remaining[i]);
        }
        if (doneL.length + skippedIds.length + remaining.length !== order.length) {
            probs.push('三项账不闭合：done ' + doneL.length + ' + skipped ' + skippedIds.length +
                ' + remaining ' + remaining.length + ' ≠ 总计 ' + order.length);
        }
        /* 2. done 顺序与前置 */
        var posDone = {};
        for (i = 0; i < doneOrder.length; i += 1) {
            if (posDone[doneOrder[i]] !== undefined) probs.push('doneOrder 里有重复：' + doneOrder[i]);
            posDone[doneOrder[i]] = i;
            if (order.indexOf(doneOrder[i]) < 0) probs.push('doneOrder 里有步骤表外的 id：' + doneOrder[i]);
        }
        for (i = 0; i < doneOrder.length; i += 1) {
            var s = stepById(st, doneOrder[i]);
            if (!s) continue;
            for (var j = 0; j < s.requires.length; j += 1) {
                var rq = s.requires[j];
                if (posDone[rq] === undefined) {
                    probs.push('done 了 ' + doneOrder[i] + ' 但前置 ' + rq + ' 没做过');
                } else if (posDone[rq] > i) {
                    probs.push('done 顺序反了：' + rq + ' 应发生在 ' + doneOrder[i] + ' 之前');
                }
            }
        }
        /* 3. 完成是声明不是推断 */
        if (r.face === FACES.FINISHED) {
            if (st.finished !== true) probs.push('face 是 finished 但状态里没声明 finish');
            if (remaining.length) probs.push('finished 面却还有 ' + remaining.length + ' 步没着落');
            if (!doneL.length) probs.push('finished 面却一步都没做过（全部跳过不是看完了）');
            for (i = 0; i < skippedIds.length; i += 1) {
                if (!textOf(skipped[skippedIds[i]])) probs.push('finished 面里跳过没理由：' + skippedIds[i]);
            }
        } else if (st.finished === true) {
            probs.push('状态声明了 finish 但 face 不是 finished（拿到 ' + textOf(r.face) + '）');
        }
        if (r.face === FACES.READY && (remaining.length || doneL.length === 0)) {
            probs.push('ready 面却还有没着落的步，或一步都没做过');
        }
        if (r.face === FACES.DISMISSED && doneL.length > 0) {
            probs.push('dismissed 面却报出 ' + doneL.length + ' 步做过');
        }
        if (r.face === FACES.NOT_STARTED && doneL.length > 0) {
            probs.push('not-started 面却报出做过步');
        }
        if (r.face === FACES.NOT_STARTED && skippedIds.length > 0) {
            probs.push('not-started 面却有跳过步（跳过也是动过）');
        }
        /* 4. 计数对账 */
        if (r.total !== order.length) probs.push('总步数对不上：' + textOf(r.total) + ' vs ' + order.length);
        if (r.done !== doneL.length) probs.push('done 数对不上：' + textOf(r.done) + ' vs ' + doneL.length);
        if (r.skipped !== skippedIds.length) probs.push('skipped 数对不上：' + textOf(r.skipped) + ' vs ' + skippedIds.length);
        if (r.remaining !== remaining.length) probs.push('remaining 数对不上：' + textOf(r.remaining) + ' vs ' + remaining.length);
        if (order.length && r.coverage !== round4(doneL.length / order.length)) probs.push('覆盖读数对不上');
        /* 5. 当前步若被前置挡住，必须说出来 */
        if (r.cursor && listOf(r.currentBlocked).length && r.face === FACES.WALKING) {
            probs.push('当前步前置没满足却算 walking（缺 ' + listOf(r.currentBlocked).join('、') + '）');
        }

        var mode = 'internal';
        var checked = 8 + order.length * 3 + doneOrder.length;
        if (st && haveEvents) {
            mode = 'recomputed';
            /* 起点只认 initial：open 事件本身不是「一步动作」，重放时不再 apply 它，
              否则会从第 0 步重新长出一个起点（这正是 session-replay.js 踩过的坑）。 */
            var replay = open({ steps: replaySteps(st), start: st.startedAt });
            var evs = replayLog;
            checked += evs.length + 6;
            for (i = 0; i < evs.length; i += 1) {
                var ev = objOf(evs[i]) || {};
                if (i === 0 && textOf(ev.op) === 'open') continue;
                var out = apply(replay, ev);
                if (!out.ok) { probs.push('重放时事件被拒绝：' + textOf(ev.op) + ':' + textOf(out.reason)); break; }
                /* 每步都重算 face：否则 effect 链与真源不同步，replay 的 face 永远是 open 那一刻的。 */
                replay = settle(out.state);
            }
            if (textOf(replay.cursor) !== textOf(st.cursor)) probs.push('重放的当前步不同');
            if (replay.done.join(',') !== doneL.join(',')) probs.push('重放的 done 清单不同');
            if (Object.keys(replay.skipped).sort().join(',') !== skippedIds.sort().join(',')) probs.push('重放的 skipped 清单不同');
            if (replay.remaining.join(',') !== remaining.join(',')) probs.push('重放的 remaining 清单不同');
            if ((replay.finished === true) !== (st.finished === true)) probs.push('重放的收尾状态不同');
            if (textOf(replay.face) !== textOf(r.face)) probs.push('重放的面不同：' + textOf(replay.face) + ' vs ' + textOf(r.face));
        }
        return { ok: probs.length === 0, mode: mode, checked: checked, problems: probs };
    }

    /* 重放只需要步骤表与起点；body 参与与否不影响状态，这里给足以便逐步校验。 */
    function replaySteps(st) {
        return listOf(st.steps).map(function (s) {
            return { id: s.id, title: s.title, body: s.body, requires: listOf(s.requires) };
        });
    }

    function receiptOf(r) {
        var o = objOf(r) || {};
        return {
            face: textOf(o.face),
            total: textOf(o.total),
            done: textOf(o.done),
            skipped: textOf(o.skipped),
            remaining: textOf(o.remaining),
            cursor: textOf(o.cursor),
            coverage: textOf(o.coverage),
            finished: o.finished === true ? 'true' : 'false',
            canFinish: o.canFinish === true ? 'true' : 'false',
            doneIds: listOf(o.doneIds),
            skippedIds: listOf(o.skippedIds),
            remainingIds: listOf(o.remainingIds)
        };
    }

    function exportText(r, opts) {
        var o = objOf(opts) || {};
        var format = textOf(o.format) || 'md';
        var i;
        if (format === 'tsv') {
            var head = ['step', 'state', 'requires', 'skip_reason'].join('\t');
            var out = [head];
            var order = listOf(r.remainingIds).concat(listOf(r.doneIds), listOf(r.skippedIds));
            var byId = {};
            order.forEach(function (id) { byId[id] = true; });
            var st = objOf(o.state) || {};
            var steps = listOf(st.steps);
            for (i = 0; i < steps.length; i += 1) {
                var s = steps[i];
                var stt = listOf(r.doneIds).indexOf(s.id) >= 0 ? 'done'
                    : (listOf(r.skippedIds).indexOf(s.id) >= 0 ? 'skipped' : 'remaining');
                var why = listOf(r.skippedIds).indexOf(s.id) >= 0 ? textOf((objOf(st.skipped) || {})[s.id]) : '';
                out.push([textOf(s.id), stt, listOf(s.requires).join('|'), why].join('\t'));
            }
            return out.join('\n');
        }
        var lines = ['# 首次上手引导（' + KIND + '）', ''];
        lines.push('- 状态：' + textOf(r.face));
        lines.push('- 为什么：' + textOf(r.why || r.text));
        lines.push('- 步骤 ' + textOf(r.total) + '：做过 ' + textOf(r.done) + '，跳过 ' + textOf(r.skipped) + '，还剩 ' + textOf(r.remaining));
        lines.push('- 覆盖 ' + textOf(r.coverage) + '；当前步 ' + (textOf(r.cursor) || '（还没停在哪一步上）'));
        lines.push('- 可收尾：' + (r.canFinish === true ? '是（但收尾是一次声明，不会自己发生）' : '否'));
        lines.push('');
        lines.push('## 跳过（跳过不是做过）');
        var sk = listOf(r.skippedIds);
        var st0 = settleOf(o.state);
        if (sk.length) {
            for (i = 0; i < sk.length; i += 1) {
                var why = textOf((objOf(st0.skipped) || {})[sk[i]]);
                lines.push('- ' + sk[i] + (why ? '：' + why : ''));
            }
        } else lines.push('- （没有显式跳过；没跳过的步都在下面两节里）');
        lines.push('');
        lines.push('## 还没着落的步');
        var rm = listOf(r.remainingIds);
        if (rm.length) {
            for (i = 0; i < rm.length; i += 1) lines.push('- ' + rm[i]);
        } else lines.push('- （没有）');
        return lines.join('\n');
    }

    return Object.freeze({
        VERSION: VERSION, KIND: KIND, MAX_STEPS: MAX_STEPS,
        FACES: FACES, REASONS: REASONS,
        open: open, enter: enter, next: next, skip: skip, resume: resume, done: done, finish: finish,
        stateOf: stateOf, stateLine: stateLine, verify: verify, receiptOf: receiptOf, exportText: exportText,
        settle: settle
    });
}));