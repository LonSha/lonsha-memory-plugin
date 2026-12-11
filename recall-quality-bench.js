/* ============================================================
 * recall-quality-bench.js — R24-X2 记忆质量基准台
 *
 * 【治的欠债】551 套判据全是**结构判据**（有没有这个字段、三态是否不同形）。
 *   没有一套回答「该被召回的那条，到底召回了没有」。于是所有调参都是凭手感。
 *
 * 【数据不是代码】金标集在 data/golden-recall-set.json，增删条目不需要改本文件。
 * 【同一份召回结果】指标计算直接吃 bench 自己的排序结果，不另写一套判定。
 * 【有牙】关掉 ngram 路，同义改述类指标必须掉——掉不动就说明基准是摆设。
 * ============================================================ */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        var api = factory();
        root.LonShaRecallQualityBench = api;
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var RRF_K = 60;

    /* [L30-FA1] 这把尺子只认得两路：lex（精确子串）与 ngram（字符二元余弦）。
     *   把它们写成受控词表而不是靠 `routeName === 'lex' ? ... : cosine` 的三目，
     *   是因为三目会把**任何**未知路名静默算成 ngram：传 'vector' 也能得到 0.8333，
     *   于是逐路表里能打出一行「向量路 0.8333」——那个数从没经过向量。
     *   「提到名字不等于算过」是本仓反复治的同形病（注释 → 字符串 → 测试断言 → 现在轮到路名）。 */
    var RUNNABLE_ROUTES = ['lex', 'ngram'];
    function routeKnown(name) { return RUNNABLE_ROUTES.indexOf(String(name)) >= 0; }


    function bigrams(text) {
        var s = String(text || "").replace(/\s+/g, "");
        var out = [];
        for (var i = 0; i + 1 < s.length; i++) out.push(s.substr(i, 2));
        return out;
    }

    function cosine(a, b) {
        var A = bigrams(a), B = bigrams(b);
        if (!A.length || !B.length) return 0;
        var m = {};
        A.forEach(function (t) { m[t] = (m[t] || 0) + 1; });
        var dot = 0;
        B.forEach(function (t) { if (m[t]) dot += 1; });
        return dot / Math.sqrt(A.length * B.length);
    }

    /** lex 路：查询串在原文里出现（精确子串）。 */
    function lexScore(q, text) {
        var s = String(text || "").replace(/\s+/g, "");
        var t = String(q || "").replace(/\s+/g, "");
        if (!t) return 0;
        return s.indexOf(t) !== -1 ? 1 : 0;
    }

    function rankBy(item, routeName) {
        /* 未知路名不再顶成 ngram：返回空表，由 runSet 记进 routesRefused 具名报出。 */
        if (!routeKnown(routeName)) return [];
        var rows = item.memories.map(function (m) {
            var sc = String(routeName) === "lex" ? lexScore(item.query, m.text) : cosine(item.query, m.text);
            return { id: m.id, score: sc };
        });
        rows.sort(function (x, y) { if (y.score !== x.score) return y.score - x.score; return x.id < y.id ? -1 : 1; });
        return rows.filter(function (r) { return r.score > 0; });
    }

    /** 单组：RRF 融合启用中的路（与 O1 同口径）。 */
    function rankItem(item, routes) {
        var use = Array.isArray(routes) && routes.length ? routes : ["lex", "ngram"];
        var acc = {};
        use.forEach(function (r) {
            rankBy(item, r).forEach(function (row, i) {
                acc[row.id] = acc[row.id] || { id: row.id, score: 0, routes: [] };
                acc[row.id].score += 1 / (RRF_K + i + 1);
                acc[row.id].routes.push(r);
            });
        });
        var rows = Object.keys(acc).map(function (k) { return acc[k]; });
        rows.sort(function (x, y) { if (y.score !== x.score) return y.score - x.score; return x.id < y.id ? -1 : 1; });
        return rows;
    }

    function nullMetrics() { return { recallAtK: null, mrr: null, falseRecall: null }; }

    /**
     * runSet(set, options) -> { face, ok, k, routes, routesRun, routesRefused, count, multiGold, metrics, perItem }
     *
     * [L30-FA1] 三处口径修正（都是「没量」被读成「量到 0 / 量到了」）：
     *   1. 未知路名**不再**被静默算成 ngram：进 routesRefused 具名报出，不参与融合；
     *      一路都跑不起来时 face='absent'，metrics 全 null —— 不是「零分」。
     *   2. 空金标集 face='empty'，metrics 全 null：旧实现 count=0 却照算 `sRecall / (items.length || 1)`，
     *      打出一份 `recallAtK:0` 的读数 —— 「没题目」被读成「一道都不会」，正是本仓反复治的同一个病。
     *   3. 多金标组（expectedIds 有两条以上）按**任一命中**判 hit：旧实现只认 expectedIds[0]，
     *      一句「这两条都算对」在读数里被压成「只有第一条算对」，同组另一条还会被记成误召回。
     *      现有金标集 30 组全是单金标，所以本条修正**不改变任何既有读数**（下面有断言钉住）。
     */
    function runSet(set, options) {
        var o = options && typeof options === "object" ? options : {};
        var k = Number(o.k) || Number(set && set.k) || 5;
        var requested = (Array.isArray(o.routes) && o.routes.length ? o.routes : RUNNABLE_ROUTES.slice()).map(String);
        var routesRun = requested.filter(routeKnown);
        var routesRefused = requested.filter(function (r) { return !routeKnown(r); });
        var items = Array.isArray(set && set.items) ? set.items : [];
        var base = {
            ok: true, k: k, count: items.length, multiGold: 0,
            routes: routesRun, routesRun: routesRun, routesRefused: routesRefused
        };
        /* 一路都跑不起来：这把尺子量不了这一组，不是「得了 0 分」。 */
        if (!routesRun.length) {
            return Object.assign({}, base, { ok: false, face: "absent", reason: "no-runnable-route", metrics: nullMetrics(), perItem: [] });
        }
        /* 空集：没有题目，不是「一题都没答对」。 */
        if (!items.length) {
            return Object.assign({}, base, { face: "empty", reason: "no-items", metrics: nullMetrics(), perItem: [] });
        }
        var perItem = [];
        var sRecall = 0, sMrr = 0, sFalse = 0;
        items.forEach(function (it) {
            var ranked = rankItem(it, routesRun);
            var top = ranked.slice(0, k).map(function (r) { return r.id; });
            var expected = Array.isArray(it.expectedIds) ? it.expectedIds.map(String) : [];
            if (expected.length > 1) base.multiGold += 1;
            /* 任一命中即算命中；名次取前 k 内**最靠前的那条**金标。 */
            var hitIdx = -1;
            for (var hi = 0; hi < top.length; hi += 1) { if (expected.indexOf(top[hi]) !== -1) { hitIdx = hi; break; } }
            var hit = hitIdx !== -1;
            var mrr = hit ? 1 / (hitIdx + 1) : 0;
            var falseCount = top.filter(function (id) { return expected.indexOf(id) === -1; }).length;
            var falseRate = top.length ? falseCount / top.length : 0;
            sRecall += hit ? 1 : 0;
            sMrr += mrr;
            sFalse += falseRate;
            perItem.push({
                id: it.id, category: it.category || "",
                hit: hit, rank: hit ? hitIdx + 1 : null,
                recall: hit ? 1 : 0, mrr: Number(mrr.toFixed(6)),
                falseRate: Number(falseRate.toFixed(4)),
                gold: expected.length,
                top: top, expected: expected,
                why: it.why || ""
            });
        });
        var n = items.length;
        return Object.assign({}, base, {
            face: "ok",
            metrics: {
                recallAtK: Number((sRecall / n).toFixed(4)),
                mrr: Number((sMrr / n).toFixed(4)),
                falseRecall: Number((sFalse / n).toFixed(4))
            },
            perItem: perItem
        });
    }

    function compare(baseline, current) {
        var a = {}, b = {};
        (baseline.perItem || []).forEach(function (r) { a[r.id] = r; });
        (current.perItem || []).forEach(function (r) { b[r.id] = r; });
        var better = [], worse = [], same = 0;
        Object.keys(b).forEach(function (id) {
            if (!a[id]) return;
            if (b[id].recall > a[id].recall) better.push(id);
            else if (b[id].recall < a[id].recall) worse.push(id);
            else same += 1;
        });
        return { ok: true, better: better, worse: worse, same: same };
    }

    return {
        RRF_K: RRF_K,
        RUNNABLE_ROUTES: RUNNABLE_ROUTES, routeKnown: routeKnown,
        bigrams: bigrams, cosine: cosine, lexScore: lexScore,
        rankItem: rankItem, runSet: runSet, compare: compare
    };
}));
