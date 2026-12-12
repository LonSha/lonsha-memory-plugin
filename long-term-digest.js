/* ============================================================
 * long-term-digest.js — [L30-FA17] 长期摘要（把一窗楼层压成一份能被审计的摘要）
 * ------------------------------------------------------------
 * 【为什么要这一面 / 仓内已有的都给不了】
 *   长期陪伴跑上几百楼之后，注入面必须把一窗过去压成一条。仓里相关的东西是：
 *     · `summary-provenance.js` —— 摘要**来源**溯源（这条摘要出自哪一楼哪一页，读取时验真）；
 *     · `ui-summary-tree.js`   —— 把逐楼摘要按楼层区间**摆成一棵树**（呈现层，不压缩）；
 *     · `memory-archaeology.js` —— 空缺四种具名（unknown/redacted/contradictory/missing_link）；
 *     · `oral-history-archive.js` —— 多视角并列，**明确拒绝**选出唯一真相；
 *     · `memory-season.js`     —— 哪条该浮现、哪条该沉寂（挑，不压）；
 *     · `preset-pack.js` / `gameplay-preset.js` —— 参数预设，跟文本压缩无关。
 *   它们全都回答「这条摘要可不可信 / 摆在哪 / 谁该冒头」，
 *   **没有一件回答**：把 40 楼压成 1200 字之后
 *     (a) 每楼各留了几个字、少了几个字？（不是「大概保留了主要内容」）
 *     (b) 必须留的线索（承诺、死讯、约定）到底有没有留下来？
 *     (c) 权重没给的楼被当成「最不重要」直接丢掉了吗？（没算出来 ≠ 不重要）
 *     (d) 摘要正文长度 = 留字 + 省略号 + 楼号前缀？还是「差不多这么长」？
 *     (e) 预算不够装下必留项时，是硬压成半截，还是当场报缺口？
 *   本包只做这一件事：给出**逐楼三项账**（留下 / 折掉 / 待定）与**可复算的正文**。
 *
 * 【三条硬规矩】
 *   ① 必留项先给足，永不削穿：`mustKeep` 命中的楼要么整条进摘要，要么整包报 `short`
 *      并点名「要谁让」（按长度降序，报的是**未满足量**，不是虚构的分配）。
 *      `short` 面**不产出摘要正文**——半截的必留线索比没有更坏。
 *   ② 权重缺席不当作 0：没给 `salience` 的楼**不参与自动裁剪**，整行进 `deferred`
 *      （待定）并单独报数；它不会被静悄悄当成「最不重要」。
 *   ③ 每个字都要落在账上：逐楼 `kept + dropped + deferred === len`；
 *      正文长度 `renderedChars === prefixChars + keptChars + markerChars`。
 *      省下来的额度如实报 `spareChars`，**不写成正好用完**。
 *
 * 【本模块不做什么】
 *   · 不判断哪条记忆「重要」——只按调用方给的 `salience` 排；没给就报待定。
 *   · 不写记忆（`applied` 恒 false）、不落盘、不读系统时钟、不用随机数、不用正则。
 *   · `coverage`（字数覆盖）与 `rowCoverage`（楼层覆盖）**分开报**，互不冒名：
 *      只有 4 行、每行很长时字数覆盖可能 0.9 而楼层覆盖只有 0.1。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaLongTermDigest = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa17';
    var PLAN = 'L30-FA17';
    var MIN_KEEP = 16;          // 少于这个字数的一段话不叫摘要，叫碎片
    var MAX_ROUNDS = 8;         // 溢出重分配轮数上限（超了就把余量如实报出来）
    var MARKER = '…';           // 被折掉内容的标记（1 个字，单独计账，不算留字）

    var FACES = Object.freeze({
        ABSENT: 'absent',       // 没给行
        BROKEN: 'broken',       // 行坏了（楼层不递增 / 权重越界 / 预算不是正整数）
        EMPTY: 'empty',         // 行都在，但全是空文本
        SHORT: 'short',         // 必留项自己就超预算 —— 报缺口，不产出正文
        TRIMMED: 'trimmed',     // 产出正文，但有楼被折掉或待定
        COMPLETE: 'complete'    // 一条不落地装下了
    });

    var REASONS = Object.freeze({
        MUST: 'must',               // 必留项，整条装入
        FITS: 'fits',               // 非必留，额度够，整条装入
        CUT: 'cut',                 // 非必留，额度不够，前面留后面折
        NARROW: 'narrow',           // 非必留，额度太碎，整条不装（碎片没有意义）
        UNWEIGHTED: 'unweighted',   // 没给权重 —— 不裁，进待定
        OVER_BUDGET: 'over-budget'  // 必留项超预算，这一楼没装进去
    });

    function isNum(v) { return typeof v === 'number' && isFinite(v); }
    function isInt(v) { return isNum(v) && Math.floor(v) === v; }
    function txt(v) { return v === null || v === undefined ? '' : String(v); }
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function round4(v) { return Math.round(v * 10000) / 10000; }
    function flags() { return []; }

    // 空文本判定：去掉首尾与中间所有空白后是否为空（不用正则，逐字判断）
    function isBlank(s) {
        var t = txt(s), i, c;
        for (i = 0; i < t.length; i += 1) {
            c = t.charAt(i);
            if (c !== ' ' && c !== '\t' && c !== '\n' && c !== '\r') return false;
        }
        return true;
    }

    // 一份「行」的规整读数：长度按原文计（含空白），这样三项账能逐字对上
    function shapeOf(row, idx) {
        var r = objOf(row) || {};
        var marks = listOf(r.marks).map(txt);
        return {
            idx: idx,
            floor: r.floor,
            text: r.text,
            len: txt(r.text).length,
            salience: isNum(r.salience) ? r.salience : null,
            marks: marks,
            id: 'f' + txt(r.floor)
        };
    }

    function digestOf(row, li, kept) {
        var body = txt(row.text).slice(0, kept);
        return '[' + txt(row.floor) + '] ' + body + (kept < row.len ? MARKER : '');
    }

    /**
     * plan({ rows, budget, mustKeep })
     *   rows     : [{ floor, text, salience?, marks? }]，floor 必须严格递增整数
     *   budget   : 正整数，摘要正文的字符预算
     *   mustKeep : ['promise', ...]，行上 marks 命中任一即为必留
     * 返回一份完整读数（含逐楼三项账、丢弃清单、待定清单、正文、自检标记）。
     */
    function plan(input) {
        var o = objOf(input) || {};
        var raw = o.rows;
        var budget = o.budget;
        var mustKeep = listOf(o.mustKeep).map(txt);
        var problems = flags();
        var base = {
            plan: PLAN, version: VERSION, face: '', why: '',
            budget: isInt(budget) ? budget : 0,
            mustKeep: mustKeep.slice(),
            rows: [], counts: null, dropped: [], deferred: [], shortOrder: [],
            digestText: '', order: [], gap: 0, spareChars: 0
        };

        if (!Array.isArray(raw)) {
            base.face = FACES.ABSENT;
            base.why = '没给行——这是「没有可压的窗口」，不是「窗口里什么都没发生」';
            return base;
        }
        if (raw.length === 0) {
            base.face = FACES.ABSENT;
            base.why = '行数组是空的——同样不是「这一段没内容」，是没喂进来';
            return base;
        }
        if (!isInt(budget) || budget <= 0) {
            base.face = FACES.BROKEN;
            base.why = '预算必须是正整数（拿到 ' + txt(budget) + '）——预算缺席时不猜一个数';
            return base;
        }

        var rows = [];
        var i, r0, prevFloor = null;
        for (i = 0; i < raw.length; i += 1) {
            r0 = objOf(raw[i]);
            if (!r0) { problems.push('第 ' + (i + 1) + ' 行不是对象'); continue; }
            if (!isInt(r0.floor)) { problems.push('第 ' + (i + 1) + ' 行的 floor 不是整数'); continue; }
            if (prevFloor !== null && r0.floor <= prevFloor) {
                problems.push('floor ' + r0.floor + ' 没有严格递增（上一楼是 ' + prevFloor + '）');
                continue;
            }
            prevFloor = r0.floor;
            if (typeof r0.text !== 'string') { problems.push('floor ' + r0.floor + ' 的 text 不是字符串'); continue; }
            if (r0.salience !== undefined && r0.salience !== null) {
                if (!isNum(r0.salience) || r0.salience < 0 || r0.salience > 1) {
                    problems.push('floor ' + r0.floor + ' 的 salience 越界（只在 0..1，或干脆不给）');
                    continue;
                }
            }
            rows.push(shapeOf(r0, rows.length));
        }
        if (problems.length) {
            base.face = FACES.BROKEN;
            base.why = '输入坏了，不敢压：' + problems.join('；');
            base.problems = problems;
            return base;
        }

        var anyText = false;
        for (i = 0; i < rows.length; i += 1) {
            if (!isBlank(rows[i].text)) { anyText = true; break; }
        }
        if (!anyText) {
            base.face = FACES.EMPTY;
            base.why = '行都在（' + rows.length + ' 楼）但全是空文本——空不是「已压缩」';
            return base;
        }

        // 必留项：marks 命中 mustKeep 之一
        var must = [], cand = [], unweighted = [];
        var mustTotal = 0, totalChars = 0;
        for (i = 0; i < rows.length; i += 1) {
            totalChars += rows[i].len;
            var isMust = false, j;
            for (j = 0; j < rows[i].marks.length; j += 1) {
                if (mustKeep.indexOf(rows[i].marks[j]) >= 0) { isMust = true; break; }
            }
            rows[i].must = isMust;
            if (isMust) { must.push(rows[i]); mustTotal += rows[i].len; }
            else if (rows[i].salience === null) unweighted.push(rows[i]);
            else cand.push(rows[i]);
        }

        // ① 必留项自己就超预算：报缺口，点名谁让，不产出正文
        if (mustTotal > budget) {
            var order = must.slice().sort(function (a, b) {
                if (b.len !== a.len) return b.len - a.len;
                return a.idx - b.idx;
            });
            base.face = FACES.SHORT;
            base.gap = mustTotal - budget;
            base.shortOrder = order.map(function (x) {
                return { id: x.id, floor: x.floor, len: x.len, over: Math.max(0, x.len - budget), marks: x.marks.slice() };
            });
            base.why = '必留项合计 ' + mustTotal + ' 字，预算 ' + budget + ' 字，差 ' + base.gap +
                ' 字——这一面不产出摘要（半截的必留线索比没有更坏），要么加预算，要么把上面点名的必留项降级';
            base.rows = rows.map(function (x) {
                return {
                    id: x.id, floor: x.floor, len: x.len, kept: 0, dropped: 0, deferred: x.len,
                    reason: REASONS.OVER_BUDGET, marks: x.marks.slice(), must: !!x.must
                };
            });
            base.counts = countOf(base.rows, { budget: budget, totalChars: totalChars, mustRows: must.length, mustKeptChars: 0, spareChars: 0, markerChars: 0, prefixChars: 0, renderedChars: 0, gap: base.gap });
            return base;
        }

        // ② 必留项先给足
        var allot = {};
        for (i = 0; i < must.length; i += 1) allot[must[i].id] = must[i].len;
        var left = budget - mustTotal;

        // ③ 剩下的额度按 salience 等比分给「有权重」的楼；没权重的不参与（进待定）
        for (i = 0; i < unweighted.length; i += 1) allot[unweighted[i].id] = 0;
        var rounds = 0, open = [], k;
        for (i = 0; i < cand.length; i += 1) { allot[cand[i].id] = 0; open.push(cand[i]); }
        while (left > 0 && open.length && rounds < MAX_ROUNDS) {
            var sumSal = 0;
            for (i = 0; i < open.length; i += 1) sumSal += open[i].salience;
            if (sumSal <= 0) break;
            var exact = [], frac = [], used = 0, pool = left;
            for (i = 0; i < open.length; i += 1) {
                var room = open[i].len - allot[open[i].id];
                var share = pool * open[i].salience / sumSal;
                var take = Math.floor(share);
                if (take > room) take = room;
                exact.push(take);
                frac.push({ i: i, rest: share - Math.floor(share), order: open[i].idx });
            }
            for (i = 0; i < exact.length; i += 1) { allot[open[i].id] += exact[i]; used += exact[i]; }
            // 最大余数法：剩下的零头和按小数部分降序、同余按输入序分（每楼最多再拿 1 字）
            var rest = pool - used;
            var fracOrder = frac.slice().sort(function (a, b) {
                if (b.rest !== a.rest) return b.rest - a.rest;
                return a.order - b.order;
            });
            for (i = 0; i < fracOrder.length && rest > 0; i += 1) {
                k = fracOrder[i].i;
                if (open[k].len - allot[open[k].id] <= 0) continue;
                allot[open[k].id] += 1; rest -= 1; used += 1;
            }
            left -= used;
            var nextOpen = [];
            for (i = 0; i < open.length; i += 1) {
                if (allot[open[i].id] < open[i].len) nextOpen.push(open[i]);
            }
            open = nextOpen;
            rounds += 1;
            if (used === 0) break;
        }

        // ④ 落账：逐楼给 kept / dropped / deferred
        var out = [], dropped = [], deferred = [], keptTotal = 0, droppedTotal = 0, deferredTotal = 0;
        var prefixChars = 0, markerChars = 0, keptRows = 0, droppedRows = 0, deferredRows = 0, narrowWaste = 0;
        var lines = [];
        for (i = 0; i < rows.length; i += 1) {
            var rw = rows[i], q = allot[rw.id], kept = 0, drop = 0, dfr = 0, reason = '';
            if (rw.must) {
                kept = rw.len; reason = REASONS.MUST;
            } else if (rw.salience === null) {
                dfr = rw.len; reason = REASONS.UNWEIGHTED;
            } else if (q >= rw.len) {
                kept = rw.len; reason = REASONS.FITS;
            } else if (q < MIN_KEEP) {
                drop = rw.len; reason = REASONS.NARROW; narrowWaste += q;
            } else {
                kept = q; drop = rw.len - q; reason = REASONS.CUT;
            }
            keptTotal += kept; droppedTotal += drop; deferredTotal += dfr;
            if (kept > 0) keptRows += 1;
            if (drop > 0) { droppedRows += 1; dropped.push({ id: rw.id, floor: rw.floor, len: rw.len, kept: kept, dropped: drop, reason: reason, marks: rw.marks.slice() }); }
            if (dfr > 0) { deferredRows += 1; deferred.push({ id: rw.id, floor: rw.floor, len: rw.len, reason: reason, marks: rw.marks.slice() }); }
            out.push({ id: rw.id, floor: rw.floor, len: rw.len, kept: kept, dropped: drop, deferred: dfr, reason: reason, marks: rw.marks.slice(), must: !!rw.must });
            if (kept > 0) {
                var line = digestOf(rw, i, kept);
                lines.push(line);
                prefixChars += ('[' + txt(rw.floor) + '] ').length;
                if (kept < rw.len) markerChars += MARKER.length;
            }
        }
        var digestText = lines.join('\n');
        // 余量 = 没人要的额度 + 被「太碎」整条丢掉那几楼白拿的额度
        // （后者是真的浪费了：预算扣了、正文里没字；不并进 spare 就成了「正好用完」）
        var spare = (left > 0 ? left : 0) + narrowWaste;
        var texts = {};
        for (i = 0; i < rows.length; i += 1) texts[rows[i].id] = txt(rows[i].text);

        base.rows = out;
        base.texts = texts;
        base.dropped = dropped;
        base.deferred = deferred;
        base.digestText = digestText;
        base.gap = 0;
        base.spareChars = spare;
        base.order = out.filter(function (x) { return x.kept > 0; }).map(function (x) { return x.id; });
        base.counts = countOf(out, {
            budget: budget, totalChars: totalChars, mustRows: must.length,
            mustKeptChars: mustTotal, spareChars: spare, markerChars: markerChars,
            prefixChars: prefixChars, joinChars: lines.length > 1 ? lines.length - 1 : 0,
            renderedChars: digestText.length, gap: 0,
            keptRows: keptRows, droppedRows: droppedRows, deferredRows: deferredRows,
            keptChars: keptTotal, droppedChars: droppedTotal, deferredChars: deferredTotal
        });
        if (droppedRows === 0 && deferredRows === 0) {
            base.face = FACES.COMPLETE;
            base.why = '全部 ' + out.length + ' 楼整条装下（' + totalChars + ' 字 ≤ 预算 ' + budget +
                ' 字），还剩 ' + spare + ' 字额度没用——余量如实报，不写成正好用完';
        } else {
            base.face = FACES.TRIMMED;
            base.why = '压出了 ' + (totalChars - droppedTotal - deferredTotal) + '/' + totalChars + ' 字：' +
                droppedRows + ' 楼被折（少了 ' + droppedTotal + ' 字），' +
                deferredRows + ' 楼待定（' + deferredTotal + ' 字，权重没给所以没敢裁）——折掉与待定是两回事';
        }
        return base;
    }

    // 'too-narrow' 整条丢掉的那部分，是额度没给够而不是额度没用，不算余量
    function narrowDrop(res) {
        var s = 0, i;
        for (i = 0; i < res.length; i += 1) {
            if (res[i].reason === REASONS.NARROW) s += res[i].dropped;
        }
        return s;
    }

    function countOf(rows, extra) {
        var e = objOf(extra) || {};
        var total = 0, kept = 0, drop = 0, dfr = 0, i;
        for (i = 0; i < rows.length; i += 1) {
            total += rows[i].len; kept += rows[i].kept; drop += rows[i].dropped; dfr += rows[i].deferred;
        }
        var totalChars = isNum(e.totalChars) ? e.totalChars : total;
        return {
            rows: rows.length,
            totalChars: totalChars,
            keptChars: isNum(e.keptChars) ? e.keptChars : kept,
            droppedChars: isNum(e.droppedChars) ? e.droppedChars : drop,
            deferredChars: isNum(e.deferredChars) ? e.deferredChars : dfr,
            keptRows: isNum(e.keptRows) ? e.keptRows : rows.filter(function (x) { return x.kept > 0; }).length,
            droppedRows: isNum(e.droppedRows) ? e.droppedRows : rows.filter(function (x) { return x.dropped > 0; }).length,
            deferredRows: isNum(e.deferredRows) ? e.deferredRows : rows.filter(function (x) { return x.deferred > 0; }).length,
            mustRows: isNum(e.mustRows) ? e.mustRows : rows.filter(function (x) { return x.must; }).length,
            mustKeptChars: isNum(e.mustKeptChars) ? e.mustKeptChars : 0,
            budget: isNum(e.budget) ? e.budget : 0,
            spareChars: isNum(e.spareChars) ? e.spareChars : 0,
            markerChars: isNum(e.markerChars) ? e.markerChars : 0,
            prefixChars: isNum(e.prefixChars) ? e.prefixChars : 0,
            renderedChars: isNum(e.renderedChars) ? e.renderedChars : 0,
            joinChars: isNum(e.joinChars) ? e.joinChars : 0,
            gap: isNum(e.gap) ? e.gap : 0,
            // 字数覆盖与楼层覆盖分开报，互不冒名
            coverage: totalChars > 0 ? round4((isNum(e.keptChars) ? e.keptChars : kept) / totalChars) : 0,
            rowCoverage: rows.length > 0 ? round4((isNum(e.keptRows) ? e.keptRows : 0) / rows.length) : 0
        };
    }

    /**
     * verify(result, rows, opts) —— 自证
     *   给了原始行与预算就重算一遍再逐项比（mode='recomputed'）；
     *   没给就只能验恒等式（mode='internal'，页面必须写清「验不了内容」）。
     */
    function verify(result, rows, opts) {
        var r = objOf(result) || {};
        var probs = flags();
        var i;
        var list = listOf(r.rows);
        var c = objOf(r.counts) || {};
        var kSum = 0, dSum = 0, fSum = 0, lSum = 0;

        for (i = 0; i < list.length; i += 1) {
            var x = list[i];
            if (x.kept + x.dropped + x.deferred !== x.len) {
                probs.push('楼 ' + txt(x.id) + ' 三项账不平：' + x.kept + '+' + x.dropped + '+' + x.deferred + ' ≠ ' + x.len);
            }
            if (x.kept < 0 || x.dropped < 0 || x.deferred < 0) probs.push('楼 ' + txt(x.id) + ' 出现负数字段');
            kSum += x.kept; dSum += x.dropped; fSum += x.deferred; lSum += x.len;
        }
        if (c.keptChars !== kSum) probs.push('留字合计对不上：账 ' + txt(c.keptChars) + ' vs 逐楼 ' + kSum);
        if (c.droppedChars !== dSum) probs.push('折字合计对不上：账 ' + txt(c.droppedChars) + ' vs 逐楼 ' + dSum);
        if (c.deferredChars !== fSum) probs.push('待定字合计对不上：账 ' + txt(c.deferredChars) + ' vs 逐楼 ' + fSum);
        if (c.totalChars !== lSum) probs.push('总字数对不上：账 ' + txt(c.totalChars) + ' vs 逐楼 ' + lSum);
        if (r.face !== FACES.SHORT && kSum > numOf(c.budget)) {
            probs.push('留字超预算：' + kSum + ' > ' + txt(c.budget));
        }
        if (numOf(c.renderedChars) !== txt(r.digestText).length) {
            probs.push('正文长度对不上：账 ' + txt(c.renderedChars) + ' vs 实际 ' + txt(r.digestText).length);
        }
        if (numOf(c.renderedChars) !== numOf(c.prefixChars) + kSum + numOf(c.markerChars) + numOf(c.joinChars)) {
            probs.push('正文长度 ≠ 楼号前缀 ' + txt(c.prefixChars) + ' + 留字 ' + kSum + ' + 省略号 ' + txt(c.markerChars) + ' + 换行 ' + txt(c.joinChars));
        }
        if (r.face !== FACES.SHORT && kSum + numOf(c.spareChars) !== numOf(c.budget)) {
            probs.push('预算没着落：留字 ' + kSum + ' + 余量 ' + txt(c.spareChars) + ' ≠ 预算 ' + txt(c.budget));
        }
        if (r.face === FACES.SHORT) {
            if (txt(r.digestText) !== '') probs.push('short 面不许产出摘要正文，实际有 ' + txt(r.digestText).length + ' 字');
            if (!(numOf(r.gap) > 0)) probs.push('short 面必须报出缺口（拿到 ' + txt(r.gap) + '）');
            if (!listOf(r.shortOrder).length) probs.push('short 面必须点名「要谁让」，实际一个都没点');
            var so = listOf(r.shortOrder);
            for (i = 1; i < so.length; i += 1) {
                if (so[i].len > so[i - 1].len) { probs.push('short 面的让序没按长度降序'); break; }
            }
        }
        if (r.face === FACES.COMPLETE && (dSum > 0 || fSum > 0)) {
            probs.push('complete 面却报出折掉 ' + dSum + ' 字 / 待定 ' + fSum + ' 字');
        }
        if (r.face === FACES.TRIMMED && dSum === 0 && fSum === 0) {
            probs.push('trimmed 面却既没折掉也没待定');
        }
        if (r.face === FACES.TRIMMED || r.face === FACES.COMPLETE) {
            var rebuilt = rebuild(r, list);
            if (rebuilt !== txt(r.digestText)) probs.push('拿逐楼 kept 重拼正文对不上');
            if (listOf(r.dropped).length > 0) {
                for (i = 0; i < listOf(r.dropped).length; i += 1) {
                    if (!(listOf(r.dropped)[i].dropped > 0)) probs.push('丢弃清单里出现没折字的楼 ' + txt(listOf(r.dropped)[i].id));
                }
            }
            if (listOf(r.deferred).length > 0) {
                for (i = 0; i < listOf(r.deferred).length; i += 1) {
                    if (listOf(r.deferred)[i].reason !== REASONS.UNWEIGHTED) {
                        probs.push('待定清单里混进了非「没给权重」的楼 ' + txt(listOf(r.deferred)[i].id));
                    }
                }
            }
        }

        var mode = 'internal';
        var checked = 1 + list.length * 3 + 6;
        if (Array.isArray(rows) || objOf(opts)) {
            mode = 'recomputed';
            var again = plan({ rows: rows, budget: objOf(opts) ? opts.budget : undefined, mustKeep: objOf(opts) ? opts.mustKeep : undefined });
            checked += 8;
            if (again.face !== r.face) probs.push('重算的状态不同：' + again.face + ' vs ' + txt(r.face));
            if (again.digestText !== txt(r.digestText)) probs.push('重算的正文不同');
            if (again.counts && again.counts.keptChars !== numOf(c.keptChars)) probs.push('重算的留字数不同');
            if (again.counts && again.counts.droppedChars !== numOf(c.droppedChars)) probs.push('重算的折字数不同');
            if (again.counts && again.counts.spareChars !== numOf(c.spareChars)) probs.push('重算的余量不同');
            if (numOf(again.gap) !== numOf(r.gap)) probs.push('重算的缺口不同');
            if (listOf(again.shortOrder).length !== listOf(r.shortOrder).length) probs.push('重算的让序条数不同');
            if (listOf(again.rows).length !== list.length) probs.push('重算的楼数不同');
            if (listOf(again.deferred).length !== listOf(r.deferred).length) probs.push('重算的待定楼数不同');
        }
        return { ok: probs.length === 0, mode: mode, checked: checked, problems: probs };
    }

    function numOf(v) { return isNum(v) ? v : (function () { var n = Number(v); return isFinite(n) ? n : 0; }()); }

    // 拿逐楼 kept 与原始文本重拼正文（与 plan 里的拼法同口径，不抄 digestText 自己）
    function rebuild(r, list) {
        var lines = [], i;
        for (i = 0; i < list.length; i += 1) {
            if (!(list[i].kept > 0)) continue;
            var src = originalOf(r, list[i].id);
            if (src === '') return '\u0000missing';
            var body = txt(src).slice(0, list[i].kept);
            lines.push('[' + txt(list[i].floor) + '] ' + body + (list[i].kept < list[i].len ? MARKER : ''));
        }
        return lines.join('\n');
    }

    function originalOf(r, id) {
        var t = objOf(r.texts);
        if (!t) return '';
        return txt(t[id]);
    }

    function receiptOf(r) {
        var c = objOf(objOf(r) ? r.counts : null) || {};
        var o = objOf(r) || {};
        return {
            face: txt(o.face),
            rows: numOf(c.rows),
            keptChars: numOf(c.keptChars),
            droppedChars: numOf(c.droppedChars),
            deferredChars: numOf(c.deferredChars),
            droppedRows: numOf(c.droppedRows),
            deferredRows: numOf(c.deferredRows),
            gap: numOf(o.gap),
            spareChars: numOf(c.spareChars),
            coverage: numOf(c.coverage),
            rowCoverage: numOf(c.rowCoverage)
        };
    }

    function exportText(r, opts) {
        var o = objOf(opts) || {};
        var format = txt(o.format) || 'md';
        var c = objOf((objOf(r) || {}).counts) || {};
        var rr = objOf(r) || {};
        var list = listOf(rr.rows);
        var i;
        if (format === 'tsv') {
            var head = ['floor', 'len', 'kept', 'dropped', 'deferred', 'reason', 'marks'].join('\t');
            var out = [head];
            for (i = 0; i < list.length; i += 1) {
                out.push([txt(list[i].floor), list[i].len, list[i].kept, list[i].dropped, list[i].deferred,
                    txt(list[i].reason), listOf(list[i].marks).join('|')].join('\t'));
            }
            return out.join('\n');
        }
        var lines = ['# 长期摘要（' + PLAN + '）', ''];
        lines.push('- 状态：' + txt(rr.face));
        lines.push('- 为什么：' + txt(rr.why));
        lines.push('- 楼 / 字数：' + numOf(c.rows) + ' 楼 / ' + numOf(c.totalChars) + ' 字，预算 ' + numOf(c.budget) + ' 字');
        lines.push('- 留字 ' + numOf(c.keptChars) + '，折掉 ' + numOf(c.droppedChars) + '，待定 ' + numOf(c.deferredChars) + '，余量 ' + numOf(c.spareChars));
        lines.push('- 字数覆盖 ' + numOf(c.coverage) + '，楼层覆盖 ' + numOf(c.rowCoverage) + '（两个不是一回事，别拿一个顶另一个）');
        lines.push('');
        lines.push('## 摘要正文');
        lines.push(txt(rr.digestText) ? txt(rr.digestText) : '（这一面没有正文：必留项装不下，先加预算或降级必留项）');
        lines.push('');
        lines.push('## 被折掉的楼');
        if (listOf(rr.dropped).length) {
            for (i = 0; i < listOf(rr.dropped).length; i += 1) {
                var d = listOf(rr.dropped)[i];
                lines.push('- ' + txt(d.id) + '：留 ' + d.kept + ' / 折 ' + d.dropped + '（' + txt(d.reason) + '）');
            }
        } else lines.push('- （没有）');
        lines.push('');
        lines.push('## 待定（权重没给，没敢裁）');
        if (listOf(rr.deferred).length) {
            for (i = 0; i < listOf(rr.deferred).length; i += 1) {
                var f = listOf(rr.deferred)[i];
                lines.push('- ' + txt(f.id) + '：' + f.len + ' 字整条待定（补 salience 再压）');
            }
        } else lines.push('- （没有）');
        return lines.join('\n');
    }

    return Object.freeze({
        VERSION: VERSION, PLAN: PLAN, MIN_KEEP: MIN_KEEP, MARKER: MARKER,
        FACES: FACES, REASONS: REASONS,
        plan: plan, verify: verify, exportText: exportText, receiptOf: receiptOf,
        countOf: countOf, isBlank: isBlank
    });
}));
