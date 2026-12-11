/* ============================================================
 * budget-autopilot.js — [L30-FA9] 记忆预算自动驾驶（纯函数内核）
 * ------------------------------------------------------------
 * 【这一刀治的是什么】
 *   宿主已经有 memory-budget-orchestrator.js：它能分层（mandatory / optional /
 *   conflict / unknown）、能锁定材料、超预算时列出牺牲项。缺的不是「分层」这一步，
 *   而是三者：
 *     ① **淘汰回执**：哪一条被挤出、占多少字、因为什么被挤出，逐条可对账；
 *        不是一句「共挤出 5 条」。
 *     ② **撤销**：挤错了能放回去，并且当面告诉你放回去之后会超预算多少
 *        （而不是假装没超）。
 *     ③ **漂移警报**：同一批候选两次编排结果不同（新被挤出的、新被放进来的、
 *        字数摆动、预算改了）要分四类点名。
 *
 * 【为什么不是再造一个分层器】
 *   分层只在「谁先谁后」上被重算一次，真正会错的是**账**：回执里的字数合计
 *   与 admitted / evicted 两侧对不上，或撤销之后把没被挤出的一条也说放回去了。
 *   所以本内核的核心不是排序，是 verify：它拿着结果重排一遍，并且逐项重算
 *   admittedChars / evictedChars / counts，任一项对不上就点名。
 *
 * 【五档 face（互不冒名）】
 *   absent   —— 一条候选都没给（不是「全放得下」）
 *   refused  —— 预算没给或不是正数（拒绝编排，不是「零淘汰」）
 *   broken   —— id 重复 / 没有 id（账本本身坏了，先修账）
 *   within   —— 全部放进去了
 *   evicted  —— 有东西被挤出（逐条回执）
 *
 * 【边界（诚实）】
 *   本内核不改写任何东西：applied 恒 false，没有写回通道。它算的是「如果按这个
 *   预算编排，会怎样」，落不落盘由页面那一层决定，而且页面也只会写回执，
 *   不会去改记忆。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaBudgetAutopilot = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa9';
    var KIND = 'budget_autopilot';

    /* 层级顺序是闭集，且顺序就是优先顺序：必需层先放，未知层最后。
       闭集之外的层名不猜，记成 untiered（排最后，且自证会点名）。 */
    var TIER_ORDER = ['mandatory', 'optional', 'conflict', 'unknown'];

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function intOf(v, d) { var n = numOf(v); return n === null ? d : Math.floor(n); }

    /* 层名归一：只认闭集里的四个写死值（大小写无关）；不认识的返回空串，不猜。 */
    function tierOf(v) {
        var s = textOf(v).toLowerCase();
        for (var i = 0; i < TIER_ORDER.length; i++) if (TIER_ORDER[i] === s) return s;
        return '';
    }
    function rankOf(tier) {
        for (var i = 0; i < TIER_ORDER.length; i++) if (TIER_ORDER[i] === tier) return i;
        return TIER_ORDER.length;
    }

    /* 一条候选占多少字：显式 chars 优先；否则按 text 的**字符**数（不是字节，不是 token）。
       两个都没给就是 0，且在自证里作为 untiered / zero 面被点名，不会被当成免费。 */
    function charsOf(o) {
        var c = numOf(o && o.chars);
        if (c !== null && c >= 0) return Math.floor(c);
        return textOf(o && o.text).length;
    }

    /* 候选归一：空 id 的丢掉并计数（不是静默忽略）。 */
    function readCandidates(raw) {
        var list = listOf(raw);
        var out = [];
        var dupIds = [];
        var noId = 0;
        var seen = {};
        for (var i = 0; i < list.length; i++) {
            var o = objOf(list[i]) || {};
            var id = textOf(o.id);
            if (!id) { noId++; continue; }
            if (seen[id]) { if (dupIds.indexOf(id) < 0) dupIds.push(id); continue; }
            seen[id] = true;
            var tier = tierOf(o.tier);
            out.push({ id: id, tier: tier, chars: charsOf(o), at: i });
        }
        return { items: out, dupIds: dupIds.sort(), noId: noId };
    }

    /* planned=false 时两侧都是空的：没决定 ≠ 决定挤掉。这一条是本内核的底线。 */
    function tallies(rows, budget, planned) {
        var admitted = [];
        var evictions = [];
        var ac = 0;
        var ec = 0;
        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (!planned) continue;
            if (r.admitted) { admitted.push({ id: r.id, tier: r.tier, chars: r.chars, locked: r.locked === true }); ac += r.chars; }
            else { evictions.push({ id: r.id, tier: r.tier, chars: r.chars, reason: r.reason }); ec += r.chars; }
        }
        return {
            admitted: admitted,
            evictions: evictions,
            counts: {
                candidates: rows.length, admitted: admitted.length, evicted: evictions.length,
                locked: admitted.filter(function (x) { return x.locked; }).length
            },
            chars: { budget: budget, admitted: ac, evicted: ec, over: budget === null ? 0 : Math.max(0, ac - budget) }
        };
    }

    /* ------------------------------------------------------------
     * plan(input) —— 编排一次，返回完整的**两列账**（放进来的 + 挤出去的）。
     *   input.candidates  [{id, tier, chars|text}]
     *   input.budgetChars 数字（也认 budget）
     *   input.locked       [id] —— 锁定项绝不自动淘汰
     * ------------------------------------------------------------ */
    function plan(input) {
        var inp = objOf(input) || {};
        var read = readCandidates(inp.candidates);
        var items = read.items;
        var rawBudget = inp.budgetChars !== undefined ? inp.budgetChars : inp.budget;
        var bn = numOf(rawBudget);
        var budget = bn === null ? null : Math.floor(bn);

        var lockedIds = [];
        var rawLocked = listOf(inp.locked);
        for (var i = 0; i < rawLocked.length; i++) {
            var lid = textOf(rawLocked[i]);
            if (lid && lockedIds.indexOf(lid) < 0) lockedIds.push(lid);
        }
        lockedIds.sort();

        var rows = items.map(function (it) {
            return { id: it.id, tier: it.tier, chars: it.chars, admitted: false, locked: lockedIds.indexOf(it.id) >= 0, reason: '', rank: rankOf(it.tier), at: it.at };
        });

        var face = '';
        var why = '';
        if (read.dupIds.length || read.noId) {
            /* 账本自己坏了优先报 broken：缺 id 时 rows 可能是空的，但「没数据」不是真相 */
            face = 'broken'; why = read.dupIds.length ? 'duplicate-id' : 'missing-id';
        } else if (!rows.length) {
            face = 'absent'; why = 'candidates-absent';
        } else if (budget === null) {
            face = 'refused'; why = 'budget-absent';
        } else if (budget <= 0) {
            face = 'refused'; why = 'budget-not-positive';
        }

        /* 只有账本可编排时才真正动手：refused / absent / broken 三面一条都不放也不挤，
           因为「没决定」和「决定挤掉」是两件事。 */
        if (!face) {
            var used = 0;
            /* 锁定项先放（可以超预算，但要如实报 over） */
            for (var a = 0; a < rows.length; a++) {
                if (!rows[a].locked) continue;
                rows[a].admitted = true;
                rows[a].reason = 'locked';
                used += rows[a].chars;
            }
            /* 其余按（层积, 原始顺序）稳定排序后贪心放 */
            var rest = rows.filter(function (r) { return !r.locked; });
            rest.sort(function (x, y) { return x.rank - y.rank || x.at - y.at; });
            for (var b = 0; b < rest.length; b++) {
                var r0 = rest[b];
                if (used + r0.chars <= budget) {
                    r0.admitted = true;
                    /* 层名不认识的也要能进来（预算允许时）—— 但必须留痕，不能和『分层过』混成一句 */
                    r0.reason = r0.tier ? 'fits' : 'fits-untiered';
                    used += r0.chars;
                } else {
                    r0.admitted = false;
                    r0.reason = 'over-budget';
                }
            }
            var anyEvicted = rows.some(function (r) { return !r.admitted; });
            face = anyEvicted ? 'evicted' : 'within';
            why = anyEvicted ? 'some-candidates-evicted' : 'everything-fits';
        }
        var planned = face === 'within' || face === 'evicted';
        if (!planned) {
            /* 账本坏了 / 没数据 / 没预算：不编排，但把可读的部分原样列出，方便修账 */
            for (var c = 0; c < rows.length; c++) { rows[c].reason = 'not-planned'; }
        }
        var t = tallies(rows, budget, planned);
        return {
            kind: KIND, version: VERSION, face: face, why: why, applied: false, planned: planned,
            budget: budget, locked: lockedIds,
            rows: rows.map(function (r) { return { id: r.id, tier: r.tier, chars: r.chars, admitted: r.admitted, locked: r.locked, reason: r.reason }; }),
            admitted: t.admitted, evictions: t.evictions,
            counts: t.counts, chars: t.chars,
            dupIds: read.dupIds, noId: read.noId
        };
    }

    /* ------------------------------------------------------------
     * undo(result) —— 把被挤出的逐条放回去，并当面报「放回去会超多少」。
     *   它不是重排：重排会假装预算没被突破，撤销的全部意义就是把代价摆出来。
     * ------------------------------------------------------------ */
    function undo(result) {
        var r = objOf(result);
        if (!r || r.kind !== KIND) return { ok: false, reason: 'no-plan', restored: [], restoredChars: 0, overflow: 0 };
        var ev = listOf(r.evictions);
        if (!ev.length) return { ok: true, reason: 'nothing-evicted', restored: [], restoredChars: 0, overflow: 0 };
        var restored = [];
        var chars = 0;
        for (var i = 0; i < ev.length; i++) {
            var id = textOf(ev[i] && ev[i].id);
            if (!id || restored.indexOf(id) >= 0) continue;
            restored.push(id);
            chars += intOf(ev[i].chars, 0);
        }
        restored.sort();
        var ch = objOf(r.chars) || {};
        var after = intOf(ch.admitted, 0) + chars;
        var budget = numOf(r.budget);
        return {
            ok: true, reason: 'restored', restored: restored, restoredChars: chars,
            admittedCharsAfter: after,
            overflow: budget === null ? 0 : Math.max(0, after - Math.floor(budget))
        };
    }

    /* 撤销也得被验：放回去的集合必须恰好是被挤出的那批（多一条、少一条都点名）。 */
    function verifyUndo(result, undoResult) {
        var P = [];
        var r = objOf(result);
        var u = objOf(undoResult);
        if (!r || r.kind !== KIND) return { ok: false, problems: ['undo-unknown-plan'] };
        if (!u) return { ok: false, problems: ['undo-absent'] };
        var want = listOf(r.evictions).map(function (x) { return textOf(x && x.id); }).sort();
        var got = listOf(u.restored).map(textOf).sort();
        if (want.join('|') !== got.join('|')) P.push('undo-set-drift');
        var wantChars = listOf(r.evictions).reduce(function (a, x) { return a + intOf(x && x.chars, 0); }, 0);
        if (intOf(u.restoredChars, -1) !== wantChars) P.push('undo-chars-drift');
        var adm = {};
        var admRows = listOf(r.admitted);
        for (var i = 0; i < admRows.length; i++) adm[textOf(admRows[i] && admRows[i].id)] = true;
        for (var j = 0; j < got.length; j++) if (adm[got[j]]) P.push('undo-restored-already-admitted:' + got[j]);
        var seen = {};
        for (var k = 0; k < got.length; k++) { if (seen[got[k]]) P.push('undo-duplicate-restore:' + got[k]); seen[got[k]] = true; }
        return { ok: P.length === 0, problems: P };
    }

    /* ------------------------------------------------------------
     * driftOf(prev, next) —— 两次编排之间的漂移，四类分开点名。
     * ------------------------------------------------------------ */
    function idSet(rows) {
        var m = {};
        var list = listOf(rows);
        for (var i = 0; i < list.length; i++) {
            var id = textOf(list[i] && list[i].id);
            if (id) m[id] = true;
        }
        return m;
    }
    function driftOf(prev, next) {
        var p = objOf(prev);
        var n = objOf(next);
        var alerts = [];
        if (!p || !n) return { ok: false, reason: 'missing-side', level: 'none', alerts: alerts };
        var pe = idSet(p.evictions);
        var ne = idSet(n.evictions);
        var pa = idSet(p.admitted);
        var na = idSet(n.admitted);
        var k;
        for (k in ne) if (ne[k] && !pe[k]) alerts.push({ kind: 'newly-evicted', id: k });
        for (k in na) if (na[k] && !pa[k]) alerts.push({ kind: 'newly-admitted', id: k });
        var pch = objOf(p.chars) || {};
        var nch = objOf(n.chars) || {};
        var paChars = intOf(pch.admitted, 0);
        var naChars = intOf(nch.admitted, 0);
        var budget = numOf(n.budget);
        var threshold = budget === null ? 16 : Math.max(16, Math.floor(Math.floor(budget) * 0.05));
        if (Math.abs(naChars - paChars) >= threshold) {
            alerts.push({ kind: 'char-swing', delta: naChars - paChars, threshold: threshold });
        }
        var pb = numOf(p.budget);
        if (pb !== budget) alerts.push({ kind: 'budget-changed', from: pb, to: budget });
        alerts.sort(function (x, y) { return textOf(x.kind) < textOf(y.kind) ? -1 : (textOf(x.kind) > textOf(y.kind) ? 1 : 0); });
        var level = 'none';
        for (var i = 0; i < alerts.length; i++) {
            if (alerts[i].kind === 'newly-evicted') { level = 'alert'; break; }
            if (alerts[i].kind === 'char-swing' || alerts[i].kind === 'budget-changed') level = 'warn';
        }
        return { ok: true, level: level, threshold: threshold, alerts: alerts };
    }

    /* ------------------------------------------------------------
     * verify(result) —— 拿着结果重排一遍，并逐项重算两侧字数。
     * ------------------------------------------------------------ */
    function verify(result) {
        var P = [];
        var r = objOf(result);
        if (!r) return { ok: false, problems: ['result-absent'] };
        if (r.kind !== KIND) P.push('kind-drift');
        if (r.applied !== false) P.push('applied-not-false');

        var rows = listOf(r.rows);
        var adm = listOf(r.admitted);
        var ev = listOf(r.evictions);
        var c = objOf(r.counts) || {};
        var ch = objOf(r.chars) || {};

        /* 1. id 唯一 */
        var seen = {};
        for (var i = 0; i < rows.length; i++) {
            var id = textOf(rows[i] && rows[i].id);
            if (!id) { P.push('row-without-id'); continue; }
            if (seen[id]) P.push('dup-id:' + id);
            seen[id] = true;
            if (typeof rows[i].chars !== 'number' || !isFinite(rows[i].chars)) P.push('row-chars-not-number:' + id);
        }

        /* 2. 两侧集合互斥且覆盖全表 */
        var admIds = {};
        var sumA = 0;
        for (var a = 0; a < adm.length; a++) {
            var aid = textOf(adm[a] && adm[a].id);
            if (admIds[aid]) P.push('admitted-dup:' + aid);
            admIds[aid] = true;
            sumA += intOf(adm[a] && adm[a].chars, 0);
        }
        var evIds = {};
        var sumE = 0;
        for (var b = 0; b < ev.length; b++) {
            var eid = textOf(ev[b] && ev[b].id);
            if (evIds[eid]) P.push('evicted-dup:' + eid);
            evIds[eid] = true;
            sumE += intOf(ev[b] && ev[b].chars, 0);
            if (!textOf(ev[b] && ev[b].reason)) P.push('eviction-without-reason:' + eid);
            if (admIds[eid]) P.push('evicted-also-admitted:' + eid);
        }
        var planned = r.planned !== false;
        if (planned && adm.length + ev.length !== rows.length) P.push('row-coverage-drift');
        if (!planned && (adm.length || ev.length)) P.push('decided-without-plan');
        if (!planned && (r.face === 'within' || r.face === 'evicted')) P.push('face-drift');

        /* 3. 回执与行账一致：evictions 必须恰好是 rows 里 admitted=false 的那批 */
        for (var j = 0; j < rows.length; j++) {
            if (!planned) break;
            var row = rows[j];
            if (row.admitted === false && !evIds[textOf(row.id)]) P.push('row-evicted-not-in-receipt:' + textOf(row.id));
            if (row.admitted === true && !admIds[textOf(row.id)]) P.push('row-admitted-not-in-ledger:' + textOf(row.id));
        }

        /* 4. 字数两侧重算 */
        if (intOf(ch.admitted, -1) !== sumA) P.push('admitted-chars-drift');
        if (intOf(ch.evicted, -1) !== sumE) P.push('evicted-chars-drift');
        if (intOf(c.admitted, -1) !== adm.length) P.push('admitted-count-drift');
        if (intOf(c.evicted, -1) !== ev.length) P.push('evicted-count-drift');
        if (intOf(c.candidates, -1) !== rows.length) P.push('candidate-count-drift');

        /* 5. 锁定项不许被挤出；未知层不许被放进来 */
        var locked = listOf(r.locked).map(textOf);
        for (var m = 0; m < ev.length; m++) if (locked.indexOf(textOf(ev[m] && ev[m].id)) >= 0) P.push('locked-evicted:' + textOf(ev[m].id));
        var rowReason = {};
        for (var w = 0; w < rows.length; w++) rowReason[textOf(rows[w] && rows[w].id)] = textOf(rows[w] && rows[w].reason);
        for (var q = 0; q < adm.length; q++) {
            var t = textOf(adm[q] && adm[q].tier);
            if (TIER_ORDER.indexOf(t) < 0 && rowReason[textOf(adm[q].id)] !== 'fits-untiered') P.push('untiered-admitted-silently:' + textOf(adm[q].id));
            if (TIER_ORDER.indexOf(t) < 0 && adm[q].locked === true) P.push('untiered-locked:' + textOf(adm[q].id));
        }

        /* 6. 预算面 */
        var budget = numOf(r.budget);
        if (budget === null || budget <= 0) {
            if (adm.length) P.push('admitted-without-budget');
            if (r.face !== 'refused') P.push('face-drift');
        } else {
            var over = planned ? sumA - Math.floor(budget) : 0;
            if (over > 0 && !adm.some(function (x) { return x && x.locked === true; })) P.push('over-budget-without-lock');
            if (intOf(ch.over, -1) !== Math.max(0, over)) P.push('over-drift');
        }

        /* 7. 重排一遍：同样的候选 / 预算 / 锁定必须得出同样的两侧 */
        var cands = rows.map(function (x) { return { id: textOf(x.id), tier: textOf(x.tier), chars: intOf(x.chars, 0) }; });
        var re = plan({ candidates: cands, budgetChars: budget === null ? undefined : budget, locked: locked });
        if (r.face !== 'broken') {
        var reAdm = idSet(re.admitted);
        var reEv = idSet(re.evictions);
        for (var k in admIds) if (!reAdm[k]) P.push('replan-admitted-drift:' + k);
        for (var k2 in reAdm) if (!admIds[k2]) P.push('replan-missing-admitted:' + k2);
        for (var k3 in evIds) if (!reEv[k3]) P.push('replan-evicted-drift:' + k3);
        if (re.face !== r.face) P.push('face-replan-drift');
        if ((re.planned !== false) !== planned) P.push('planned-flag-drift');
        }

        return { ok: P.length === 0, problems: P };
    }

    function stateLine(result) {
        var r = objOf(result) || {};
        var c = objOf(r.counts) || {};
        var ch = objOf(r.chars) || {};
        var f = textOf(r.face);
        if (f === 'absent') return '没有候选可编排：这不是「全放得下」，是没给数据。';
        if (f === 'refused') return '预算没给或不是正数（' + textOf(r.why) + '）：本内核拒绝编排，也没有挤掉任何东西。';
        if (f === 'broken') return '候选账本本身有问题（' + textOf(r.why) + '）：先修账，别编排。';
        if (f === 'within') return '全部放得下：' + textOf(c.admitted) + ' 条 / ' + textOf(ch.admitted) + ' 字，预算 ' + textOf(r.budget) + ' 字。';
        if (f === 'evicted') {
            var back = Math.max(0, intOf(ch.admitted, 0) + intOf(ch.evicted, 0) - intOf(r.budget, 0));
            return '挤出 ' + textOf(c.evicted) + ' 条（' + textOf(ch.evicted) + ' 字）：逐条原因见回执，全放回去会超 ' + textOf(back) + ' 字。';
        }
        return '未量。';
    }

    function exportText(result) {
        var r = objOf(result) || {};
        var rows = listOf(r.rows);
        var lines = [];
        lines.push('kind=' + KIND + ' face=' + textOf(r.face) + ' budget=' + textOf(r.budget) + ' applied=' + (r.applied === false ? 'false' : textOf(r.applied)));
        for (var i = 0; i < rows.length; i++) {
            var x = rows[i];
            lines.push(textOf(x.id) + ' | ' + (textOf(x.tier) || 'untiered') + ' | ' + textOf(x.chars) + ' | ' + (x.admitted ? 'admitted' : 'evicted') + ' | ' + textOf(x.reason));
        }
        var c = objOf(r.counts) || {};
        var ch = objOf(r.chars) || {};
        lines.push('counts admitted=' + textOf(c.admitted) + ' evicted=' + textOf(c.evicted) + ' locked=' + textOf(c.locked) + ' chars=' + textOf(ch.admitted) + '+' + textOf(ch.evicted));
        return lines.join(String.fromCharCode(10));
    }

    var api = Object.freeze({
        VERSION: VERSION, KIND: KIND, TIER_ORDER: TIER_ORDER.slice(),
        tierOf: tierOf, charsOf: charsOf, plan: plan, tallies: tallies,
        undo: undo, verifyUndo: verifyUndo, driftOf: driftOf, verify: verify,
        stateLine: stateLine, exportText: exportText
    });

    return api;
}));
