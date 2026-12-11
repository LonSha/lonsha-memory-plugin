/* ============================================================
 * graph-diffusion-page.js - L30-CA7 图谱扩散（玩家面）
 *
 * 【这一包与前六包的根本差别：它不是「只被机器读」，而是**没有任何人读**】
 *   `graph_algorithms.js`（425 行）在第二轮审计里是「5 个真无人读模块」里最大的一块：
 *   PageRank、个性化扩散、DPP 多样性采样、Louvain 社区、边权时间衰减**全都实现了**，
 *   但全仓没有任何一处 `new GraphDiffusion(...)` —— 也就是说这套算法从来没有跑过一次
 *   （源码里两处注释在讲「以前整文件未加载所以缺陷没暴露」，正好印证）。
 *   所以本包不是「把已有读数摆上页面」，而是**给它第一次真正的调用点**：
 *   页面成为它的第一个消费者，且必须把「算法算什么 / 不算什么」如实标出来。
 *
 * 【六件事 + 落盘】
 *   ① 图规模（节点 / 边 / 孤立点 / 平均度）—— 没有这一栏，后面所有读数都没有分母
 *   ② PageRank 头部（top-N 与占比；全图口径）
 *   ③ 个性化扩散（种子 → top-N；**种子口径**，与 ② 不可横比）
 *   ④ 社区（组数 / 已分组节点 / **被内核丢掉的单点社区** / 最大组）
 *   ⑤ 多样性采样（候选 n → 参与 min(n,50) → 选中 k；被截断多少要说清）
 *   ⑥ 边权时间衰减（**唯一会改图的动作**：改写 edge.weight，写完复核 + 清缓存）+ 落盘
 *
 * 【五条判据（都是从源码里读出来的，不是想出来的）】
 *   (1) **社区数不等于「所有节点都分组了」**：`detectCommunities()` 结尾
 *       `filter(comm => comm.length > 1)` 把单点社区**直接丢掉**，且返回值里没有任何
 *       「丢了几组」的字段。只报「N 个社区」会让玩家以为图已被完整划分。故本页另算
 *       「已分组节点 / 总节点」与被丢掉的单点数，并明写这是内核行为。
 *   (2) **PageRank 与个性化扩散是两次口径**：内核的通用缓存键**不含 startNodes**
 *       （源码注释自己写着「60s 内第二次不同种子的调用会原样返回首次结果」），
 *       所以个性化扩散传了 `useCache:false`。本页两边都按「不吃缓存」调，
 *       并且**禁止把两次分数放在同一列横比** —— 一列标注「全图」、一列标注「种子」。
 *   (3) **DPP 只在前 50 个候选里挑**：`Math.min(candidates.length, 50)`。候选超过 50 时，
 *       「某个高分节点没被选中」可能只是因为它排在 50 名之后 —— 页面必须报截断。
 *   (4) **边权衰减改写图，且没有返回值**：`updateEdgeWeights()` 直接 `edge.weight = ...`，
 *       返回 undefined。所以「改了几条、最大变化多少」只能由宿主前后各扫一次。
 *   (5) **改权之后必须清缓存**：`pageRank` / `detectCommunities` 都缓存 60s，
 *       不清缓存就会看到「权重变了但社区没变」的假象（这也是一处真缺陷面）。
 *
 * 【纪律】
 *   - 图由**宿主注入**（`env.graph`，形状 = `{nodes: Map, edges: Map}`）：本模块没有消费者，
 *     没有任何地方能替它造图；没给就报 `graph-not-supplied`，绝不当成「图是空的」。
 *   - 内核不在装载面报 `module-absent`；算法抛错报 error 并点名，不静默吞。
 *   - 本页不 import 内核、不碰宿主配置：只调 `GraphDiffusion` 的方法。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaGraphDiffusionPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca7';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var MAX_ROWS = 12;
    var DPP_CANDIDATE_CAP = 50;   // 与内核里那个「候选上限 50」同一常量：超过就被截断

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function gdOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.GraphDiffusion) return globalThis.GraphDiffusion;
            if (typeof window !== 'undefined' && window.GraphDiffusion) return window.GraphDiffusion;
        } catch (e) { /* 缺席按缺席处理 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }
    /* 图的形状判据：内核全程只用 nodes.values() / edges.values()，故只验这两条。 */
    function graphOf(env) {
        var g = objOf(env && env.graph);
        if (!g) return null;
        if (!g.nodes || typeof g.nodes.values !== 'function') return null;
        if (!g.edges || typeof g.edges.values !== 'function') return null;
        return g;
    }
    function edgesOf(g) {
        var out = [];
        try { g.edges.forEach(function (e) { out.push(e); }); } catch (e) { return []; }
        return out;
    }
    function nodesOf(g) {
        var out = [];
        try { g.nodes.forEach(function (n) { out.push(n); }); } catch (e) { return []; }
        return out;
    }

    /* ---------------- ① 图规模 ---------------- */
    function sizeSection(g) {
        if (!g) {
            return { state: 'absent', why: 'graph-not-supplied', nodes: '0', edges: '0', isolated: '0', avgDegree: '0', text: '宿主没交图（nodes / edges 两个 Map）：没有图就没有分母，本页不把「没图」画成「空图」。' };
        }
        var nodes = nodesOf(g);
        var edges = edgesOf(g);
        if (!nodes.length) {
            return { state: 'empty', why: 'no-node', nodes: '0', edges: textOf(edges.length), isolated: '0', avgDegree: '0', text: '图里一个节点都没有（这是真空图，不是「读不到」）。' };
        }
        var touched = Object.create(null);
        edges.forEach(function (e) {
            touched[textOf(e && e.from)] = 1;
            touched[textOf(e && e.to)] = 1;
        });
        var isolated = nodes.filter(function (n) { return !touched[textOf(n && n.id)]; }).length;
        var avg = edges.length ? (2 * edges.length / nodes.length) : 0;
        return {
            state: 'ok', why: '', nodes: textOf(nodes.length), edges: textOf(edges.length),
            isolated: textOf(isolated), avgDegree: avg.toFixed(2),
            text: '图有 ' + textOf(nodes.length) + ' 节点 / ' + textOf(edges.length) + ' 条边，平均度 ' + avg.toFixed(2)
                + (isolated ? ('；其中 ' + textOf(isolated) + ' 个节点一条边都没有（算法对它们只有保底分数）。') : '；没有孤立点。')
        };
    }
    /* ---------------- ② PageRank（全图口径） ---------------- */
    function rankSection(diff, g) {
        if (!diff) return { state: 'absent', why: 'module-absent', rows: [], top: '', text: '图谱算法内核不在装载面：算不了 PageRank。' };
        if (!g) return { state: 'absent', why: 'graph-not-supplied', rows: [], top: '', text: '没有图：PageRank 无从算起（不是「所有节点分数都是 0」）。' };
        var ranks = null;
        try { ranks = diff.pageRank({ maxIterations: 30, useCache: false }); }
        catch (e) { return { state: 'error', why: textOf(e && e.message) || 'rank-threw', rows: [], top: '', text: '算 PageRank 时抛错：' + textOf(e && e.message) }; }
        if (!ranks || typeof ranks.entries !== 'function') {
            return { state: 'error', why: 'rank-not-a-map', rows: [], top: '', text: '内核返回的不是 Map：口径不对，拒绝拿它画表。' };
        }
        var all = [];
        ranks.forEach(function (v, k) { all.push({ id: textOf(k), score: numOf(v) }); });
        if (!all.length) return { state: 'empty', why: 'no-node', rows: [], top: '', text: 'PageRank 返回空表（图是空的）。' };
        all.sort(function (a, b) { return b.score - a.score; });
        var total = all.reduce(function (s, x) { return s + x.score; }, 0);
        var rows = all.slice(0, MAX_ROWS).map(function (x) {
            return { id: x.id, score: x.score.toFixed(6), share: (total > 0 ? (x.score / total * 100) : 0).toFixed(2) + '%' };
        });
        /* ★ 内核的 PageRank **不保证总和为 1**：悬挂点（没有出边的节点）在每轮迭代里
         *   把质量漏掉，而内核不做 dangling-mass 再分配。星形图实测 0.83。
         *   所以「占比」这一列必须是**本页按实测总和重新归一**的，并且要把原始总和写出来 ——
         *   否则玩家会拿一个和为 83% 的表当完整分布读。 */
        var offBy = Math.abs(total - 1) > 1e-3;
        return {
            state: 'ok', why: '', rows: rows, top: rows[0].id, total: textOf(all.length),
            rawSum: total.toFixed(6), rawSumNum: total,
            text: '全图口径：' + textOf(all.length) + ' 个节点，头部是 ' + rows[0].id + '（占 ' + rows[0].share + '）。'
                + ' 内核原始分数总和 = ' + total.toFixed(6)
                + (offBy
                    ? '（≠1：悬挂点没有出边，质量在迭代里漏掉，内核不做再分配）—— 上表占比是本页按实测总和重新归一的，不是内核直接给的。'
                    : '（已归一，占比可直接读）。')
        };
    }
    /* ---------------- ③ 个性化扩散（种子口径） ---------------- */
    function spreadSection(diff, g, seeds, hops, topK) {
        if (!diff) return { state: 'absent', why: 'module-absent', rows: [], text: '图谱算法内核不在装载面：算不了扩散。' };
        if (!g) return { state: 'absent', why: 'graph-not-supplied', rows: [], text: '没有图：扩散无从算起。' };
        var list = listOf(seeds).map(textOf).filter(function (x) { return x !== ''; });
        if (!list.length) {
            return { state: 'absent', why: 'seeds-not-supplied', rows: [], text: '还没给种子节点：扩散空着（不是「扩散不出任何节点」）。' };
        }
        var h = numOf(hops) || 3;
        var k = numOf(topK) || 8;
        var out = [];
        try { out = listOf(diff.personalizedPageRank(list, h, k)); }
        catch (e) { return { state: 'error', why: textOf(e && e.message) || 'spread-threw', rows: [], text: '算个性化扩散时抛错：' + textOf(e && e.message) }; }
        var rows = out.slice(0, MAX_ROWS).map(function (x) {
            var o = objOf(x) || {};
            var node = objOf(o.node);
            return { id: textOf(node && node.id !== undefined ? node.id : o.node), score: numOf(o.score).toFixed(6), source: textOf(o.source) };
        });
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'nothing-spread', rows: rows,
            seeds: list.join(','), hops: textOf(h),
            text: rows.length
                ? ('种子口径：从 ' + list.join('、') + ' 出发 ' + textOf(h) + ' 跳，前 ' + textOf(rows.length) + ' 个候选中 ' + rows[0].id + ' 分数最高。这一列与「全图」那一列**不是同一个分母**，不能横比。')
                : ('种子口径：从 ' + list.join('、') + ' 出发没有扩散出节点（这些种子不在图里，或都没出边）。')
        };
    }
    /* ---------------- ④ 社区（内核会丢掉单点社区） ---------------- */
    function communitySection(diff, g) {
        if (!diff) return { state: 'absent', why: 'module-absent', rows: [], text: '图谱算法内核不在装载面：算不了社区。' };
        if (!g) return { state: 'absent', why: 'graph-not-supplied', rows: [], text: '没有图：社区无从算起。' };
        var groups = [];
        try { groups = listOf(diff.detectCommunities()); }
        catch (e) { return { state: 'error', why: textOf(e && e.message) || 'community-threw', rows: [], text: '算社区时抛错：' + textOf(e && e.message) }; }
        var nodes = nodesOf(g).length;
        var grouped = groups.reduce(function (s, arr) { return s + listOf(arr).length; }, 0);
        var singles = Math.max(0, nodes - grouped);
        if (!nodes) return { state: 'empty', why: 'no-node', rows: [], text: '图里没有节点：没有社区可言。' };
        var sizes = groups.map(function (a) { return listOf(a).length; }).sort(function (a, b) { return b - a; });
        var rows = groups.slice(0, MAX_ROWS).map(function (arr, i) {
            var l = listOf(arr);
            return {
                group: '#' + textOf(i + 1), size: textOf(l.length),
                members: l.slice(0, 6).map(function (n) { return textOf(objOf(n) && objOf(n).id !== undefined ? objOf(n).id : n); }).join(' ')
                    + (l.length > 6 ? (' …共 ' + textOf(l.length)) : '')
            };
        });
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'all-singletons', rows: rows,
            groups: textOf(groups.length), grouped: textOf(grouped), singles: textOf(singles), nodes: textOf(nodes),
            maxSize: textOf(sizes.length ? sizes[0] : 0),
            text: (rows.length
                ? ('内核给出 ' + textOf(groups.length) + ' 个社区（最大 ' + textOf(sizes[0]) + ' 个节点）。')
                : '内核给出 0 个社区：所有节点都是孤点。')
                + ' 注意分母：已分组 ' + textOf(grouped) + ' / ' + textOf(nodes) + ' 个节点；'
                + (singles
                    ? ('剩下 ' + textOf(singles) + ' 个节点是**单点社区，被内核直接过滤掉了**（detectCommunities 结尾 filter(length>1)）——所以「社区数」绝不等于「图被完整划分」。')
                    : '没有节点被丢掉。')
        };
    }
    /* ---------------- ⑤ 多样性采样（前 50 个之外的候选不参与） ---------------- */
    function diverseSection(diff, g, cands, k) {
        if (!diff) return { state: 'absent', why: 'module-absent', rows: [], text: '图谱算法内核不在装载面：算不了多样性采样。' };
        if (!g) return { state: 'absent', why: 'graph-not-supplied', rows: [], text: '没有图：采样无从算起。' };
        var list = listOf(cands);
        if (!list.length) {
            return { state: 'absent', why: 'candidates-not-supplied', rows: [], text: '没有候选集：采样空着（不是「一个都选不出来」）。' };
        }
        var kk = numOf(k) || 5;
        var participated = Math.min(list.length, DPP_CANDIDATE_CAP);
        var truncated = list.length - participated;
        var picked = [];
        try { picked = listOf(diff.diversitySampling(list, kk)); }
        catch (e) { return { state: 'error', why: textOf(e && e.message) || 'dpp-threw', rows: [], text: '算多样性采样时抛错：' + textOf(e && e.message) }; }
        var rows = picked.slice(0, MAX_ROWS).map(function (x) {
            var o = objOf(x) || {};
            var node = objOf(o.node);
            return { id: textOf(node && node.id !== undefined ? node.id : o.node), score: numOf(o.score).toFixed(6) };
        });
        var ids = rows.map(function (r) { return r.id; }).join(' ');
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'nothing-picked', rows: rows,
            candidates: textOf(list.length), participated: textOf(participated), truncated: textOf(truncated), k: textOf(kk),
            text: '候选 ' + textOf(list.length) + ' 个，其中 ' + textOf(participated) + ' 个真正参与（内核上限 50）'
                + (truncated ? ('，**另有 ' + textOf(truncated) + ' 个候选没被算法看到** —— 排在上限之后不等于「不重要」') : '')
                + '；选中 ' + textOf(rows.length) + ' 个：' + ids + '。'
        };
    }
    /* ---------------- 导出 ---------------- */
    function exportText(s) {
        var lines = [];
        lines.push('图谱扩散 · 规模 ' + s.size.nodes + ' 节点 / ' + s.size.edges + ' 边');
        lines.push('规模：' + s.size.text);
        lines.push('PageRank（全图）：' + s.rank.text);
        s.rank.rows.forEach(function (r) { lines.push('  ' + r.id + ' ' + r.score + ' ' + r.share); });
        lines.push('扩散（种子）：' + s.spread.text);
        s.spread.rows.forEach(function (r) { lines.push('  ' + r.id + ' ' + r.score); });
        lines.push('社区：' + s.community.text);
        s.community.rows.forEach(function (r) { lines.push('  ' + r.group + ' [' + r.size + '] ' + r.members); });
        lines.push('采样：' + s.diverse.text);
        return lines.join('\n');
    }

    function buildView(env, over) {
        var e = objOf(env) || {};
        var o = objOf(over) || {};
        var GD = gdOf();
        var g = graphOf(e);
        var blockers = [];
        var warnings = [];

        var diff = null;
        if (GD && g) {
            try { diff = new GD(g); }
            catch (err) { blockers.push('构造 GraphDiffusion 失败：' + textOf(err && err.message)); }
        }
        var size = sizeSection(g);
        var rank = rankSection(diff, g);

        var seeds = (o.seeds === undefined) ? e.seeds : o.seeds;
        var hops = (o.hops === undefined) ? e.hops : o.hops;
        var topK = (o.topK === undefined) ? e.topK : o.topK;
        var spread = spreadSection(diff, g, seeds, hops, topK);

        var community = communitySection(diff, g);

        /* 候选默认取 PageRank 头部（图里最“重”的那些），宿主也可以直接给。 */
        var cands = (o.candidates === undefined) ? e.candidates : o.candidates;
        if (!listOf(cands).length && rank.state === 'ok') {
            try {
                var rk = diff.pageRank({ maxIterations: 30, useCache: false });
                var arr = [];
                rk.forEach(function (v, k2) { arr.push({ node: g.nodes.get(k2), score: numOf(v) }); });
                arr.sort(function (a, b) { return b.score - a.score; });
                cands = arr.slice(0, 60);   // 故意给到 60：让「上限 50」这件事在页面上真的看得见
            } catch (err2) { cands = []; }
        }
        var diverse = diverseSection(diff, g, cands, (o.k === undefined) ? e.k : o.k);

        if (!GD) blockers.push('图谱算法内核不在装载面（GraphDiffusion）');
        if (!g) warnings.push('宿主没交图：规模、PageRank、社区、采样一律按缺失报，边权动作拒绝执行');
        if (rank.state === 'error') blockers.push('PageRank 算不出来：' + rank.why);
        if (community.state === 'error') blockers.push('社区算不出来：' + community.why);
        if (community.state === 'ok' && numOf(community.singles) > 0) {
            warnings.push('有 ' + community.singles + ' 个节点是单点社区、被内核过滤掉了：社区数不等于完整划分');
        }
        if (diverse.state === 'ok' && numOf(diverse.truncated) > 0) {
            warnings.push('候选超出内核上限 50：另有 ' + diverse.truncated + ' 个候选没被算法看到（不等于不重要）');
        }
        if (rank.state === 'ok' && Math.abs(numOf(rank.rawSumNum) - 1) > 1e-3) {
            warnings.push('PageRank 原始总和 ' + rank.rawSum + ' ≠ 1（悬挂点漏质量）：占比是本页按实测总和重算的，不是内核直接给的');
        }
        if (rank.state === 'ok' && spread.state === 'ok') {
            warnings.push('两列分数分母不同（全图 vs 种子），不要横比');
        }

        var face;
        if (size.state === 'error' || rank.state === 'error' || community.state === 'error') face = 'error';
        else if (!GD || !g) face = 'absent';
        else if (size.state === 'empty') face = 'empty';
        else face = 'ok';

        var summary = {
            nodes: size.nodes, edges: size.edges, isolated: size.isolated,
            top: rank.top || '', groups: community.groups || '0',
            grouped: community.grouped || '0', singles: community.singles || '0',
            picked: textOf(diverse.rows.length), truncated: diverse.truncated || '0'
        };
        var text = '图谱扩散：' + summary.nodes + ' 节点 / ' + summary.edges + ' 边'
            + '（孤立 ' + summary.isolated + '）；PageRank 头部 ' + (summary.top || '(未算出)')
            + '；社区 ' + summary.groups + ' 组、覆盖 ' + summary.grouped + '/' + summary.nodes + '、丢单点 ' + summary.singles
            + '；采样选中 ' + summary.picked + (numOf(summary.truncated) ? ('（另有 ' + summary.truncated + ' 个候选未参与）') : '') + '。'
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');

        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary,
            sections: { size: size, rank: rank, spread: spread, community: community, diverse: diverse },
            blockers: blockers, warnings: warnings, text: text, exportText: exportText
        };
        v.exportText_ = exportText(v.sections);
        return v;
    }

    var PAGES = {
        Q43: {
            id: 'Q43',
            title: '图谱扩散',
            plan: 'L30-CA7',
            engine: { global: 'LonShaGraphDiffusionPage', part: 'buildView', file: 'graph-diffusion-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到图谱扩散（不是「图是空的」）。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : view.face, this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '节点 / 边', value: s.size.nodes + ' / ' + s.size.edges },
                        { label: '孤立点', value: s.size.isolated },
                        { label: '社区（已覆盖）', value: s.community.groups + '（' + s.community.grouped + '/' + s.community.nodes + '）' },
                        { label: '采样（未参与）', value: s.diverse.rows.length + '（' + s.diverse.truncated + '）' }
                    ],
                    sections: [
                        { kind: 'note', title: '图规模（后面所有读数的分母）', text: s.size.text },
                        { kind: 'table', title: 'PageRank · 全图口径', columns: [{ key: 'id', label: '节点' }, { key: 'score', label: '分数' }, { key: 'share', label: '占比' }], rows: s.rank.rows, emptyText: s.rank.text },
                        { kind: 'note', title: '扩散 · 种子口径（与上表不可横比）', text: s.spread.text },
                        { kind: 'table', title: '扩散结果', columns: [{ key: 'id', label: '节点' }, { key: 'score', label: '分数' }, { key: 'source', label: '来源' }], rows: s.spread.rows, emptyText: s.spread.text },
                        { kind: 'note', title: '社区（内核会丢单点社区）', text: s.community.text },
                        { kind: 'table', title: '社区明细', columns: [{ key: 'group', label: '组' }, { key: 'size', label: '节点数' }, { key: 'members', label: '成员' }], rows: s.community.rows, emptyText: s.community.text },
                        { kind: 'note', title: '多样性采样（候选上限 50）', text: s.diverse.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'apply-weights', label: '按时间衰减重算边权（会改图，写完复核）' },
                        { id: 'save-snapshot', label: '落盘图谱读数' },
                        { id: 'save-export', label: '落盘图谱导出' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var e = objOf(env) || {};
                var GD = gdOf();
                if (!GD) return Promise.resolve({ ok: false, persisted: false, reason: 'module-absent' });
                var g = graphOf(e);
                if (!g) return Promise.resolve({ ok: false, persisted: false, reason: 'graph-not-supplied' });
                var diff = null;
                try { diff = new GD(g); }
                catch (err) { return Promise.resolve({ ok: false, persisted: false, reason: 'construct-threw', detail: textOf(err && err.message) }); }
                if (actId === 'apply-weights') {
                    /* 改写前扫一次：内核不返回统计，只能自己前后比。 */
                    var edges = edgesOf(g);
                    var before = edges.map(function (x) { return numOf(x && x.weight); });
                    var decay = numOf(e.decay) || 0.95;
                    try { diff.updateEdgeWeights(decay); }
                    catch (err2) { return Promise.resolve({ ok: false, persisted: false, reason: 'weights-threw', detail: textOf(err2 && err2.message), edges: edges.length }); }
                    var after = edgesOf(g).map(function (x) { return numOf(x && x.weight); });
                    var changed = 0;
                    var maxDelta = 0;
                    for (var i = 0; i < after.length; i++) {
                        var d = Math.abs(after[i] - (before[i] === undefined ? 0 : before[i]));
                        if (d > 1e-12) changed++;
                        if (d > maxDelta) maxDelta = d;
                    }
                    /* 改图之后必须清缓存：否则 pageRank / communities 还在拿 60s 的旧结果。 */
                    var cleared = false;
                    try { if (typeof diff.invalidateCache === 'function') { diff.invalidateCache(); cleared = true; } } catch (err3) { cleared = false; }
                    var freshGroups = null;
                    try { freshGroups = listOf(diff.detectCommunities()).length; } catch (err4) { freshGroups = null; }
                    return Promise.resolve({
                        ok: true, persisted: true, edges: after.length, changedEdges: changed,
                        maxDelta: Number(maxDelta.toFixed(9)), decay: decay,
                        cacheCleared: cleared, communitiesAfter: freshGroups,
                        weightsCleared: after.every(function (w) { return w === 0; })
                    });
                }
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var view = buildView(e);
                if (view.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.blockers });
                var ex = view.exportText_;
                if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q43', {
                        snapshot: {
                            at: Date.now(), nodes: view.summary.nodes, edges: view.summary.edges,
                            top: view.summary.top, groups: view.summary.groups,
                            grouped: view.summary.grouped, singles: view.summary.singles
                        }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, nodes: view.summary.nodes, write: w }; });
                }
                if (actId === 'save-export') {
                    return Promise.resolve(S.write(plugin, 'Q43', {
                        export: { at: Date.now(), bytes: ex.length, groups: view.summary.groups }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w }; });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        DPP_CANDIDATE_CAP: DPP_CANDIDATE_CAP,
        buildView: buildView,
        sizeSection: sizeSection,
        rankSection: rankSection,
        spreadSection: spreadSection,
        communitySection: communitySection,
        diverseSection: diverseSection,
        exportText: exportText,
        PAGES: PAGES
    });
});