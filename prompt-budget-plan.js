/* ============================================================
 * prompt-budget-plan.js — [L30-FA15] 提示词预算编排（Q63 的算账内核）
 * ------------------------------------------------------------
 * 【取证结论：仓里已有的五件，都不是「按段分预算」】
 *   · prompt-budget-dynamic-allocator.js（v3.461）是类：按剧情态势给
 *     LonSha 与 RubyPhone 两大块分比例，再对超额部分按重要性修剪 —— 分的是
 *     「两大块」，不是「提示词里的各段」。
 *   · memory-budget-orchestrator.js（M8-O5）与 generation-material-budget-plan.js
 *     （L9-O5）分层的是**材料**（mandatory / optional / conflict / unknown），
 *     回答的是「哪条记忆先出局」。
 *   · adaptive-attention-budget-balancer.js（v3.461）管检索侧的注意力流控与
 *     摘要 / 事实两队的最低保障。
 *   · transparent-budget-allocation-receipt.js（L10-O5）给的是四个池
 *     （critical / contextual / atmosphere / world_lore）的回执。
 *   · budget-autopilot.js（L30-FA11）是本轮邻包：它算的是**候选材料的淘汰**
 *     与撤销，仍然以「条」为单位。
 *   缺的是**段**这一层：一段提示词有自己的**底线**（不能少于）与**顶线**
 *   （给了也用不上），预算不够时按什么比例削、削完剩多少、底线本身就超了
 *   该谁让——这一层没人算。本包只算这一层，不碰「哪条记忆先出局」。
 *
 * 【为什么核心是 verify 而不是排序】
 *   本包的分配是**可重算**的：给回原始各段与预算，任何人拿同一份输入都能
 *   重跑出同一个分配。所以 verify 的职责是「重算并逐段对账」，而不是相信
 *   结果里的合计数。真正会错的是账：分到的 + 削掉的 ≠ 这一段真正要的、
 *   合计分出去比预算还多、底线被削穿了、占比与分到的对不上。
 *
 * 【六档 face（互不冒名）】
 *   absent     —— 一段都没给（不是「全都放得下」）
 *   broken     —— 预算没给 / 不是正数 / 段没有名字 / 名字重复 / 底线高于顶线
 *                 （尺子本身坏了，先修尺子，不编排）
 *   empty      —— 给了空数组（0 段）
 *   infeasible —— 各段底线之和已经超过预算：这不是「削一削就好」，是**配额
 *                 根本不够**，本包不发明分配，只报缺口与要谁让
 *   fits       —— 每段都按需要给足了（余量写进读数，不写「正好用完」）
 *   trimmed    —— 有段被削（逐段给出削掉多少、还剩多少）
 *
 * 【本包不做的事】
 *   不读时钟、不用随机数、不用正则；不写任何记忆；applied 恒 false。
 *   段/预算的单位由调用方声明（unit），本包只当它是同一个整数单位。
 * ============================================================ */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaPromptBudgetPlan = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '3.490.0';
    var NL = String.fromCharCode(10);
    var MAX_SECTIONS = 24;
    var MAX_ORDER = 12;
    var NAME_CAP = 40;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function isNum(v) { return typeof v === 'number' && isFinite(v); }
    function round4(v) { return Math.round(numOf(v) * 10000) / 10000; }

    /** 把值里的制表符与换行压成空格（逐字符，不用正则）。 */
    function flatOf(v) {
        var t = textOf(v);
        var tab = String.fromCharCode(9);
        var out = '';
        for (var i = 0; i < t.length; i++) {
            var ch = t.charAt(i);
            if (ch === tab || ch === NL || ch === String.fromCharCode(13)) out += ' ';
            else out += ch;
        }
        return out;
    }

    /** 段名：name / id / key / section / label 取第一个非空。 */
    function idOf(sec) {
        var o = objOf(sec);
        if (!o) return '';
        var cands = [o.name, o.id, o.key, o.section, o.label];
        for (var i = 0; i < cands.length; i++) {
            var t = textOf(cands[i]).trim();
            if (t) return t;
        }
        return '';
    }

    /** 段标题（给人看的那一句）：title / label / name / id，截断到 40 字符。 */
    function titleOf(sec) {
        var o = objOf(sec);
        if (!o) return '';
        var cands = [o.title, o.label, o.name, o.id, o.key, o.section];
        for (var i = 0; i < cands.length; i++) {
            var t = textOf(cands[i]).trim();
            if (t) return t.length > NAME_CAP ? (t.slice(0, NAME_CAP) + '…') : t;
        }
        return '';
    }

    /**
     * 归一化一段：要（want）/ 底线（floor）/ 顶线（cap 实际参与分配的上限）。
     * 底线高于「要」时不强塞：段自己只要这么多，底线就按它要的封顶，并记 flooredDown。
     */
    function normOne(sec) {
        var o = objOf(sec);
        var id = idOf(sec);
        var out = {
            id: id, title: titleOf(sec),
            want: 0, min: 0, max: 0, floor: 0, cap: 0, maxExplicit: false,
            demand: 0, overCap: 0, flooredDown: false, row: 0
        };
        if (!o) return out;
        out.want = isNum(o.want) ? o.want : (isNum(o.tokens) ? o.tokens : NaN);
        out.min = isNum(o.min) ? o.min : (isNum(o.floor) ? o.floor : 0);
        out.maxExplicit = isNum(o.max) || isNum(o.cap);
        out.max = isNum(o.max) ? o.max : (isNum(o.cap) ? o.cap : out.want);
        out.row = isNum(o.row) ? o.row : 0;
        return out;
    }

    /**
     * 分配：底线上先给足，剩下的按各段的「可削余量」等比分。
     * 取整用最大余数法（余数相同按输入顺序），因此同一输入两次分配逐段相同，
     * 且分出去的总和恰好等于预算（能分完时）。
     */
    function allocate(rows, budget, floors) {
        var n = rows.length;
        var allotted = [];
        var i;
        for (i = 0; i < n; i++) allotted.push(rows[i].floor);
        var head = [];
        var totalHead = 0;
        for (i = 0; i < n; i++) {
            var h = rows[i].demand - rows[i].floor;
            if (h < 0) h = 0;
            head.push(h);
            totalHead += h;
        }
        var remaining = budget - floors;
        if (remaining < 0) remaining = 0;
        if (!totalHead) return allotted;
        var frac = [];
        var used = 0;
        for (i = 0; i < n; i++) {
            var raw = head[i] * remaining / totalHead;
            var base = Math.floor(raw);
            if (base > head[i]) base = head[i];
            allotted[i] = rows[i].floor + base;
            used += base;
            frac.push(raw - base);
        }
        var left = budget - floors - used;
        if (left > 0) {
            var idx = [];
            for (i = 0; i < n; i++) idx.push(i);
            idx.sort(function (a, b) {
                if (frac[b] !== frac[a]) return frac[b] - frac[a];
                return a - b;
            });
            var guard = 0;
            while (left > 0 && guard < n * 4) {
                var moved = false;
                for (var k = 0; k < idx.length && left > 0; k++) {
                    var j = idx[k];
                    if (allotted[j] < rows[j].demand) { allotted[j] += 1; left -= 1; moved = true; }
                }
                if (!moved) break;
                guard++;
            }
        }
        return allotted;
    }

    function plan(input) {
        var inp = objOf(input) || {};
        var sections = inp.sections;
        var budget = inp.budget;
        var maxSections = isNum(inp.maxSections) ? Math.max(1, Math.floor(inp.maxSections)) : MAX_SECTIONS;
        var res = {
            kind: 'prompt-budget-plan', version: VERSION, applied: false,
            face: '', why: '',
            unit: textOf(inp.unit) || 'unit',
            budget: isNum(budget) ? budget : null,
            maxSections: maxSections,
            sections: [],
            order: [],
            orderTruncated: false,
            dropped: 0,
            flooredDown: [],
            infeasible: null,
            counts: {
                sections: 0, kept: 0, requested: 0, demands: 0, floors: 0,
                allotted: 0, trimmed: 0, overCap: 0, slack: 0,
                trimmedSections: 0, flooredDown: 0, dropped: 0
            }
        };

        if (!Array.isArray(sections)) {
            res.face = 'absent';
            res.why = '一段提示词都没给——预算无从编排，不是「全都放得下」';
            return res;
        }
        if (!isNum(budget) || budget <= 0) {
            res.face = 'broken';
            res.why = '预算没给或不是正数：没有总额就没有分配，这不是「一条都不用削」';
            return res;
        }

        var all = listOf(sections);
        var noId = [];
        var seen = {};
        var dup = [];
        var badWant = [];
        var badMax = [];
        var rows = [];
        for (var i = 0; i < all.length; i++) {
            if (!objOf(all[i])) continue;
            var one = normOne(all[i]);
            if (!one.id) { if (noId.length < MAX_ORDER) noId.push('#' + (i + 1)); continue; }
            if (seen[one.id]) { if (dup.length < MAX_ORDER) dup.push(one.id); continue; }
            seen[one.id] = true;
            if (!isNum(one.want) || one.want < 0) { if (badWant.length < MAX_ORDER) badWant.push(one.id); continue; }
            if (one.min < 0) one.min = 0;
            if (one.max < 0) { if (badMax.length < MAX_ORDER) badMax.push(one.id); continue; }
            rows.push(one);
        }
        if (dup.length) {
            res.face = 'broken';
            res.why = '段名重复（' + dup.join(' / ') + '）：一条预算分给两个同名段，账会互相顶掉——先改名字';
            res.counts.sections = all.length;
            return res;
        }
        if (noId.length) {
            res.face = 'broken';
            res.why = '有段没有名字（' + noId.join(' / ') + '）：分到多少要能对回是哪一段';
            res.counts.sections = all.length;
            return res;
        }
        if (badWant.length) {
            res.face = 'broken';
            res.why = '有段的「要多少」不是非负数字（' + badWant.join(' / ') + '）：要多少都说不清，分多少都是编的';
            res.counts.sections = all.length;
            return res;
        }
        if (badMax.length) {
            res.face = 'broken';
            res.why = '有段的顶线是负数（' + badMax.join(' / ') + '）：顶线不可能比零还低';
            res.counts.sections = all.length;
            return res;
        }
        for (var b = 0; b < rows.length; b++) {
            var needFloor = Math.min(rows[b].min, rows[b].want);
            if (rows[b].maxExplicit && rows[b].max < needFloor) {
                res.face = 'broken';
                res.why = '第 ' + (b + 1) + ' 段（' + rows[b].id + '）的顶线 ' + rows[b].max +
                    ' 低于它自己的底线 ' + needFloor + '：两把尺子打架，先修尺子';
                res.counts.sections = all.length;
                return res;
            }
        }

        res.counts.sections = all.length;
        if (!rows.length) {
            res.face = 'empty';
            res.why = '段表是空的（0 段）——没有东西可分配，不是「预算正好用完」';
            return res;
        }

        var kept = rows.slice(0, maxSections);
        res.dropped = Math.max(0, rows.length - kept.length);
        var requested = 0;
        var demands = 0;
        var floors = 0;
        var overCap = 0;
        var j;
        for (j = 0; j < kept.length; j++) {
            var r = kept[j];
            r.floor = Math.min(r.min, r.want);
            if (r.min > r.want) {
                r.flooredDown = true;
                if (res.flooredDown.length < MAX_ORDER) res.flooredDown.push(r.id);
            }
            r.cap = Math.min(r.want, r.max);
            if (r.cap < r.floor) r.cap = r.floor;
            r.demand = r.cap;
            r.overCap = r.want - r.cap;
            requested += r.want;
            demands += r.demand;
            floors += r.floor;
            overCap += r.overCap;
        }

        res.counts = {
            sections: all.length, kept: kept.length,
            requested: round4(requested), demands: round4(demands), floors: round4(floors),
            allotted: 0, trimmed: 0, overCap: round4(overCap), slack: 0,
            trimmedSections: 0, flooredDown: res.flooredDown.length, dropped: res.dropped
        };

        if (floors > budget) {
            var over = [];
            for (var f = 0; f < kept.length; f++) {
                if (kept[f].floor > 0) over.push({ id: kept[f].id, floor: round4(kept[f].floor) });
            }
            over.sort(function (x, y) {
                if (y.floor !== x.floor) return y.floor - x.floor;
                return x.id < y.id ? -1 : (x.id > y.id ? 1 : 0);
            });
            res.face = 'infeasible';
            res.infeasible = {
                deficit: round4(floors - budget),
                floors: over.slice(0, MAX_ORDER),
                more: Math.max(0, over.length - MAX_ORDER)
            };
            res.why = '各段底线合计 ' + round4(floors) + ' 已经超过预算 ' + budget +
                '（差 ' + round4(floors - budget) + '）：配额根本不够，本包不发明分配，只报缺口与要谁让（表里的「削掉」是未满足量，不是已经削过的决定）';
            res.sections = kept.map(function (s) {
                return {
                    id: s.id, title: s.title, row: s.row,
                    want: round4(s.want), floor: round4(s.floor), cap: round4(s.cap),
                    overCap: round4(s.overCap), flooredDown: s.flooredDown,
                    allotted: 0, trimmed: round4(s.demand), share: 0
                };
            });
            res.counts.allotted = 0;
            res.counts.trimmed = round4(demands);
            return res;
        }

        var fits = demands <= budget;
        var allotted = fits ? kept.map(function (s) { return s.demand; }) : allocate(kept, budget, floors);
        var sumA = 0;
        var list = [];
        for (j = 0; j < kept.length; j++) {
            var s = kept[j];
            var a = allotted[j];
            sumA += a;
            list.push({
                id: s.id, title: s.title, row: s.row,
                want: round4(s.want), floor: round4(s.floor), cap: round4(s.cap),
                overCap: round4(s.overCap), flooredDown: s.flooredDown,
                allotted: round4(a),
                trimmed: round4(s.demand - a),
                share: round4(a / budget)
            });
        }
        var order = list.filter(function (x) { return x.trimmed > 0; });
        order.sort(function (x, y) {
            if (y.trimmed !== x.trimmed) return y.trimmed - x.trimmed;
            return x.id < y.id ? -1 : (x.id > y.id ? 1 : 0);
        });
        res.orderTruncated = order.length > MAX_ORDER;
        res.order = order.slice(0, MAX_ORDER);
        res.sections = list;
        res.counts.allotted = round4(sumA);
        res.counts.trimmed = round4(demands - sumA);
        res.counts.slack = round4(budget - sumA);
        res.counts.trimmedSections = order.length;

        if (fits) {
            res.face = 'fits';
            res.why = kept.length + ' 段按需要一共要 ' + round4(demands) + '，预算 ' + budget +
                (budget - demands > 0 ? '，还余 ' + round4(budget - demands) + '（余量不是「正好用完」）' : '，正好用完');
            return res;
        }
        res.face = 'trimmed';
        res.why = kept.length + ' 段一共要 ' + round4(demands) + '，预算只有 ' + budget +
            '：有 ' + order.length + ' 段被削，合计削掉 ' + round4(demands - sumA) +
            '，底线 ' + round4(floors) + ' 一点没动';
        return res;
    }

    /** 自证：给了原始各段与预算就重算逐段对账（recomputed），否则只查账目自洽（internal）。 */
    function verify(result, sections, budget) {
        var problems = [];
        var push = function (p) { if (problems.indexOf(p) < 0) problems.push(p); };
        var r = objOf(result);
        if (!r) return { ok: false, mode: 'internal', problems: ['result-absent'], checked: 0 };

        var counts = objOf(r.counts) || {};
        var list = listOf(r.sections);
        var bud = r.budget;
        var sumA = 0;
        var sumT = 0;
        var sumF = 0;
        var i;
        for (i = 0; i < list.length; i++) {
            var s = objOf(list[i]) || {};
            var a = numOf(s.allotted);
            var t = numOf(s.trimmed);
            var want = numOf(s.want);
            var cap = numOf(s.cap);
            var floor = numOf(s.floor);
            var id = textOf(s.id) || ('#' + (i + 1));
            sumA += a;
            sumT += t;
            sumF += floor;
            if (round4(a + t) !== round4(Math.min(want, cap))) push('section-not-conserved:' + id);
            if (r.face !== 'infeasible') {
                if (a + 0.0001 < floor) push('below-floor:' + id);
                if (a - 0.0001 > cap) push('above-target:' + id);
                if (a - 0.0001 > want) push('above-want:' + id);
            }
            if (isNum(bud) && bud > 0) {
                var wantShare = round4(a / bud);
                if (Math.abs(numOf(s.share) - wantShare) > 0.0001) push('share-drift:' + id);
            }
        }
        if (r.face === 'fits' || r.face === 'trimmed' || r.face === 'infeasible') {
            if (Math.abs(numOf(counts.allotted) - round4(sumA)) > 0.0001) push('allotted-sum-drift');
            if (Math.abs(numOf(counts.trimmed) - round4(sumT)) > 0.0001) push('trimmed-sum-drift');
            if (Math.abs(numOf(counts.floors) - round4(sumF)) > 0.0001) push('floor-sum-drift');
            if (isNum(bud) && sumA - 0.0001 > bud) push('budget-overrun');
        }
        if (r.face === 'trimmed' && !(numOf(counts.trimmed) > 0)) push('face-trimmed-with-nothing');
        if (r.face === 'fits' && numOf(counts.trimmed) > 0) push('face-fits-with-trimmed');
        if (r.face === 'infeasible') {
            if (sumA > 0) push('infeasible-with-allocation');
            var def = objOf(r.infeasible) ? numOf(r.infeasible.deficit) : 0;
            if (isNum(bud) && Math.abs(def - round4(numOf(counts.floors) - bud)) > 0.0001) push('deficit-drift');
        }
        var order = listOf(r.order);
        var needOrder = list.filter(function (x) { return numOf(x.trimmed) > 0; });
        if (r.face === 'infeasible') needOrder = [];
        needOrder.sort(function (x, y) {
            if (numOf(y.trimmed) !== numOf(x.trimmed)) return numOf(y.trimmed) - numOf(x.trimmed);
            return textOf(x.id) < textOf(y.id) ? -1 : (textOf(x.id) > textOf(y.id) ? 1 : 0);
        });
        if (r.face !== 'infeasible' && order.length !== Math.min(needOrder.length, MAX_ORDER)) push('order-length-drift');
        else if (r.face !== 'infeasible') {
            for (i = 0; i < order.length; i++) {
                if (numOf(order[i].trimmed) <= 0) push('order-has-untrimmed');
                if (order[i].id !== needOrder[i].id) push('order-drift');
            }
        }
        if (r.applied !== false) push('applied-not-false');

        var mode = 'internal';
        if (Array.isArray(sections) && isNum(budget)) {
            var again = plan({
                sections: sections, budget: budget,
                maxSections: isNum(r.maxSections) ? r.maxSections : MAX_SECTIONS,
                unit: r.unit
            });
            mode = 'recomputed';
            if (again.face !== r.face) push('face-drift:' + textOf(r.face) + '->' + again.face);
            else if (again.face === 'fits' || again.face === 'trimmed' || again.face === 'infeasible') {
                var mine = {};
                for (i = 0; i < again.sections.length; i++) mine[again.sections[i].id] = again.sections[i];
                for (i = 0; i < list.length; i++) {
                    var got = mine[textOf(list[i].id)];
                    if (!got) { push('section-missing:' + textOf(list[i].id)); continue; }
                    if (Math.abs(numOf(got.allotted) - numOf(list[i].allotted)) > 0.0001) push('allot-drift:' + textOf(list[i].id));
                    if (Math.abs(numOf(got.trimmed) - numOf(list[i].trimmed)) > 0.0001) push('trim-drift:' + textOf(list[i].id));
                }
                if (Math.abs(numOf(again.counts.allotted) - numOf(counts.allotted)) > 0.0001) push('allotted-total-drift');
                if (Math.abs(numOf(again.counts.requested) - numOf(counts.requested)) > 0.0001) push('requested-drift');
            }
        }
        return { ok: problems.length === 0, mode: mode, problems: problems, checked: list.length + 1 };
    }

    /** 导出：md（给人看，带余量/缺口/削的顺序）或 tsv（给机器看）。 */
    function exportText(result, opts) {
        var r = objOf(result) || {};
        var format = textOf((objOf(opts) || {}).format) || 'md';
        var list = listOf(r.sections);
        var counts = objOf(r.counts) || {};
        var i;
        if (format === 'tsv') {
            var head = ['section', 'id', 'want', 'floor', 'cap', 'allotted', 'trimmed', 'share'].join(String.fromCharCode(9));
            var out = [head];
            for (i = 0; i < list.length; i++) {
                var s = list[i];
                out.push([
                    flatOf(s.title),
                    textOf(s.id), numOf(s.want), numOf(s.floor), numOf(s.cap),
                    numOf(s.allotted), numOf(s.trimmed), numOf(s.share)
                ].join(String.fromCharCode(9)));
            }
            return out.join(NL);
        }
        var lines = [];
        lines.push('# 提示词预算编排（' + textOf(r.face) + '）');
        lines.push('');
        lines.push('- 预算：' + numOf(r.budget) + ' ' + textOf(r.unit) + '；余量：' + numOf(counts.slack));
        lines.push('- 各段要：' + numOf(counts.requested) + '；底线：' + numOf(counts.floors) +
            '；分出去：' + numOf(counts.allotted) + '；削掉：' + numOf(counts.trimmed));
        lines.push('- ' + textOf(r.why));
        lines.push('');
        lines.push('| 段 | 要 | 底线 | 顶线 | 分到 | 削掉 | 占比 |');
        lines.push('|---|---|---|---|---|---|---|');
        for (i = 0; i < list.length; i++) {
            var x = list[i];
            lines.push('| ' + textOf(x.title) + ' | ' + numOf(x.want) + ' | ' + numOf(x.floor) + ' | ' +
                numOf(x.cap) + ' | ' + numOf(x.allotted) + ' | ' + numOf(x.trimmed) + ' | ' + numOf(x.share) + ' |');
        }
        if (listOf(r.order).length) {
            lines.push('');
            lines.push('削的顺序（削得多的在前）：');
            for (i = 0; i < listOf(r.order).length; i++) {
                lines.push((i + 1) + '. ' + textOf(r.order[i].title) + ' 削掉 ' + numOf(r.order[i].trimmed));
            }
            if (r.orderTruncated) lines.push('…还有更多被削的段未列出');
        }
        if (r.dropped) lines.push('', '另有 ' + r.dropped + ' 段超出上限未参与分配');
        return lines.join(NL);
    }

    return {
        VERSION: VERSION,
        MAX_SECTIONS: MAX_SECTIONS,
        idOf: idOf,
        titleOf: titleOf,
        normOne: normOne,
        allocate: allocate,
        plan: plan,
        verify: verify,
        exportText: exportText
    };
}));
