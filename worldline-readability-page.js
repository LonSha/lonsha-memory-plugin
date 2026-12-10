/* ============================================================
 * worldline-readability-page.js - L29-BA16 世界线可读性
 *
 * 【治的欠债】记忆关系图的内核（LonShaMemoryVisualPanel）只给了
 *   nodes / edges / dangling / isolated 四个读数，玩家拿不到
 *   「谁挨着谁」「分成几摊」「哪条线是孤的」「断掉的边在哪」。
 *   图能画出来，但读不出结构。
 *
 * 【三条纪律】
 *   (1) 结构只在页面上算，不新增纯内核：相邻表、连通分量都由
 *       buildGraph 的 nodes/edges 推出来，口径与内核一致。
 *   (2) 边要能对账：relations = 有效边 + 悬空边 + 缺端点的废边。
 *       等式不成立就是「有边被静默丢了」，必须列红，不许糊过去。
 *   (3) 不给宽度就不猜版面：窄屏折叠先走 a11y 内核的 layoutFor，
 *       没宽度判 absent；cards 模式必须保留全部行（隐藏等于删数据）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaWorldlineReadabilityPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ba16';
    var SAMPLE = 4;
    var NEIGHBOR_MAX = 6;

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
        var eng = plugin && objOf(plugin.engine);
        return eng ? objOf(eng.worldline) : null;
    }
    function panelOf(src) { return objOf(src && src.panel) || globalOf('LonShaMemoryVisualPanel'); }
    function a11yOf(src) { return objOf(src && src.a11y) || globalOf('LonShaPlayerUiA11y'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }

    /* ---------------- 图读数（只走内核） ---------------- */
    function graphOf(P, src) {
        var data = objOf(src && src.data) || {};
        var raw = {
            records: listOf(data.records || (src && src.records)),
            relations: listOf(data.relations || (src && src.relations))
        };
        var built = null;
        try { built = P.buildGraph(raw); } catch (e) { built = null; }
        if (!objOf(built)) return { ok: false, raw: raw, graph: null, why: '内核 buildGraph 没给出图读数：判不了结构。' };
        var g = {
            nodes: listOf(built.nodes),
            edges: listOf(built.edges),
            dangling: listOf(built.dangling),
            isolated: listOf(built.isolated).map(function (x) { return textOf(x); }),
            isEmpty: !!built.isEmpty,
            reading: textOf(built.reading)
        };
        return { ok: true, raw: raw, graph: g, why: '' };
    }

    /* ---------------- 1) 相邻导出 ---------------- */
    function adjacencySection(g) {
        if (!g.nodes.length) {
            return { face: 'empty', rows: [], adj: {}, text: '还没有记忆：没有相邻表可导出（空图不是「导出失败」）。', nodes: 0, lonely: 0, broken: 0 };
        }
        var byId = {};
        g.nodes.forEach(function (n) { byId[textOf(n.id)] = n; });
        var out = {}, inn = {}, und = {};
        var broken = [];
        g.edges.forEach(function (e) {
            var from = textOf(e.from), to = textOf(e.to);
            if (!byId[from] || !byId[to]) { broken.push(from + '->' + to); return; }
            (out[from] = out[from] || []).push(to);
            (inn[to] = inn[to] || []).push(from);
            (und[from] = und[from] || []).push(to);
            (und[to] = und[to] || []).push(from);
        });
        var rows = g.nodes.map(function (n) {
            var id = textOf(n.id);
            var o = listOf(out[id]), i = listOf(inn[id]), u = listOf(und[id]);
            return {
                id: id,
                label: textOf(n.label) || '(无标题)',
                out: o.length,
                inbound: i.length,
                degree: u.length,
                neighbors: u.length ? u.slice(0, NEIGHBOR_MAX).join('、') + (u.length > NEIGHBOR_MAX ? ' 等 ' + u.length + ' 个' : '') : '(无)',
                state: u.length ? '有邻居' : '孤立'
            };
        });
        var lonely = rows.filter(function (r) { return r.degree === 0; }).length;
        var adj = {};
        rows.forEach(function (r) { adj[r.id] = listOf(und[r.id]).slice(); });
        var digest = rows.map(function (r) {
            var ns = listOf(und[r.id]);
            return r.id + '>' + (ns.length ? ns.join(',') : '-');
        }).join(' | ');
        return {
            face: broken.length ? 'error' : 'ok',
            rows: rows, adj: adj, digest: digest,
            nodes: rows.length, lonely: lonely, broken: broken.length,
            text: broken.length
                ? ('有 ' + broken.length + ' 条边的端点不在节点表里：相邻表对不上账（' + broken.slice(0, 3).join('、') + '）。')
                : ('导出了 ' + rows.length + ' 个节点的相邻表；其中 ' + lonely + ' 个节点一条关系都没有。')
        };
    }

    /* ---------------- 2) 连通分量 ---------------- */
    function componentsOf(g) {
        var parent = {};
        function find(x) {
            var r = x;
            while (parent[r] !== r) r = parent[r];
            while (parent[x] !== r) { var nx = parent[x]; parent[x] = r; x = nx; }
            return r;
        }
        function union(a, b) {
            var ra = find(a), rb = find(b);
            if (ra !== rb) parent[ra] = rb;
        }
        g.nodes.forEach(function (n) { parent[textOf(n.id)] = textOf(n.id); });
        g.edges.forEach(function (e) {
            var a = textOf(e.from), b = textOf(e.to);
            if (parent[a] === undefined || parent[b] === undefined) return;
            union(a, b);
        });
        var groups = {};
        g.nodes.forEach(function (n) {
            var id = textOf(n.id), r = find(id);
            (groups[r] = groups[r] || []).push(id);
        });
        var list = Object.keys(groups).map(function (k) {
            var members = groups[k].slice().sort();
            return { members: members, size: members.length };
        });
        list.sort(function (a, b) { return b.size - a.size || (a.members[0] < b.members[0] ? -1 : 1); });
        return list;
    }
    function componentSection(g, comps) {
        if (!g.nodes.length) {
            return { face: 'empty', rows: [], list: [], text: '还没有记忆：没有分量可分。', count: 0, largest: 0, singles: 0 };
        }
        var sum = comps.reduce(function (acc, c) { return acc + c.size; }, 0);
        var rows = comps.map(function (c, idx) {
            return {
                no: idx + 1,
                size: c.size,
                sample: c.members.slice(0, SAMPLE).join('、') + (c.size > SAMPLE ? ' 等 ' + c.size + ' 个' : ''),
                state: c.size === 1 ? '单点（孤立）' : ('连通 ' + c.size + ' 个')
            };
        });
        var singles = comps.filter(function (c) { return c.size === 1; }).length;
        var largest = comps.length ? comps[0].size : 0;
        var bad = sum !== g.nodes.length;
        return {
            face: bad ? 'error' : 'ok',
            rows: rows, list: comps,
            count: comps.length, largest: largest, singles: singles, sum: sum,
            text: bad
                ? ('分量成员合计 ' + sum + ' 个，节点表却有 ' + g.nodes.length + ' 个：有节点没被分进任何分量。')
                : ('分成 ' + comps.length + ' 个连通分量，最大的一份 ' + largest + ' 个成员；单点分量 ' + singles + ' 个。')
        };
    }

    /* ---------------- 3) 孤立节点 ---------------- */
    function isolatedSection(g, adj) {
        if (!g.nodes.length) {
            return { face: 'empty', rows: [], text: '还没有记忆：谈不上孤立。', count: 0, mismatch: 0 };
        }
        var own = g.nodes.filter(function (n) { return listOf(adj[textOf(n.id)]).length === 0; })
            .map(function (n) { return textOf(n.id); });
        var claim = g.isolated.slice();
        var rows = [];
        var mismatch = 0;
        var seen = {};
        g.nodes.forEach(function (n) {
            var id = textOf(n.id);
            var deg = listOf(adj[id]).length;
            var kernelSays = claim.indexOf(id) >= 0;
            var ownSays = deg === 0;
            var bad = kernelSays !== ownSays;
            if (bad) mismatch += 1;
            if (!kernelSays && !ownSays) return;
            if (seen[id]) return;
            seen[id] = true;
            rows.push({
                id: id,
                label: textOf(n.label) || '(无标题)',
                degree: deg,
                kernel: kernelSays ? '孤立' : '有邻居',
                own: ownSays ? '孤立' : '有邻居',
                messageId: n.messageId === null || n.messageId === undefined ? '(无)' : textOf(n.messageId),
                state: bad ? '内核与本页判定不一致' : '一致'
            });
        });
        claim.forEach(function (id) {
            if (seen[id]) return;
            seen[id] = true;
            rows.push({ id: id, label: '(内核点名但节点表里没有)', degree: null, kernel: '孤立', own: '(不在节点表)', messageId: '(无)', state: '内核点了个不存在的节点' });
            mismatch += 1;
        });
        return {
            face: mismatch ? 'error' : 'ok',
            rows: rows, count: claim.length, own: own.length, mismatch: mismatch,
            text: mismatch
                ? ('孤立判定对不上：' + mismatch + ' 处不一致（内核说 ' + claim.length + ' 个，本页按边数算 ' + own.length + ' 个）。')
                : (claim.length ? ('孤立节点 ' + claim.length + ' 个：这些记忆没有任何关系连着。') : '没有孤立节点：每条记忆至少连着一个邻居。')
        };
    }

    /* ---------------- 4) 悬空边 ---------------- */
    function danglingSection(g, raw) {
        var rows = g.dangling.map(function (d) {
            return {
                from: textOf(d.from),
                to: textOf(d.to),
                kind: textOf(d.kind) || 'related',
                why: textOf(d.why) || '(内核没写原因)'
            };
        });
        var ids = {};
        g.nodes.forEach(function (n) { ids[textOf(n.id)] = true; });
        var rels = listOf(raw && raw.relations);
        var noEnd = 0, valid = 0, danglingOwn = 0;
        rels.forEach(function (rel) {
            var r = objOf(rel) || {};
            if (!r.from || !r.to) { noEnd += 1; return; }
            if (ids[textOf(r.from)] && ids[textOf(r.to)]) valid += 1;
            else danglingOwn += 1;
        });
        var accounted = valid + danglingOwn + noEnd;
        var crossChecked = rels.length > 0;
        var ledger = crossChecked
            ? ('（对账：关系 ' + rels.length + ' = 有效 ' + valid + ' + 悬空 ' + danglingOwn + ' + 缺端点 ' + noEnd + '）')
            : '';
        var bad = crossChecked && (accounted !== rels.length || valid !== g.edges.length || danglingOwn !== g.dangling.length);
        return {
            face: bad ? 'error' : 'ok',
            rows: rows, count: rows.length, ownCount: danglingOwn,
            crossChecked: crossChecked, accounted: accounted, rels: rels.length,
            text: bad
                ? ('边对不上账：关系 ' + rels.length + ' 条，但有效边 ' + valid + ' + 悬空 ' + danglingOwn + ' + 缺端点 ' + noEnd + ' = ' + accounted + '（内核给的有效边 ' + g.edges.length + '、悬空 ' + g.dangling.length + '）。有边被静默丢了。')
                : (rows.length
                    ? ('悬空边 ' + rows.length + ' 条：这些关系指向已删除或不存在的记忆，原样列出，不静默丢' + ledger + '。')
                    : (crossChecked ? ('关系 ' + rels.length + ' 条全部两端齐全，没有悬空边（已对账）' + ledger + '。') : '没有悬空边读数（宿主没给原始关系，无法交叉对账）。'))
        };
    }

    /* ---------------- 5) 分量高亮 ---------------- */
    function levelsOf(start, adj) {
        var level = {};
        level[start] = 0;
        var queue = [start];
        while (queue.length) {
            var cur = queue.shift();
            listOf(adj[cur]).forEach(function (nb) {
                if (level[nb] === undefined) { level[nb] = level[cur] + 1; queue.push(nb); }
            });
        }
        return level;
    }
    function highlightSection(g, comps, adj, focus) {
        var id = textOf(focus).trim();
        if (!id) {
            return { face: 'absent', rows: [], text: '没指定要看的节点：不猜你想高亮哪条线。', index: null, size: 0, levels: 0 };
        }
        var idx = -1;
        for (var i = 0; i < comps.length; i += 1) {
            if (comps[i].members.indexOf(id) >= 0) { idx = i; break; }
        }
        if (idx < 0) {
            return { face: 'error', rows: [], text: ('要看的节点「' + id + '」不在图里：高亮不了（这不是「它没有邻居」）。'), index: null, size: 0, levels: 0 };
        }
        var comp = comps[idx];
        var level = levelsOf(id, adj);
        var byLevel = {};
        comp.members.forEach(function (m) { (byLevel[level[m] === undefined ? '?' : level[m]] = byLevel[level[m] === undefined ? '?' : level[m]] || []).push(m); });
        var keys = Object.keys(byLevel).sort(function (a, b) {
            if (a === '?') return 1;
            if (b === '?') return -1;
            return Number(a) - Number(b);
        });
        var rows = keys.map(function (k) {
            var ids = byLevel[k];
            return {
                step: k === '?' ? '不可达' : (Number(k) === 0 ? '起点' : ('第 ' + k + ' 跳')),
                count: ids.length,
                ids: ids.slice().sort().slice(0, SAMPLE).join('、') + (ids.length > SAMPLE ? ' 等 ' + ids.length + ' 个' : '')
            };
        });
        var unreachable = comp.members.filter(function (m) { return level[m] === undefined; });
        return {
            face: unreachable.length ? 'error' : 'ok',
            rows: rows, index: idx + 1, size: comp.size, levels: keys.length,
            unreachable: unreachable.length,
            text: unreachable.length
                ? ('分量内有 ' + unreachable.length + ' 个成员从「' + id + '」出发走不到：分量判定与边表矛盾。')
                : ('节点「' + id + '」属于第 ' + (idx + 1) + ' 个分量（共 ' + comp.size + ' 个成员），从它出发 ' + (keys.length - 1) + ' 跳能走遍全分量。')
        };
    }

    /* ---------------- 6) 窄屏折叠 ---------------- */
    function foldSection(A, width, rows) {
        var total = rows.length;
        var w = numOf(width);
        var face = 'ok';
        var note = '';
        var layout = null;
        if (A && typeof A.layoutFor === 'function') {
            try { layout = A.layoutFor(w === null ? null : w); } catch (e) { layout = null; }
        }
        if (!objOf(layout)) {
            if (w === null) {
                return { face: 'absent', rows: [], text: '没拿到视口宽度：不猜桌面还是窄屏，版面判不了。', tier: 'unknown', mode: 'unknown', preserved: total };
            }
            var mode = w >= 960 ? 'table' : (w >= 640 ? 'table' : 'cards');
            return {
                face: 'partial', rows: [], tier: w >= 960 ? 'wide' : (w >= 640 ? 'medium' : 'narrow'),
                mode: mode, preserved: total,
                text: '没有 a11y 内核：这一档是按本页阈值自算的（' + w + 'px -> ' + mode + '），不是内核口径。'
            };
        }
        if (layout.face !== 'ok') {
            return {
                face: 'absent', rows: [],
                text: w === null ? '没拿到视口宽度：不猜桌面还是窄屏，版面判不了。' : 'a11y 内核说宽度不可用：不猜版面。',
                tier: textOf(layout.tier), mode: 'unknown', preserved: total
            };
        }
        var cards = textOf(layout.tableMode) === 'cards';
        var outRows = rows.map(function (r) {
            return cards
                ? { id: r.id, label: r.label, degree: r.degree, head: r.id + ' · ' + r.label, body: '度 ' + r.degree + '；邻居 ' + r.neighbors }
                : { id: r.id, label: r.label, degree: r.degree, head: r.id + ' / ' + r.label, body: r.neighbors };
        });
        if (outRows.length !== total) {
            face = 'error';
            note = '折叠后行数从 ' + total + ' 变成 ' + outRows.length + '：隐藏了内容，等于在小屏上删数据。';
        }
        return {
            face: face,
            rows: outRows.slice(0, 60), tier: textOf(layout.tier), mode: textOf(layout.tableMode),
            minTapPx: numOf(layout.minTapPx), preserved: outRows.length,
            text: note || ((cards ? '窄屏转卡片' : '表格直接展示') + '：' + outRows.length + ' 行全部保留，点击区 ' + textOf(layout.minTapPx) + 'px。')
        };
    }

    /* ---------------- 汇总 ---------------- */
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) {
            return { face: 'absent', reason: 'source-absent', sections: {}, text: '宿主没给世界线源（engine.worldline）：读不出结构，不冒充「图很清晰」。', summary: {} };
        }
        var P = panelOf(src);
        if (!P || typeof P.buildGraph !== 'function') {
            return { face: 'absent', reason: 'kernel-absent', sections: {}, text: '图内核（LonShaMemoryVisualPanel.buildGraph）没装上：判不了结构。', summary: {} };
        }
        var got = graphOf(P, src);
        if (!got.ok) {
            return { face: 'error', reason: 'graph-broken', sections: {}, text: got.why, summary: {} };
        }
        var g = got.graph;
        var adj = adjacencySection(g);
        var comps = componentsOf(g);
        var cmp = componentSection(g, comps);
        var iso = isolatedSection(g, adj.adj || {});
        var dgl = danglingSection(g, got.raw);
        var hi = highlightSection(g, comps, adj.adj || {}, src.focus);
        var fold = foldSection(a11yOf(src), src.width, adj.rows);
        var blockers = [];
        if (adj.face === 'error') blockers.push('adjacency-broken-endpoints');
        if (cmp.face === 'error') blockers.push('components-not-covering');
        if (iso.face === 'error') blockers.push('isolated-mismatch');
        if (dgl.face === 'error') blockers.push('edge-accounting');
        if (hi.face === 'error') blockers.push('highlight-unreachable');
        if (fold.face === 'error') blockers.push('fold-drops-rows');
        var summary = {
            version: VERSION,
            nodes: g.nodes.length, edges: g.edges.length, dangling: g.dangling.length,
            isolated: g.isolated.length, components: cmp.count, largest: cmp.largest, singles: cmp.singles,
            lonely: adj.lonely, degrees: adj.nodes ? Math.round((g.edges.length * 2 / adj.nodes) * 100) / 100 : null,
            focus: textOf(src.focus).trim(), focusSize: hi.size, focusLevels: hi.levels,
            tier: fold.tier, mode: fold.mode, preserved: fold.preserved,
            reading: g.reading, blockers: blockers
        };
        var lines = [];
        lines.push('图读数 ' + (g.reading || '(无)') + '：' + summary.nodes + ' 个节点、' + summary.edges + ' 条有效边、' + summary.dangling + ' 条悬空边。');
        lines.push('结构：' + summary.components + ' 个连通分量，最大 ' + summary.largest + ' 个；孤立节点 ' + summary.isolated + ' 个（按边数复核 ' + summary.lonely + ' 个）。');
        lines.push('版面 ' + summary.tier + '（' + summary.mode + '，保留 ' + summary.preserved + ' 行）。');
        if (summary.focus) lines.push('高亮「' + summary.focus + '」：第 ' + textOf(hi.index || '?') + ' 个分量，' + summary.focusSize + ' 个成员。');
        return {
            face: 'ok', reason: '',
            sections: { adjacency: adj, components: cmp, isolated: iso, dangling: dgl, highlight: hi, fold: fold },
            summary: summary,
            text: lines.join('\n')
        };
    }

    var PAGES = {
        Q16: {
            id: 'Q16',
            title: '世界线可读性',
            plan: 'L29-BA16',
            engine: { global: 'LonShaWorldlineReadabilityPage', part: 'buildView', file: 'worldline-readability-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到图源（不是「图是空的」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '节点', value: view.summary.nodes },
                        { label: '有效边', value: view.summary.edges },
                        { label: '连通分量', value: view.summary.components },
                        { label: '悬空边', value: view.summary.dangling }
                    ],
                    sections: [
                        { kind: 'table', title: '相邻表', columns: [{ key: 'id', label: '节点' }, { key: 'label', label: '标题' }, { key: 'out', label: '出' }, { key: 'inbound', label: '入' }, { key: 'degree', label: '度' }, { key: 'neighbors', label: '邻居' }], rows: s.adjacency.rows, emptyText: s.adjacency.text || '没有相邻表。' },
                        { kind: 'table', title: '连通分量', columns: [{ key: 'no', label: '分量' }, { key: 'size', label: '成员' }, { key: 'sample', label: '举例' }, { key: 'state', label: '状态' }], rows: s.components.rows, emptyText: s.components.text || '没有分量读数。' },
                        { kind: 'table', title: '孤立节点', columns: [{ key: 'id', label: '节点' }, { key: 'label', label: '标题' }, { key: 'degree', label: '度' }, { key: 'kernel', label: '内核' }, { key: 'own', label: '按边数复核' }, { key: 'messageId', label: '消息' }, { key: 'state', label: '判定' }], rows: s.isolated.rows, emptyText: s.isolated.text || '没有孤立节点。' },
                        { kind: 'table', title: '悬空边', columns: [{ key: 'from', label: '起点' }, { key: 'to', label: '终点' }, { key: 'kind', label: '类型' }, { key: 'why', label: '原因' }], rows: s.dangling.rows, emptyText: s.dangling.text || '没有悬空边。' },
                        { kind: 'table', title: '分量高亮', columns: [{ key: 'step', label: '跳数' }, { key: 'count', label: '成员' }, { key: 'ids', label: '举例' }], rows: s.highlight.rows, emptyText: s.highlight.text || '没指定要看的节点。' },
                        { kind: 'table', title: '窄屏折叠', columns: [{ key: 'id', label: '节点' }, { key: 'degree', label: '度' }, { key: 'head', label: '卡头' }, { key: 'body', label: '卡体' }], rows: s.fold.rows, emptyText: s.fold.text || '没拿到视口宽度。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-report', label: '落盘结构读数' },
                        { id: 'save-adjacency', label: '落盘相邻表摘要' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (!sourceOf(plugin)) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok' });
                if (actId === 'save-report') {
                    return Promise.resolve(S.write(plugin, 'Q16', {
                        report: {
                            at: Date.now(),
                            version: view.summary.version,
                            nodes: view.summary.nodes,
                            edges: view.summary.edges,
                            dangling: view.summary.dangling,
                            isolated: view.summary.isolated,
                            components: view.summary.components,
                            largest: view.summary.largest,
                            singles: view.summary.singles,
                            focus: view.summary.focus,
                            focusSize: view.summary.focusSize,
                            tier: view.summary.tier,
                            mode: view.summary.mode,
                            blockers: listOf(view.summary.blockers).slice()
                        }
                    })).then(function (w) {
                        return {
                            ok: !!w.ok, persisted: !!w.persisted,
                            nodes: view.summary.nodes, edges: view.summary.edges,
                            components: view.summary.components, dangling: view.summary.dangling, write: w
                        };
                    });
                }
                if (actId === 'save-adjacency') {
                    var adj = view.sections.adjacency;
                    return Promise.resolve(S.write(plugin, 'Q16', {
                        adjacency: {
                            at: Date.now(),
                            nodes: adj.nodes,
                            lonely: adj.lonely,
                            digest: textOf(adj.digest).slice(0, 400),
                            head: listOf(adj.rows).slice(0, 8).map(function (r) { return r.id + '>' + r.neighbors; }).join(' | ')
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, nodes: adj.nodes, lonely: adj.lonely, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        componentsOf: componentsOf,
        adjacencySection: adjacencySection,
        foldSection: foldSection,
        PAGES: PAGES
    });
});
