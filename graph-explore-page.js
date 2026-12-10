/* ============================================================
 * graph-explore-page.js - L29-EA5 图谱探索
 *
 * 【治的欠债】记忆图谱只在「可视化面板」里被画成一张静态图（BA16 已收口）。
 *   玩家想问的是：从这一条能走到哪儿、这两条之间有没有路、图分成几摊、
 *   谁最热闹、这张图本身有没有坏边 —— 全没有入口。
 *
 * 【六件事】邻域展开 / 路径追踪 / 连通簇 / 度数分列 / 图健康 / 导出。
 *
 * 【四条纪律】
 *   (1) 图是别人的：节点与边一律走 memory-visual-panel.buildGraph，
 *       本页只做「查询」，不改节点、不补边、不给缺失的边编造端点。
 *   (2) 没路就说没路：no-path 不是「还没加载」；起点终点必须点名。
 *   (3) 孤立点不并簇：连通分量只算真连上的，孤立点单列。
 *   (4) 度数分列出：入度、出度、总度分三列，绝不合成一个「热度」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaGraphExplorePage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea5';
    var DEFAULT_HOPS = 1;
    var MAX_HOPS = 4;
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = objOf(plugin && plugin.engine);
        return eng ? objOf(eng.explore) : null;
    }
    function kernelOf(src) { return objOf(src && src.kernel) || globalOf('LonShaMemoryVisualPanel'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    /* 图只从内核来：内核缺席时不自己造图（造出来就是另一张图）。 */
    function graphOf(src) {
        var K = kernelOf(src);
        if (!K || typeof K.buildGraph !== 'function') return { graph: null, reason: 'kernel-absent' };
        var g = null;
        try {
            g = objOf(K.buildGraph({ records: listOf(src && src.records), relations: listOf(src && src.relations) }));
        } catch (e) { g = null; }
        if (!g) return { graph: null, reason: 'kernel-failed' };
        return { graph: g, reason: '' };
    }
    function nodeIds(graph) {
        var map = {};
        listOf(graph && graph.nodes).forEach(function (n) { if (n && n.id) map[n.id] = n; });
        return map;
    }
    /* 邻接：有向边记方向，查询时两个方向都能走（走法必须标清是顺还是逆）。 */
    function adjacencyOf(graph) {
        var out = {};
        var inn = {};
        listOf(graph && graph.edges).forEach(function (e) {
            if (!e || !e.from || !e.to) return;
            if (!out[e.from]) out[e.from] = [];
            if (!inn[e.to]) inn[e.to] = [];
            out[e.from].push({ to: e.to, kind: e.kind, dir: 'out' });
            inn[e.to].push({ to: e.from, kind: e.kind, dir: 'in' });
        });
        return { out: out, inn: inn };
    }
    function hopsOf(v) {
        var n = numOf(v);
        if (n === null) return DEFAULT_HOPS;
        return Math.max(1, Math.min(Math.round(n), MAX_HOPS));
    }
    /* ---------------- 1) 邻域展开 ---------------- */
    function exploreSection(src, graph) {
        var focus = textOf(src && src.focus).trim();
        if (!focus) {
            return { face: 'absent', rows: [], verdict: 'focus-required', blockers: [], text: '没有起点节点：从哪一条往外走？' };
        }
        var nodes = nodeIds(graph);
        if (!nodes[focus]) {
            return { face: 'absent', rows: [], verdict: 'node-not-found', blockers: [], text: ('记忆里没有 id 为 ' + focus + ' 的节点（不是「它的邻居都是空的」）。') };
        }
        var adj = adjacencyOf(graph);
        var hops = hopsOf(src && src.hops);
        var seen = {};
        seen[focus] = 0;
        var frontier = [focus];
        var rows = [];
        for (var h = 1; h <= hops; h += 1) {
            var next = [];
            frontier.forEach(function (id) {
                listOf(adj.out[id]).forEach(function (e) {
                    if (seen[e.to] !== undefined) return;
                    seen[e.to] = h;
                    next.push(e.to);
                    rows.push({ hop: textOf(h), node: e.to, label: textOf(nodes[e.to] && nodes[e.to].label), via: id, dir: '顺' });
                });
                listOf(adj.inn[id]).forEach(function (e) {
                    if (seen[e.to] !== undefined) return;
                    seen[e.to] = h;
                    next.push(e.to);
                    rows.push({ hop: textOf(h), node: e.to, label: textOf(nodes[e.to] && nodes[e.to].label), via: id, dir: '逆' });
                });
            });
            if (!next.length) break;
            frontier = next;
        }
        var truncated = rows.length > MAX_ROWS ? rows.length - MAX_ROWS : 0;
        if (truncated) rows = rows.slice(0, MAX_ROWS);
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows, verdict: rows.length ? 'expanded' : 'no-neighbour',
            focus: focus, hops: hops, count: rows.length, truncated: truncated, blockers: [],
            text: rows.length
                ? ('从 ' + focus + ' 出发 ' + textOf(hops) + ' 跳内摸到 ' + textOf(rows.length) + ' 个邻居'
                    + (truncated ? ('（还有 ' + textOf(truncated) + ' 个没列出）') : '') + '。')
                : ('从 ' + focus + ' 出发 ' + textOf(hops) + ' 跳内一个邻居也没有 —— 它在这张图上是孤立的（不是「图还没加载」）。')
        };
    }
    /* ---------------- 2) 路径追踪 ---------------- */
    function pathSection(src, graph) {
        var from = textOf(src && src.from).trim();
        var to = textOf(src && src.to).trim();
        if (!from || !to) {
            return {
                face: 'absent', rows: [], verdict: 'endpoints-required', blockers: [],
                text: ('追踪路径要点名两端：' + (!from ? '缺起点' : '缺终点') + '（不拿任意两条顶替）。')
            };
        }
        var nodes = nodeIds(graph);
        if (!nodes[from] || !nodes[to]) {
            return {
                face: 'absent', rows: [], verdict: 'node-not-found', blockers: [],
                text: ('两端至少有一端不在记忆里：' + (!nodes[from] ? from : to) + '（不是「这条路走不通」）。')
            };
        }
        if (from === to) {
            return { face: 'absent', rows: [], verdict: 'same-node', blockers: [], text: '起点与终点是同一条记忆：没有「路径」可言（不是长度 1 的路）。' };
        }
        var adj = adjacencyOf(graph);
        var prev = {};
        prev[from] = { via: null, kind: '', dir: '' };
        var queue = [from];
        var found = false;
        while (queue.length && !found) {
            var cur = queue.shift();
            var steps = listOf(adj.out[cur]).concat(listOf(adj.inn[cur]));
            for (var i = 0; i < steps.length; i += 1) {
                var s = steps[i];
                if (prev[s.to] !== undefined) continue;
                prev[s.to] = { via: cur, kind: s.kind, dir: s.dir };
                if (s.to === to) { found = true; break; }
                queue.push(s.to);
            }
        }
        if (!found) {
            return {
                face: 'absent', rows: [], verdict: 'no-path', blockers: [],
                text: (from + ' 与 ' + to + ' 之间没有通路：两条记忆不在同一摊里（不是「还没算」）。')
            };
        }
        var chain = [];
        var walker = to;
        while (walker && walker !== from) {
            var p = prev[walker];
            chain.unshift({ node: walker, via: p.via, kind: p.kind, dir: p.dir === 'out' ? '顺' : '逆' });
            walker = p.via;
        }
        var rows = chain.map(function (c, i) {
            return {
                step: textOf(i + 1), node: c.node,
                label: textOf(nodes[c.node] && nodes[c.node].label),
                via: c.via, kind: c.kind, dir: c.dir
            };
        });
        return {
            face: 'ok', rows: rows, verdict: 'path-found', from: from, to: to,
            length: rows.length, blockers: [],
            text: (from + ' 到 ' + to + '：' + textOf(rows.length) + ' 跳可达（' + rows.map(function (r) { return r.node; }).join(' -> ') + '）。')
        };
    }
    /* ---------------- 3) 连通簇 ---------------- */
    function clusterSection(graph) {
        var nodes = listOf(graph && graph.nodes);
        if (!nodes.length) {
            return { face: 'empty', rows: [], verdict: 'empty', clusters: 0, isolated: [], blockers: [], text: '记忆里没有节点：这张图是空的（不是「只有孤立点」）。' };
        }
        var parent = {};
        nodes.forEach(function (n) { parent[n.id] = n.id; });
        function find(x) {
            while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
            return x;
        }
        listOf(graph && graph.edges).forEach(function (e) {
            if (!e || parent[e.from] === undefined || parent[e.to] === undefined) return;
            var ra = find(e.from);
            var rb = find(e.to);
            if (ra !== rb) parent[ra] = rb;
        });
        var groups = {};
        nodes.forEach(function (n) {
            var r = find(n.id);
            if (!groups[r]) groups[r] = [];
            groups[r].push(n.id);
        });
        var multi = [];
        var isolated = [];
        Object.keys(groups).forEach(function (k) {
            if (groups[k].length === 1) isolated.push(groups[k][0]);
            else multi.push(groups[k]);
        });
        multi.sort(function (a, b) { return b.length - a.length || (a[0] < b[0] ? -1 : 1); });
        isolated.sort();
        var rows = multi.map(function (g, i) {
            return { group: textOf(i + 1), size: textOf(g.length), members: g.join(', ') };
        });
        return {
            face: 'ok', rows: rows, verdict: 'clustered',
            clusters: multi.length, isolated: isolated, blockers: [],
            text: (textOf(multi.length) + ' 摊互相连通，另有 ' + textOf(isolated.length) + ' 条孤立记忆（不并进任何一摊）。')
        };
    }
    /* ---------------- 4) 度数分列 ---------------- */
    function degreeSection(graph) {
        var nodes = listOf(graph && graph.nodes);
        var adj = adjacencyOf(graph);
        var rows = nodes.map(function (n) {
            var o = listOf(adj.out[n.id]).length;
            var i = listOf(adj.inn[n.id]).length;
            return { node: n.id, label: textOf(n.label), out: textOf(o), in: textOf(i), total: textOf(o + i), raw: o + i };
        });
        rows.sort(function (a, b) { return b.raw - a.raw || (a.node < b.node ? -1 : 1); });
        var zero = rows.filter(function (r) { return r.raw === 0; }).map(function (r) { return r.node; });
        rows = rows.map(function (r) { var c = { node: r.node, label: r.label, out: r.out, in: r.in, total: r.total }; return c; });
        return {
            face: rows.length ? 'ok' : 'empty', rows: rows, verdict: rows.length ? 'ranked' : 'empty',
            zero: zero, blockers: [],
            text: rows.length
                ? ('按总度数排了 ' + textOf(rows.length) + ' 条；入度与出度分列，不合成一个热度' + (zero.length ? ('；' + textOf(zero.length) + ' 条一条边也没有') : '') + '。')
                : '没有节点可排（不是「都是零度」）。'
        };
    }
    /* ---------------- 5) 图健康 ---------------- */
    function healthSection(src, graph) {
        var dangling = listOf(graph && graph.dangling);
        var selfLoops = [];
        listOf(graph && graph.edges).forEach(function (e) {
            if (e && e.from && e.from === e.to) selfLoops.push({ node: e.from, kind: e.kind });
        });
        var seen = {};
        var duplicated = [];
        listOf(src && src.records).forEach(function (rec) {
            var r = objOf(rec);
            if (!r) return;
            var id = r.id || r.memoryId;
            if (typeof id !== 'string' || !id) return;
            if (seen[id]) { if (duplicated.indexOf(id) === -1) duplicated.push(id); }
            seen[id] = true;
        });
        var blockers = [];
        if (duplicated.length) blockers.push('records-duplicated');
        var rows = [
            { item: '悬空关系', value: textOf(dangling.length), note: dangling.length ? '两端至少有一端不在记忆里' : '(没有)' },
            { item: '自环', value: textOf(selfLoops.length), note: selfLoops.length ? selfLoops.map(function (s) { return s.node; }).join(', ') : '(没有)' },
            { item: '重复记忆 id', value: textOf(duplicated.length), note: duplicated.length ? duplicated.join(', ') : '(没有)' },
            { item: '无标题节点', value: textOf(listOf(graph && graph.nodes).filter(function (n) { return !n.label || n.label === '（无标题）'; }).length), note: '标题空着不等于没有记忆' }
        ];
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, verdict: blockers.length ? 'needs-fix' : 'healthy',
            dangling: dangling.length, selfLoops: selfLoops.length, duplicated: duplicated,
            blockers: blockers,
            text: (blockers.length
                ? ('图上有 ' + textOf(duplicated.length) + ' 个记忆 id 重复：同一条记忆被记了两遍，图上会悄悄吃掉一条（不是「显示问题」）。')
                : ('图健康：悬空关系 ' + textOf(dangling.length) + ' 条、自环 ' + textOf(selfLoops.length) + ' 条、重复 id 0 个。悬空与自环只提醒，不挡查询。'))
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(src, graph, parts) {
        var lines = [];
        lines.push('图谱快照：' + textOf(graph && graph.reading));
        /* 节点清单：导出要能离线认出「这图里有哪几条」，也才有东西可查漏。 */
        var nodeLine = listOf(graph && graph.nodes).slice(0, 10).map(function (n) {
            return textOf(n.id) + '(' + textOf(n.label) + ')';
        }).join('、');
        lines.push('节点：' + (nodeLine || '(无)'));
        lines.push('邻域：' + textOf(parts.explore.text));
        lines.push('路径：' + textOf(parts.path.text));
        lines.push('簇：' + textOf(parts.cluster.text));
        lines.push('度数：' + textOf(parts.degree.text));
        lines.push('健康：' + textOf(parts.health.text));
        var text = lines.join('\n');
        var leak = LEAK.test(text);
        return {
            face: leak ? 'error' : 'ok',
            rows: lines.map(function (l, i) { return { line: textOf(i + 1), text: l }; }),
            verdict: leak ? 'export-leaks-path' : 'exported',
            text: text, bytes: text.length,
            blockers: leak ? ['export-leaks-path'] : []
        };
    }
    function absentView(reason, text) {
        return { face: 'absent', reason: reason, sections: {}, text: text, summary: { blockers: [reason] } };
    }
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return absentView('source-absent', '宿主没给图谱源（engine.explore）：读不到记忆与关系，不假装「图是空的」。');
        var got = graphOf(src);
        if (!got.graph) {
            return {
                face: 'absent', reason: got.reason, sections: {}, summary: { blockers: [got.reason] },
                text: got.reason === 'kernel-absent'
                    ? '图谱内核（LonShaMemoryVisualPanel）没装上：不自己造一张图糊弄。'
                    : '图谱内核建图失败：拿不到节点与边，不按空图处理。'
            };
        }
        var graph = got.graph;
        var explore = exploreSection(src, graph);
        var path = pathSection(src, graph);
        var cluster = clusterSection(graph);
        var degree = degreeSection(graph);
        var health = healthSection(src, graph);
        var exp = exportSection(src, graph, { explore: explore, path: path, cluster: cluster, degree: degree, health: health });
        var sections = { explore: explore, path: path, cluster: cluster, degree: degree, health: health, export: exp };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var summary = {
            version: VERSION,
            nodes: listOf(graph.nodes).length,
            edges: listOf(graph.edges).length,
            dangling: listOf(graph.dangling).length,
            reading: textOf(graph.reading),
            explore: explore.verdict,
            exploreCount: numOf(explore.count) || 0,
            path: path.verdict,
            pathLength: numOf(path.length) || 0,
            clusters: numOf(cluster.clusters) || 0,
            isolated: listOf(cluster.isolated).length,
            health: health.verdict,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : (summary.nodes ? 'ok' : 'empty'),
            reason: blockers.length ? 'blocked' : (summary.nodes ? 'ok' : 'no-node'),
            sections: sections, summary: summary,
            text: ('图谱 ' + summary.nodes + ' 点 ' + summary.edges + ' 边（悬空 ' + summary.dangling + '）；邻域判定 ' + summary.explore
                + '（' + summary.exploreCount + ' 个）；路径判定 ' + summary.path + '；连通 ' + summary.clusters + ' 摊 + 孤立 '
                + summary.isolated + ' 条；健康判定 ' + summary.health + '。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }
    var PAGES = {
        Q23: {
            id: 'Q23',
            title: '图谱探索',
            plan: 'L29-EA5',
            engine: { global: 'LonShaGraphExplorePage', part: 'buildView', file: 'graph-explore-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到图谱（不是「图是空的」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '节点', value: view.summary.nodes },
                        { label: '关系', value: view.summary.edges },
                        { label: '悬空', value: view.summary.dangling },
                        { label: '邻域', value: view.summary.exploreCount },
                        { label: '连通', value: view.summary.clusters },
                        { label: '健康', value: view.summary.health }
                    ],
                    sections: [
                        { kind: 'table', title: '邻域展开', columns: [{ key: 'hop', label: '跳' }, { key: 'node', label: '节点' }, { key: 'label', label: '标题' }, { key: 'via', label: '从' }, { key: 'dir', label: '方向' }], rows: s.explore.rows, emptyText: s.explore.text },
                        { kind: 'table', title: '路径追踪', columns: [{ key: 'step', label: '#' }, { key: 'node', label: '节点' }, { key: 'label', label: '标题' }, { key: 'via', label: '上一步' }, { key: 'kind', label: '关系' }, { key: 'dir', label: '方向' }], rows: s.path.rows, emptyText: s.path.text },
                        { kind: 'table', title: '连通簇', columns: [{ key: 'group', label: '簇' }, { key: 'size', label: '节点数' }, { key: 'members', label: '成员' }], rows: s.cluster.rows, emptyText: s.cluster.text },
                        { kind: 'table', title: '度数分列', columns: [{ key: 'node', label: '节点' }, { key: 'label', label: '标题' }, { key: 'out', label: '出度' }, { key: 'in', label: '入度' }, { key: 'total', label: '总度' }], rows: s.degree.rows, emptyText: s.degree.text },
                        { kind: 'table', title: '图健康', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.health.rows, emptyText: s.health.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-graph', label: '落盘图谱快照' },
                        { id: 'save-export', label: '落盘图谱导出' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (!sourceOf(plugin)) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face === 'absent' || !view.sections) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok', face: view.face, blockers: listOf(view.summary && view.summary.blockers) });
                }
                if (actId === 'save-graph') {
                    if (!view.summary.nodes) return Promise.resolve({ ok: false, persisted: false, reason: 'no-node' });
                    return Promise.resolve(S.write(plugin, 'Q23', {
                        graph: { at: Date.now(), reading: view.summary.reading, nodes: view.summary.nodes, edges: view.summary.edges, dangling: view.summary.dangling }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, nodes: view.summary.nodes, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q23', {
                        export: { at: Date.now(), bytes: ex.bytes, reading: view.summary.reading }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.bytes, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        exploreSection: exploreSection,
        pathSection: pathSection,
        clusterSection: clusterSection,
        degreeSection: degreeSection,
        healthSection: healthSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});
