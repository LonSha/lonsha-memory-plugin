/* ============================================================
 * recall-gold-bench.js - [L28-A1/A2/A15/A16] 召回金标评测台
 * ------------------------------------------------------------
 * 【为何要有它 / 同类对表后的真缺口】
 *   同类 15 个项目（Memory Wizard / ST-BME / 柏宝书 / HCDiary ...）都在 README 里写
 *   「更准」「记得更牢」，**没有一家给出可复现的评测口径**。本仓自己的
 *   recall-kernel-v3 有三路 RRF 与逐路报账，却也没有金标集：改一次 k1/b 参数、
 *   换一次分词，凭的是手感。手感不是证据。
 *
 * 【本模块只做四件纯函数事】
 *   1. run(cases, deps)          -> 跑金标集，出逐案读数与总体指标；
 *   2. attribute(case, result)   -> 未命中时**归因到具体一路**，不给「表现不佳」这种空话；
 *   3. explain(result)           -> 逐路贡献表（in/merged/skipped + 该路独有命中）；
 *   4. compare(a, b, cases)      -> 参数 A/B：逐指标 delta + 胜者，语料不同则判 incomparable。
 *
 * 【三条纪律】
 *   · 指标缺输入时记 null，**不记 0**：0 分与「没量」是两件事，混同后调参等于瞎调；
 *   · 归因只报**能证实的**（这一路是否把该条排进前 k、是否根本没捞到），
 *     不猜「大概是分词问题」；
 *   · 不内建第二份召回算法：recall 一律由调用方注入（默认取 window.LonShaRecallKernel）。
 *
 * 【形态】UMD/IIFE，与仓里既有模块同构。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaRecallGoldBench = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaRecallGoldBench = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    var VERSION = '1.0.0';

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function asList(v) { return Array.isArray(v) ? v : []; }
    function asText(v) { return v === null || v === undefined ? '' : String(v); }
    function idOf(x) { return asText(isObj(x) ? x.id : x); }

    /** 默认取宿主已装的召回内核（缺席返回 null，由调用方判 absent，不静默造一个）。 */
    function defaultKernel() {
        if (typeof globalThis !== 'undefined' && globalThis.LonShaRecallKernel) return globalThis.LonShaRecallKernel;
        if (typeof window !== 'undefined' && window.LonShaRecallKernel) return window.LonShaRecallKernel;
        return null;
    }

    /* ---------------- 指标 ---------------- */

    /** 命中集与金标集的 P/R/F1；金标为空时三者全 null（不是 0）。 */
    function prf(hitIds, goldIds) {
        var hit = asList(hitIds), gold = asList(goldIds);
        if (!gold.length) return { precision: null, recall: null, f1: null, hit: hit.length, gold: 0 };
        var g = {};
        gold.forEach(function (x) { g[idOf(x)] = 1; });
        var tp = hit.filter(function (x) { return g[idOf(x)] === 1; }).length;
        var p = hit.length ? tp / hit.length : 0;
        var r = tp / gold.length;
        var f = (p + r) > 0 ? (2 * p * r) / (p + r) : 0;
        return { precision: round(p), recall: round(r), f1: round(f), hit: hit.length, gold: gold.length, tp: tp };
    }

    /** MRR：第一条命中的倒数排名；一条都没命中记 0（这里 0 是真读数，不是缺量）。 */
    function mrr(rankedIds, goldIds) {
        var ranked = asList(rankedIds), gold = asList(goldIds);
        if (!gold.length) return null;
        var g = {};
        gold.forEach(function (x) { g[idOf(x)] = 1; });
        for (var i = 0; i < ranked.length; i += 1) {
            if (g[idOf(ranked[i])] === 1) return round(1 / (i + 1));
        }
        return 0;
    }

    /** nDCG@k：相关度只取二值（金标内=1），idcg 用金标条数与 k 的较小者。 */
    function ndcg(rankedIds, goldIds, k) {
        var ranked = asList(rankedIds).slice(0, k > 0 ? k : 10);
        var gold = asList(goldIds);
        if (!gold.length) return null;
        var g = {};
        gold.forEach(function (x) { g[idOf(x)] = 1; });
        var dcg = 0;
        for (var i = 0; i < ranked.length; i += 1) {
            if (g[idOf(ranked[i])] === 1) dcg += 1 / (Math.log(i + 2) / Math.log(2));
        }
        var ideal = Math.min(gold.length, ranked.length || 10);
        var idcg = 0;
        for (var j = 0; j < ideal; j += 1) idcg += 1 / (Math.log(j + 2) / Math.log(2));
        if (!idcg) return null;
        return round(dcg / idcg);
    }

    function round(v) { return Math.round(v * 10000) / 10000; }

    /* ---------------- 逐案跑 ---------------- */

    /**
     * 单案：case = { id, query, docs, expect:[id], forbid:[id], k }
     *   expect 空 = 这条案子只查「不该捞到」，P/R 记 null。
     */
    function runCase(c, deps) {
        var d = isObj(deps) ? deps : {};
        var kernel = d.kernel || defaultKernel();
        var cs = isObj(c) ? c : {};
        var base = { caseId: asText(cs.id), query: asText(cs.query), face: 'ok' };
        if (!kernel || typeof kernel.recall !== 'function') {
            base.face = 'absent';
            base.reason = 'recall-kernel-absent';
            return base;
        }
        var docs = asList(cs.docs);
        if (!docs.length) { base.face = 'empty'; base.reason = 'no-docs'; return base; }
        var k = Number(cs.k) > 0 ? Number(cs.k) : 5;
        var out;
        try { out = kernel.recall({ docs: docs, query: cs.query, routes: cs.routes, embeddings: cs.embeddings }); }
        catch (e) { base.face = 'error'; base.reason = 'recall-threw:' + asText((e && e.message) || e); return base; }
        var results = asList(out && out.results);
        var ranked = results.map(function (r) { return idOf(r); });
        var top = ranked.slice(0, k);
        var expect = asList(cs.expect).map(idOf);
        var forbid = asList(cs.forbid).map(idOf);
        var hitGold = top.filter(function (x) { return expect.indexOf(x) >= 0; });
        var leaked = top.filter(function (x) { return forbid.indexOf(x) >= 0; });
        return {
            caseId: base.caseId, query: base.query, face: 'ok',
            k: k,
            ranked: ranked,
            top: top,
            metrics: {
                prf: prf(top, expect),
                mrr: mrr(ranked, expect),
                ndcg: ndcg(ranked, expect, k),
                leaked: leaked.length,
                expectCount: expect.length,
                /* 金标与禁项 id 一并带回：attribute(target) 是单参调用，
                   少这两个字段时归因不知道该对谁归因，只能报「表现不佳」——
                   正是本模块要消灭的空话。 */
                expectIds: expect,
                forbidIds: forbid
            },
            routes: isObj(out && out.routes) ? out.routes : null,
            results: results
        };
    }

    /**
     * run(cases, deps) -> { face, cases:[...], summary }
     *   汇总只平均**有读数**的项：某案 expect 为空时它的 P/R 是 null，不许按 0 拉低均值。
     */
    function run(cases, deps) {
        var list = asList(cases);
        if (!list.length) return { face: 'empty', cases: [], summary: { n: 0, precision: null, recall: null, mrr: null, ndcg: null, leakRate: null } };
        var out = list.map(function (c) { return runCase(c, deps); });
        var ok = out.filter(function (x) { return x.face === 'ok'; });
        if (!ok.length) return { face: out[0].face === 'ok' ? 'empty' : out[0].face, cases: out, summary: { n: 0, precision: null, recall: null, mrr: null, ndcg: null, leakRate: null } };
        return {
            face: 'ok',
            cases: out,
            summary: {
                n: ok.length,
                precision: avg(ok.map(function (x) { return x.metrics.prf.precision; })),
                recall: avg(ok.map(function (x) { return x.metrics.prf.recall; })),
                f1: avg(ok.map(function (x) { return x.metrics.prf.f1; })),
                mrr: avg(ok.map(function (x) { return x.metrics.mrr; })),
                ndcg: avg(ok.map(function (x) { return x.metrics.ndcg; })),
                leakRate: avg(ok.map(function (x) { return x.metrics.leaked > 0 ? 1 : 0; })),
                forbidCases: ok.filter(function (x) { return x.metrics.leaked > 0; }).length
            }
        };
    }

    /** 只平均非 null 项；全 null 时返回 null（不返回 0）。 */
    function avg(arr) {
        var v = asList(arr).filter(function (x) { return x !== null && x !== undefined && isFinite(Number(x)); }).map(Number);
        if (!v.length) return null;
        return round(v.reduce(function (a, b) { return a + b; }, 0) / v.length);
    }

    /* ---------------- 归因（A2） ---------------- */

    /**
     * attribute(caseResult) -> { face, reasons:[...], byRoute:[...] }
     *   只报可证实的四类原因：
     *     missed-by-all   所有路都没把该条排进前 k（词/片段/向量全没接上）；
     *     ranked-low      至少一路捞到了，但融合后掉出前 k（融合权重问题，不是分词）；
     *     route-absent    该路本轮 absent（宿主没给 embedding 等）；
     *     leaked-forbid   不该捞到的却进了前 k。
     */
    function attribute(caseResult, goldIds) {
        var r = isObj(caseResult) ? caseResult : {};
        if (r.face !== 'ok') return { face: r.face || 'absent', reasons: [{ kind: 'no-run', detail: asText(r.reason) }], byRoute: [] };
        var expect = asList(goldIds === undefined && r.metrics ? r.metrics.expectIds : goldIds).map(idOf);
        var reasons = [];
        var byRoute = [];
        /* route-absent 只作旁注，不算「这次没答对」的原因：
         *   宿主没给 embedding 是环境事实，与「金标条没被捞到」不是一件事。
         *   把它混进 reasons 会让「全命中」被判成有问题 —— 正是本仓反复治的同形病。 */
        var notes = [];
        var routes = isObj(r.routes) ? r.routes : {};
        Object.keys(routes).forEach(function (name) {
            var rt = isObj(routes[name]) ? routes[name] : {};
            byRoute.push({ route: name, face: asText(rt.face), in: Number(rt.in) || 0, merged: Number(rt.merged) || 0, skipped: Number(rt.skipped) || 0 });
            if (asText(rt.face) === 'absent') notes.push({ kind: 'route-absent', route: name, detail: asText(rt.reason) || 'host-provides-no-input' });
        });
        if (r.metrics && r.metrics.leaked > 0) {
            reasons.push({ kind: 'leaked-forbid', detail: '前 ' + r.k + ' 里出现了禁止项 ' + r.metrics.leaked + ' 条' });
        }
        var ranked = asList(r.ranked);
        var top = asList(r.top);
        expect.forEach(function (gid) {
            if (top.indexOf(gid) >= 0) return;
            var at = ranked.indexOf(gid);
            if (at < 0) reasons.push({ kind: 'missed-by-all', id: gid, detail: '三路融合后完全没有这条' });
            else reasons.push({ kind: 'ranked-low', id: gid, at: at + 1, detail: '融合后排第 ' + (at + 1) + '，掉出前 ' + r.k });
        });
        return { face: reasons.length ? 'ok' : 'clean', reasons: reasons, notes: notes, byRoute: byRoute };
    }

    /* ---------------- 逐路解释（A15） ---------------- */

    /**
     * explain(caseResult) -> { face, routes:[{route, face, in, merged, skipped, share}], notes }
     *   share = 该路 merged / 三路 merged 之和；全 0 时 null。
     */
    function explain(caseResult) {
        var r = isObj(caseResult) ? caseResult : {};
        if (r.face !== 'ok') return { face: r.face || 'absent', routes: [], notes: [asText(r.reason)] };
        var routes = isObj(r.routes) ? r.routes : {};
        var names = Object.keys(routes);
        var total = 0;
        names.forEach(function (n) { total += Number(routes[n] && routes[n].merged) || 0; });
        var out = names.map(function (n) {
            var rt = isObj(routes[n]) ? routes[n] : {};
            var merged = Number(rt.merged) || 0;
            return {
                route: n, face: asText(rt.face), in: Number(rt.in) || 0, merged: merged,
                skipped: Number(rt.skipped) || 0, share: total > 0 ? round(merged / total) : null
            };
        });
        var notes = [];
        var absent = out.filter(function (x) { return x.face === 'absent'; });
        if (absent.length) notes.push('absent 的路：' + absent.map(function (x) { return x.route; }).join(',') + '（宿主没给输入，不是它捞不到）');
        var disabled = out.filter(function (x) { return x.face === 'disabled'; });
        if (disabled.length) notes.push('被关掉的路：' + disabled.map(function (x) { return x.route; }).join(','));
        return { face: 'ok', routes: out, notes: notes };
    }

    /* ---------------- 参数 A/B（A16） ---------------- */

    /**
     * compare(a, b, cases, deps) -> { face, metrics:[{name, a, b, delta, winner}], verdict }
     *   a/b 是两套参数对象（如 { routes:{vector:false} } 或 { k:3 }），逐案注入。
     *   语料不一致（同一 caseId 的 docs 长度不同）判 incomparable —— 不同语料比指标没有意义。
     */
    function compare(a, b, cases, deps) {
        var A = isObj(a) ? a : {};
        var B = isObj(b) ? b : {};
        var list = asList(cases);
        if (!list.length) return { face: 'empty', metrics: [], verdict: 'no-cases' };
        // 两侧只能调参数。拒绝传入替代语料，不能悄悄忽略后报出胜负。
        var seen = new Set();
        var sameCorpus = [A, B].every(function (opts) {
            return !['cases', 'docs', 'id', 'query', 'expect', 'forbid'].some(function (key) {
                return Object.prototype.hasOwnProperty.call(opts, key);
            });
        }) && list.every(function (c) {
            if (!isObj(c)) return false;
            var id = asText(c.id);
            if (!id) return true;
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
        });
        if (!sameCorpus) return { face: 'error', metrics: [], verdict: 'incomparable' };
        var ra = run(list.map(function (c) { return withOpts(c, A); }), deps);
        var rb = run(list.map(function (c) { return withOpts(c, B); }), deps);
        if (ra.face !== 'ok' || rb.face !== 'ok') {
            var faces = [ra.face, rb.face];
            var face = faces.includes('error') ? 'error' : (faces.includes('absent') ? 'absent' : 'empty');
            return { face: face, metrics: [], verdict: 'run-failed' };
        }
        if (ra.cases.some(function (row, i) { return row.face !== 'ok' || rb.cases[i].face !== 'ok'; })) {
            return { face: 'error', metrics: [], verdict: 'incomparable' };
        }
        var names = ['precision', 'recall', 'f1', 'mrr', 'ndcg', 'leakRate'];
        var metrics = names.map(function (n) {
            var va = ra.summary[n], vb = rb.summary[n];
            var delta = (va === null || vb === null) ? null : round(vb - va);
            var winner = delta === null ? 'unmeasured' : (delta > 0 ? 'b' : (delta < 0 ? 'a' : 'tie'));
            /* leakRate 越小越好：胜者要反过来。 */
            if (n === 'leakRate' && delta !== null) winner = delta > 0 ? 'a' : (delta < 0 ? 'b' : 'tie');
            return { name: n, a: va, b: vb, delta: delta, winner: winner };
        });
        var wins = { a: 0, b: 0, tie: 0, unmeasured: 0 };
        metrics.forEach(function (m) { wins[m.winner] += 1; });
        return { face: 'ok', metrics: metrics, wins: wins, verdict: wins.b > wins.a ? 'b-better' : (wins.a > wins.b ? 'a-better' : 'no-difference') };
    }

    /** 把参数叠到单案上（不改原对象）。 */
    function withOpts(c, o) {
        var base = isObj(c) ? c : {};
        var out = {};
        Object.keys(base).forEach(function (k) { out[k] = base[k]; });
        if (o.k) out.k = o.k;
        if (isObj(o.routes)) out.routes = o.routes;
        if (o.embeddings !== undefined) out.embeddings = o.embeddings;
        return out;
    }

    /** 自检：指标在已知答案上的行为必须与手算一致（判据用它做正控制）。 */
    /**
     * goldBenchSelfCheck(deps) -> { ok, bad, skipped }
     *   指标面永远自检；召回动作面需要内核，内核缺席时记 skipped（
     *   而不是判红 —— 「没装内核」与「算错了」是两件事，混同会让人去改错的代码）。
     */
    function goldBenchSelfCheck(deps) {
        var bad = [];
        var skipped = [];
        var p = prf(['a', 'b'], ['a']);
        if (p.precision !== 0.5 || p.recall !== 1) bad.push('prf 手算不符');
        if (prf([], []).precision !== null) bad.push('空金标必须记 null');
        if (mrr(['x', 'a'], ['a']) !== 0.5) bad.push('mrr 手算不符');
        if (ndcg(['a'], ['a'], 5) !== 1) bad.push('ndcg 完美命中应为 1');
        if (ndcg([], ['a'], 5) !== 0) bad.push('ndcg 零命中应为 0');
        var kernel = (isObj(deps) && deps.kernel) || defaultKernel();
        if (!kernel || typeof kernel.recall !== 'function') {
            skipped.push('no-kernel');
            return { ok: bad.length === 0, bad: bad, skipped: skipped };
        }
        var d = isObj(deps) ? deps : { kernel: kernel };
        if (!d.kernel) d.kernel = kernel;
        var r = runCase({ id: 'c1', query: '阿明', docs: [{ id: 'a', text: '阿明来了' }, { id: 'b', text: '天气' }], expect: ['a'], k: 1 }, d);
        if (r.face !== 'ok' || r.top[0] !== 'a') bad.push('单案命中不符');
        var at = attribute(r, ['a']);
        if (at.face !== 'clean') bad.push('全命中应判 clean');
        var at2 = attribute(r, ['zzz']);
        if (!at2.reasons.some(function (x) { return x.kind === 'missed-by-all'; })) bad.push('缺 missed-by-all 归因');
        var ex = explain(r);
        if (ex.face !== 'ok' || !ex.routes.length) bad.push('逐路解释为空');
        var cmp = compare({ k: 1 }, { k: 5 }, [{ id: 'c1', query: '阿明', docs: [{ id: 'a', text: '阿明来了' }], expect: ['a'] }], d);
        if (cmp.face !== 'ok') bad.push('A/B 对比未跑通');
        return { ok: bad.length === 0, bad: bad, skipped: skipped };
    }

    return {
        VERSION: VERSION,
        prf: prf, mrr: mrr, ndcg: ndcg, avg: avg,
        runCase: runCase, run: run,
        attribute: attribute, explain: explain, compare: compare,
        goldBenchSelfCheck: goldBenchSelfCheck
    };
});
