/* ============================================================
 * echo-engines.js - [L28-B1~B8] 本仓独有的八个记忆度量内核
 * ------------------------------------------------------------
 * 【为何是本仓独有】
 *   同类 15 个项目做的是「摘要 + 检索 + 注入」这条标准流水线，度量停在
 *   「命中率 / token 用量」。它们没有的一层是：**记忆本身的生命周期质量**。
 *   本仓 178 个哲学引擎已经把这一层拆到零件级，但那些引擎各算各的、口径不统一，
 *   没有一个统一出口能让人一眼看出「这段剧情现在健康吗」。
 *
 * 【本模块八个纯函数子内核，一律：入参宽松、出参四态、绝不猜】
 *   B1 echoDebt          回响债：说过却从未被再提起的话，按条数与权重算出「欠了多少回响」
 *   B2 perspectiveDrift  视角漂移：同一事件在不同角色视角下的叙述差异度（认清「谁在美化」）
 *   B3 silenceGap        沉默缺口：本该有回应的时间段里没有任何记录（不是「没事发生」）
 *   B4 hookDensity       钩子密度：每千字里挂上了多少个未解伏笔（过高 = 埋坑不填）
 *   B5 anchorStability   锚点稳定性：几条关键事实在历次版本里被动过几次（动得多 = 不可靠）
 *   B6 temporalCoherence 时序自洽：事件时间线里的逆序与超窗（因果不能倒着发生）
 *   B7 attentionBudget   注意力预算：注入候选按优先级分配额度，超了要说清谁被砍
 *   B8 narrativeHalfLife 叙事半衰期：每条记忆「还有多久该被复习」，按权重与年龄估
 *
 * 【纪律（与仓内既有口径一致）】
 *   · 缺输入 -> face='absent'，**不返回 0**：0 分与没量是两件事；
 *   · 有输入但一条都没有 -> face='empty'；
 *   · 数值一律 round 到 4 位，跨机器可复现（同输入同输出，不掺 Date.now）；
 *   · 不读 window / DOM / 网络：纯函数，可单测。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaEchoEngines = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaEchoEngines = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    var VERSION = '1.0.0';

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function asList(v) { return Array.isArray(v) ? v : []; }
    function asText(v) { return v === null || v === undefined ? '' : String(v); }
    function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
    function r4(v) { return Math.round(v * 10000) / 10000; }
    function idOf(x) { return asText(isObj(x) ? (x.id !== undefined ? x.id : x.subject) : x); }
    function textOf(x) { return asText(isObj(x) ? (x.text || x.content || x.summary) : x); }

    /* ---------------- B1 回响债 ---------------- */

    /**
     * echoDebt(items, opts) -> { face, rows, total, worst, stats }
     *   items: [{ id, text, subject, weight?, spokenAt?, echoedAt? }]
     *   一条记忆若「说过之后零次被再提起」，就欠一次回响；权重越高欠得越多。
     *   已被提起过的（echoedAt 有值 / echoes > 0）不欠。
     */
    function echoDebt(items, opts) {
        var o = isObj(opts) ? opts : {};
        var list = asList(items).filter(isObj);
        if (!list.length) return absentOrEmpty(items, { rows: [], total: 0, worst: null, stats: null });
        var rows = list.map(function (x) {
            var echoes = num(x.echoes, 0);
            var echoedAt = asText(x.echoedAt);
            var weight = num(x.weight, 1);
            var owed = (echoes > 0 || echoedAt) ? 0 : Math.max(0, weight);
            return { id: idOf(x), subject: asText(x.subject), weight: r4(weight), echoes: echoes, owed: r4(owed), text: textOf(x).slice(0, 60) };
        });
        var total = rows.reduce(function (a, x) { return a + x.owed; }, 0);
        var owing = rows.filter(function (x) { return x.owed > 0; });
        var sorted = owing.slice().sort(function (a, b) { return b.owed - a.owed || (a.id < b.id ? -1 : 1); });
        return {
            face: owing.length ? 'ok' : 'clean',
            rows: sorted,
            total: r4(total),
            worst: sorted.length ? sorted[0] : null,
            stats: { n: rows.length, owing: owing.length, clean: rows.length - owing.length, threshold: num(o.threshold, 0) }
        };
    }

    /* ---------------- B2 视角漂移 ---------------- */

    /**
     * perspectiveDrift(event) -> { face, views, drift, worstPair, stats }
     *   event: { id, views: [{ by, text, facts?: {k:v} }] }
     *   两个视角之间：facts 逐键比对（值不一致 = 1 处分歧），text 用字面 token 集合算 Jaccard 差。
     *   drift 取所有视角对的最大分歧度（0 完全一致 / 1 完全不一致）。
     */
    function perspectiveDrift(event) {
        var e = isObj(event) ? event : {};
        var views = asList(e.views).filter(isObj);
        if (!isObj(event)) return { face: 'absent', views: [], drift: null, worstPair: null, stats: null };
        if (views.length < 2) return { face: 'empty', views: views.map(viewRow), drift: null, worstPair: null, stats: { n: views.length, pairs: 0 } };
        var pairs = [];
        for (var i = 0; i < views.length; i += 1) {
            for (var j = i + 1; j < views.length; j += 1) {
                pairs.push(pairDrift(views[i], views[j]));
            }
        }
        var worst = pairs.reduce(function (a, b) { return b.drift > a.drift ? b : a; }, pairs[0]);
        var avg = pairs.reduce(function (a, b) { return a + b.drift; }, 0) / pairs.length;
        return {
            face: 'ok', views: views.map(viewRow), drift: r4(worst.drift), worstPair: worst,
            stats: { n: views.length, pairs: pairs.length, avg: r4(avg) }
        };
    }

    function viewRow(v) { return { by: asText(isObj(v) ? v.by : v), keys: Object.keys(isObj(v) && isObj(v.facts) ? v.facts : {}).length }; }

    function pairDrift(a, b) {
        var fa = isObj(a.facts) ? a.facts : {};
        var fb = isObj(b.facts) ? b.facts : {};
        var keys = {};
        Object.keys(fa).forEach(function (k) { keys[k] = 1; });
        Object.keys(fb).forEach(function (k) { keys[k] = 1; });
        var names = Object.keys(keys);
        var mismatched = names.filter(function (k) { return asText(fa[k]) !== asText(fb[k]); });
        var factDrift = names.length ? mismatched.length / names.length : 0;
        var ta = tokens(asText(a.text)), tb = tokens(asText(b.text));
        var textDrift = ta.size || tb.size ? jaccardDistance(ta, tb) : 0;
        /* facts 有值就以 facts 为主（更硬），没有就看文本差 —— 两者不混成一个不可解释的数。 */
        var drift = names.length ? factDrift : textDrift;
        return { a: asText(a.by), b: asText(b.by), drift: r4(drift), factDrift: r4(factDrift), textDrift: r4(textDrift), mismatched: mismatched };
    }

    function tokens(s) {
        var out = new Set();
        String(s || '').toLowerCase().split(/[^a-z0-9\u4e00-\u9fff]+/).forEach(function (t) { if (t) out.add(t); });
        return out;
    }

    function jaccardDistance(a, b) {
        var inter = 0;
        a.forEach(function (x) { if (b.has(x)) inter += 1; });
        var uni = new Set();
        a.forEach(function (x) { uni.add(x); });
        b.forEach(function (x) { uni.add(x); });
        if (!uni.size) return 0;
        return 1 - inter / uni.size;
    }

    /* ---------------- B3 沉默缺口 ---------------- */

    /**
     * silenceGap(rounds, opts) -> { face, gaps, longest, stats }
     *   rounds: [{ at, present? }]，at 是轮次号/时间戳（数字或可转数字的字符串）。
     *   opts.expectEvery 默认 1：相邻两条之间的空档超过它就算缺口。
     *   opts.actors: 在场者列表；若某轮标注了 present 但为空数组，也记缺口（人在但一句话没说）。
     */
    function silenceGap(rounds, opts) {
        var o = isObj(opts) ? opts : {};
        var every = Math.max(1, Math.floor(num(o.expectEvery, 1)));
        var list = asList(rounds).filter(function (x) { return isObj(x) || typeof x === 'number' || typeof x === 'string'; });
        if (!list.length) return absentOrEmpty(rounds, { gaps: [], longest: null, stats: null });
        var marks = list.map(function (x, i) {
            return { at: typeof x === 'object' ? num(x.at !== undefined ? x.at : x.round, i + 1) : num(x, i + 1), idx: i, silent: isObj(x) && Array.isArray(x.present) && x.present.length === 0 };
        }).filter(function (m) { return isFinite(m.at); });
        if (!marks.length) return { face: 'absent', gaps: [], longest: null, stats: null };
        var gaps = [];
        for (var i = 1; i < marks.length; i += 1) {
            var d = marks[i].at - marks[i - 1].at;
            if (d > every + 1) gaps.push({ from: marks[i - 1].at, to: marks[i].at, missing: d - 1 });
        }
        var silentRounds = marks.filter(function (m) { return m.silent; }).length;
        var longest = gaps.reduce(function (a, b) { return b.missing > (a ? a.missing : -1) ? b : a; }, null);
        return {
            face: (gaps.length || silentRounds) ? 'ok' : 'clean',
            gaps: gaps, longest: longest,
            stats: { n: marks.length, gapCount: gaps.length, missingTotal: gaps.reduce(function (a, b) { return a + b.missing; }, 0), silentRounds: silentRounds, expectEvery: every }
        };
    }

    /* ---------------- B4 钩子密度 ---------------- */

    /**
     * hookDensity(items, opts) -> { face, per1000, hooks, stats }
     *   items: [{ id, text, resolved? }]。未解钩子 = 有 text 且 resolved !== true。
     *   per1000 = 未解钩子数 / 总字数 * 1000；字数口径是**明字符数**（不估 token）。
     */
    function hookDensity(items, opts) {
        var o = isObj(opts) ? opts : {};
        var list = asList(items).filter(isObj);
        if (!list.length) return absentOrEmpty(items, { per1000: null, hooks: [], stats: null });
        var chars = 0, open = 0, resolved = 0;
        var hooks = [];
        list.forEach(function (x) {
            var t = textOf(x);
            chars += t.length;
            if (x.resolved === true) { resolved += 1; return; }
            open += 1;
            hooks.push({ id: idOf(x), chars: t.length, text: t.slice(0, 40) });
        });
        var per1000 = chars > 0 ? r4((open / chars) * 1000) : null;
        var warnAt = num(o.warnAt, 8);
        return {
            face: chars > 0 ? 'ok' : 'empty',
            per1000: per1000, hooks: hooks,
            overBudget: per1000 === null ? null : per1000 > warnAt,
            stats: { n: list.length, open: open, resolved: resolved, chars: chars, warnAt: warnAt }
        };
    }

    /* ---------------- B5 锚点稳定性 ---------------- */

    /**
     * anchorStability(history) -> { face, rows, unstable, stats }
     *   history: { <factKey>: [{ at, value }, ...] }
     *   一个事实在多版里被改过几次；改动次数 > 0 就是「不稳」，改得越多越不稳。
     */
    function anchorStability(history) {
        if (!isObj(history)) return { face: 'absent', rows: [], unstable: [], stats: null };
        var keys = Object.keys(history);
        if (!keys.length) return { face: 'empty', rows: [], unstable: [], stats: null };
        var rows = keys.map(function (k) {
            var vers = asList(history[k]).filter(function (v) { return isObj(v) || typeof v === 'string' || typeof v === 'number'; });
            var changes = 0;
            for (var i = 1; i < vers.length; i += 1) {
                var a = isObj(vers[i - 1]) ? vers[i - 1].value : vers[i - 1];
                var b = isObj(vers[i]) ? vers[i].value : vers[i];
                if (asText(a) !== asText(b)) changes += 1;
            }
            return { key: k, versions: vers.length, changes: changes, stable: changes === 0 };
        });
        var unstable = rows.filter(function (x) { return !x.stable; }).sort(function (a, b) { return b.changes - a.changes || (a.key < b.key ? -1 : 1); });
        return {
            face: unstable.length ? 'ok' : 'clean', rows: rows, unstable: unstable,
            stats: { facts: rows.length, unstableCount: unstable.length, totalChanges: rows.reduce(function (a, x) { return a + x.changes; }, 0) }
        };
    }

    /* ---------------- B6 时序自洽 ---------------- */

    /**
     * temporalCoherence(events, opts) -> { face, inversions, windows, stats }
     *   events: [{ id, at, causeAt?, span? }]
     *   · 逆序：按 at 排序后，某条的 causeAt 晚于自身 at（因果倒置）；
     *   · 超窗：span 超过 opts.maxSpan（默认 365 天）记一条。
     */
    function temporalCoherence(events, opts) {
        var o = isObj(opts) ? opts : {};
        var maxSpan = num(o.maxSpan, 365);
        var list = asList(events).filter(isObj);
        if (!list.length) return absentOrEmpty(events, { inversions: [], windows: [], stats: null });
        var rows = list.map(function (x) {
            return { id: idOf(x), at: num(x.at, NaN), causeAt: x.causeAt === undefined ? NaN : num(x.causeAt, NaN), span: x.span === undefined ? 0 : num(x.span, 0) };
        }).filter(function (x) { return isFinite(x.at); });
        if (!rows.length) return { face: 'absent', inversions: [], windows: [], stats: null };
        var inversions = rows.filter(function (x) { return isFinite(x.causeAt) && x.causeAt > x.at; })
            .map(function (x) { return { id: x.id, at: x.at, causeAt: x.causeAt, late: r4(x.causeAt - x.at) }; });
        var windows = rows.filter(function (x) { return x.span > maxSpan })
            .map(function (x) { return { id: x.id, span: x.span, over: r4(x.span - maxSpan) }; });
        return {
            face: (inversions.length || windows.length) ? 'ok' : 'clean',
            inversions: inversions, windows: windows,
            stats: { n: rows.length, inversionCount: inversions.length, windowCount: windows.length, maxSpan: maxSpan }
        };
    }

    /* ---------------- B7 注意力预算 ---------------- */

    /**
     * attentionBudget(candidates, opts) -> { face, kept, dropped, used, stats }
     *   candidates: [{ id, priority?, tokens? }]
     *   opts.budget（默认 1200），按 priority 降序、同优先级按 id 升序（确定性）；
     *   超预算的进 dropped 并写明「为什么被砍」，**不静默丢**。
     */
    function attentionBudget(candidates, opts) {
        var o = isObj(opts) ? opts : {};
        var budget = num(o.budget, 1200);
        var list = asList(candidates).filter(isObj);
        if (!list.length) return absentOrEmpty(candidates, { kept: [], dropped: [], used: 0, stats: null });
        var rows = list.map(function (x) {
            return { id: idOf(x), priority: num(x.priority, 0), tokens: Math.max(0, num(x.tokens, 0)) };
        }).sort(function (a, b) { return b.priority - a.priority || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)); });
        var kept = [], dropped = [], used = 0;
        rows.forEach(function (x) {
            if (used + x.tokens <= budget) { kept.push(x); used += x.tokens; return; }
            dropped.push({ id: x.id, tokens: x.tokens, why: x.tokens > budget ? 'single-over-budget' : 'budget-exhausted' });
        });
        return {
            face: 'ok', kept: kept, dropped: dropped, used: r4(used),
            stats: { n: rows.length, keptCount: kept.length, droppedCount: dropped.length, budget: budget, utilization: budget > 0 ? r4(used / budget) : null }
        };
    }

    /* ---------------- B8 叙事半衰期 ---------------- */

    /**
     * narrativeHalfLife(items, opts) -> { face, rows, dueNow, stats }
     *   items: [{ id, weight?, ageDays?, reviewedAtDays? }]
     *   半衰期 = base / max(weight, eps)：权重越高越久才会淡（好记忆更耐久）。
     *   剩余 = 半衰期 - 距上次复习的天数；<=0 即「该复习了」。
     */
    function narrativeHalfLife(items, opts) {
        var o = isObj(opts) ? opts : {};
        var base = num(o.baseDays, 30);
        var list = asList(items).filter(isObj);
        if (!list.length) return absentOrEmpty(items, { rows: [], dueNow: [], stats: null });
        var rows = list.map(function (x) {
            var w = Math.max(num(x.weight, 1), 0.0001);
            var hl = r4(base / w);
            var age = Math.max(0, num(x.reviewedAtDays !== undefined ? x.reviewedAtDays : x.ageDays, 0));
            return { id: idOf(x), weight: r4(w), halfLifeDays: hl, ageDays: r4(age), remaining: r4(hl - age), due: hl - age <= 0 };
        });
        var dueNow = rows.filter(function (x) { return x.due; }).sort(function (a, b) { return a.remaining - b.remaining || (a.id < b.id ? -1 : 1); });
        return {
            face: 'ok', rows: rows, dueNow: dueNow,
            stats: { n: rows.length, dueCount: dueNow.length, baseDays: base }
        };
    }

    /* ---------------- 共用 ---------------- */

    /** 没给输入 -> absent；给了但空 -> empty。两者不同形是这个仓反复治的老账。 */
    function absentOrEmpty(input, emptyShape) {
        if (input === null || input === undefined) return Object.assign({ face: 'absent' }, emptyShape);
        if (Array.isArray(input) || isObj(input)) return Object.assign({ face: 'empty' }, emptyShape);
        return Object.assign({ face: 'absent' }, emptyShape);
    }

    function echoEnginesSelfCheck() {
        var bad = [];
        /* B1 */
        var d1 = echoDebt([{ id: 'a', text: '说过', weight: 2 }, { id: 'b', text: '提过', echoes: 3 }]);
        if (d1.face !== 'ok' || d1.total !== 2) bad.push('B1 回响债额度不符：' + JSON.stringify(d1.total));
        if (d1.rows.length !== 1 || d1.rows[0].id !== 'a') bad.push('B1 已回响的条目不应计债');
        if (echoDebt([{ id: 'b', echoes: 1 }]).face !== 'clean') bad.push('B1 全部回响过应判 clean');
        if (echoDebt(null).face !== 'absent') bad.push('B1 无入参应判 absent');
        if (echoDebt([]).face !== 'empty') bad.push('B1 空数组应判 empty');
        /* B2 */
        var p1 = perspectiveDrift({ views: [{ by: 'A', facts: { time: '夜', who: '甲' } }, { by: 'B', facts: { time: '夜', who: '乙' } }] });
        if (p1.face !== 'ok' || p1.drift !== 0.5) bad.push('B2 分歧度应为 0.5，实际 ' + p1.drift);
        if (perspectiveDrift({ views: [{ by: 'A' }] }).face !== 'empty') bad.push('B2 单视角应判 empty');
        if (perspectiveDrift(null).face !== 'absent') bad.push('B2 无事件应判 absent');
        /* B3 */
        var g1 = silenceGap([{ at: 1 }, { at: 2 }, { at: 6 }]);
        if (g1.face !== 'ok' || g1.gaps.length !== 1 || g1.longest.missing !== 3) bad.push('B3 缺口计算不符：' + JSON.stringify(g1.longest));
        if (silenceGap([{ at: 1 }, { at: 2 }]).face !== 'clean') bad.push('B3 连续无缺口应判 clean');
        if (silenceGap([{ at: 1, present: [] }, { at: 2 }]).stats.silentRounds !== 1) bad.push('B3 在场却静默应计数');
        /* B4 */
        var h1 = hookDensity([{ id: 'a', text: '一二三四五六七八九十' }, { id: 'b', text: '已解', resolved: true }]);
        /* 字数口径是全部条目明字符数（含已解决的），故 1/12*1000 = 83.3333 */
        if (h1.face !== 'ok' || h1.per1000 !== 83.3333) bad.push('B4 密度应为 83.3333/千字，实际 ' + h1.per1000);
        if (hookDensity([]).face !== 'empty') bad.push('B4 空应判 empty');
        /* B5 */
        var s1 = anchorStability({ k1: [{ value: 'x' }, { value: 'x' }], k2: [{ value: 'x' }, { value: 'y' }] });
        if (s1.face !== 'ok' || s1.unstable.length !== 1 || s1.unstable[0].key !== 'k2') bad.push('B5 不稳定事实识别不符');
        if (anchorStability({}).face !== 'empty') bad.push('B5 空账应判 empty');
        if (anchorStability(null).face !== 'absent') bad.push('B5 无账应判 absent');
        /* B6 */
        var t1 = temporalCoherence([{ id: 'a', at: 10, causeAt: 20 }, { id: 'b', at: 30, causeAt: 5, span: 400 }]);
        if (t1.inversions.length !== 1 || t1.windows.length !== 1) bad.push('B6 逆序/超窗计算不符');
        if (temporalCoherence([{ id: 'a', at: 10, causeAt: 5 }]).face !== 'clean') bad.push('B6 无问题应判 clean');
        /* B7 */
        var b1 = attentionBudget([{ id: 'x', priority: 2, tokens: 100 }, { id: 'y', priority: 1, tokens: 100 }, { id: 'z', priority: 0, tokens: 100 }], { budget: 250 });
        if (b1.kept.length !== 2 || b1.dropped.length !== 1) bad.push('B7 预算分配不符');
        if (b1.dropped[0].why !== 'budget-exhausted') bad.push('B7 被砍原因必须写清');
        var b2 = attentionBudget([{ id: 'x', tokens: 5000 }], { budget: 1000 });
        if (b2.dropped[0].why !== 'single-over-budget') bad.push('B7 单条超预算应另记原因');
        /* B8 */
        var n1 = narrativeHalfLife([{ id: 'a', weight: 1, ageDays: 31 }, { id: 'b', weight: 2, ageDays: 10 }], { baseDays: 30 });
        if (n1.dueNow.length !== 1 || n1.dueNow[0].id !== 'a') bad.push('B8 到期判定不符');
        if (n1.rows[1].halfLifeDays !== 15) bad.push('B8 权重 2 的半衰期应为 15，实际 ' + n1.rows[1].halfLifeDays);
        if (narrativeHalfLife([]).face !== 'empty') bad.push('B8 空应判 empty');
        return { ok: bad.length === 0, bad: bad };
    }

    return {
        VERSION: VERSION,
        echoDebt: echoDebt,
        perspectiveDrift: perspectiveDrift,
        silenceGap: silenceGap,
        hookDensity: hookDensity,
        anchorStability: anchorStability,
        temporalCoherence: temporalCoherence,
        attentionBudget: attentionBudget,
        narrativeHalfLife: narrativeHalfLife,
        echoEnginesSelfCheck: echoEnginesSelfCheck
    };
});
