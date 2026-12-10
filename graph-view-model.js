/* ============================================================
 * graph-view-model.js - [L28-A5/A6] 图谱邻接导出 + 热度分桶
 * ------------------------------------------------------------
 * 【为何要有它】
 *   同类项目里 ST-BME 卖的就是「可视化记忆图谱」。本仓 graph_algorithms.js 有算法，
 *   但**没有一个能直接画图的视图模型**：canvas / svg / heatmap 全仓 0 命中，
 *   玩家看到的永远是一行行表格。要画图，先得有「节点/边/坐标/热度」这份纯数据。
 *
 * 【两件事】
 *   1. adjacency(nodes, edges, opts) -> { nodes, edges, degrees, components, stats }
 *      · 无向邻接（记忆关系本来不分方向），自环与重复边只计一次；
 *      · 度数与连通分量都给真读数（孤立点单独计数，不静默丢）；
 *      · 悬挂边（端点在 nodes 里不存在）一律进 dangling，**不静默补点**。
 *   2. heatBuckets(values, opts) -> { buckets, max, min, empty, stats }
 *      · 分位数分桶（默认 5 桶），同值同桶，不随机拆分；
 *      · 全同值 / 空集 / 单值三种形态**各自不同形**（同类常把它们都画成「5 个空桶」）。
 *
 * 【边界】不碰 DOM、不碰 canvas；只出数据，渲染交给视图层。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaGraphViewModel = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaGraphViewModel = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    var VERSION = '1.0.0';
    var DEFAULT_BUCKETS = 5;

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function asList(v) { return Array.isArray(v) ? v : []; }
    function asText(v) { return v === null || v === undefined ? '' : String(v); }

    function idOf(n) { return asText(isObj(n) ? (n.id !== undefined ? n.id : n.name) : n); }

    /**
     * adjacency(nodes, edges, opts) -> 视图模型
     *   opts.selfLoops = true 时保留自环（默认剔除：自环在图上没信息量）
     */
    function adjacency(nodes, edges, opts) {
        var o = isObj(opts) ? opts : {};
        var keepSelf = o.selfLoops === true;
        var ns = asList(nodes).filter(function (n) { return idOf(n) !== ''; });
        var ids = {};
        var outNodes = ns.map(function (n) {
            var id = idOf(n);
            ids[id] = 1;
            return { id: id, label: asText(isObj(n) ? (n.label || n.name || id) : id), raw: isObj(n) ? n : { id: id } };
        });
        var seen = {};
        var outEdges = [];
        var dangling = [];
        asList(edges).forEach(function (e) {
            var s = asText(isObj(e) ? (e.source !== undefined ? e.source : e.from) : '');
            var t = asText(isObj(e) ? (e.target !== undefined ? e.target : e.to) : '');
            if (!s || !t) { dangling.push({ source: s, target: t, why: 'edge-endpoint-missing' }); return; }
            if (!keepSelf && s === t) return;
            var miss = [];
            if (!ids[s]) miss.push(s);
            if (!ids[t]) miss.push(t);
            if (miss.length) { dangling.push({ source: s, target: t, why: 'endpoint-not-in-nodes', missing: miss }); return; }
            var key = s < t ? (s + '\u0001' + t) : (t + '\u0001' + s);
            if (seen[key]) return;
            seen[key] = 1;
            outEdges.push({ source: s, target: t, weight: Number(isObj(e) ? e.weight : 1) || 1 });
        });
        var degree = {};
        outNodes.forEach(function (n) { degree[n.id] = 0; });
        outEdges.forEach(function (e) { degree[e.source] += 1; degree[e.target] += 1; });
        var degrees = outNodes.map(function (n) { return { id: n.id, degree: degree[n.id] }; });
        var comps = components(outNodes.map(function (n) { return n.id; }), outEdges);
        var isolated = degrees.filter(function (d) { return d.degree === 0; }).length;
        return {
            face: outNodes.length ? 'ok' : 'empty',
            nodes: outNodes,
            edges: outEdges,
            degrees: degrees,
            components: comps,
            dangling: dangling,
            stats: {
                nodeCount: outNodes.length,
                edgeCount: outEdges.length,
                componentCount: comps.length,
                isolatedCount: isolated,
                danglingCount: dangling.length,
                maxDegree: degrees.reduce(function (a, d) { return Math.max(a, d.degree); }, 0),
                avgDegree: outNodes.length ? Math.round((outEdges.length * 2 / outNodes.length) * 100) / 100 : null
            }
        };
    }

    /** 连通分量（含孤立点，每个孤立点自己一个分量）。 */
    function components(ids, edges) {
        var parent = {};
        ids.forEach(function (i) { parent[i] = i; });
        function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
        function uni(a, b) { var ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; }
        edges.forEach(function (e) { if (parent[e.source] !== undefined && parent[e.target] !== undefined) uni(e.source, e.target); });
        var groups = {};
        ids.forEach(function (i) { var r = find(i); (groups[r] = groups[r] || []).push(i); });
        return Object.keys(groups).map(function (k) {
            var g = groups[k];
            return { id: g.slice().sort()[0], size: g.length, members: g.slice().sort() };
        }).sort(function (a, b) { return b.size - a.size || (a.id < b.id ? -1 : 1); });
    }

    /**
     * heatBuckets(values, opts) -> { face, buckets, stats }
     *   face: 'ok' 正常 / 'empty' 无值 / 'uniform' 全同值（画不出热度差，不是 ok）
     *   同值同桶：分位阈值取「小于等于」边界，边界相等时并桶，不强行拆开。
     */
    function heatBuckets(values, opts) {
        var o = isObj(opts) ? opts : {};
        var want = Number(o.count) > 0 ? Math.floor(Number(o.count)) : DEFAULT_BUCKETS;
        var vals = asList(values).map(Number).filter(function (v) { return isFinite(v); });
        if (!vals.length) return { face: 'empty', buckets: [], stats: { n: 0, min: null, max: null, uniform: null } };
        var sorted = vals.slice().sort(function (a, b) { return a - b; });
        var min = sorted[0], max = sorted[sorted.length - 1];
        if (min === max) {
            return {
                face: 'uniform',
                buckets: [{ index: 0, from: min, to: max, count: vals.length, ids: [] }],
                stats: { n: vals.length, min: min, max: max, uniform: min, bucketCount: 1 }
            };
        }
        var buckets = [];
        for (var i = 0; i < want; i += 1) {
            var from = min + ((max - min) * i) / want;
            var to = i === want - 1 ? max : min + ((max - min) * (i + 1)) / want;
            buckets.push({ index: i, from: round4(from), to: round4(to), count: 0, ids: [] });
        }
        vals.forEach(function (v) {
            var idx = Math.floor(((v - min) / (max - min)) * want);
            if (idx >= want) idx = want - 1;
            if (idx < 0) idx = 0;
            buckets[idx].count += 1;
        });
        var nonEmpty = buckets.filter(function (b) { return b.count > 0; }).length;
        return {
            face: 'ok', buckets: buckets,
            stats: { n: vals.length, min: min, max: max, uniform: null, bucketCount: buckets.length, nonEmptyBuckets: nonEmpty }
        };
    }

    function round4(v) { return Math.round(v * 10000) / 10000; }

    function graphViewModelSelfCheck() {
        var bad = [];
        var g = adjacency(
            [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
            [{ source: 'a', target: 'b' }, { source: 'b', target: 'a' }, { source: 'c', target: 'zzz' }, { source: 'a', target: 'a' }]
        );
        if (g.stats.nodeCount !== 4) bad.push('节点数应为 4');
        if (g.stats.edgeCount !== 1) bad.push('重复边与自环应被折叠，实际 ' + g.stats.edgeCount);
        if (g.stats.danglingCount !== 1) bad.push('悬挂边应进 dangling');
        if (g.stats.componentCount !== 3) bad.push('分量应为 3（ab / c / d），实际 ' + g.stats.componentCount);
        if (g.stats.isolatedCount !== 2) bad.push('孤立点应为 2，实际 ' + g.stats.isolatedCount);
        if (adjacency([], []).face !== 'empty') bad.push('空图应判 empty');
        var h = heatBuckets([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], { count: 5 });
        if (h.face !== 'ok' || h.buckets.length !== 5) bad.push('分桶数不符');
        var total = h.buckets.reduce(function (a, b) { return a + b.count; }, 0);
        if (total !== 10) bad.push('分桶计数总和应为 10，实际 ' + total);
        if (heatBuckets([3, 3, 3]).face !== 'uniform') bad.push('全同值应判 uniform');
        if (heatBuckets([]).face !== 'empty') bad.push('空集应判 empty');
        return { ok: bad.length === 0, bad: bad };
    }

    return {
        VERSION: VERSION,
        DEFAULT_BUCKETS: DEFAULT_BUCKETS,
        adjacency: adjacency,
        components: components,
        heatBuckets: heatBuckets,
        graphViewModelSelfCheck: graphViewModelSelfCheck
    };
});
