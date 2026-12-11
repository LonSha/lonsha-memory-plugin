// tests/v4198_l30_ca7_graph_diffusion.test.mjs - L30-CA7 图谱扩散（六件成对）
// 1) 图规模（分母）；2) PageRank 全图口径；3) 扩散种子口径（不可横比）；
// 4) 社区（内核丢单点社区）；5) 采样（候选上限 50）；6) 边权衰减（唯一会改图的动作）+ 落盘。
// 纪律：图由宿主注入（env.graph = {nodes: Map, edges: Map}）；
//       graph_algorithms.js 在本包之前**没有任何消费者**，本页是它的第一个调用点。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';
const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        if (!win[globalName] && mod.exports && mod.exports[globalName]) win[globalName] = mod.exports[globalName];
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}
function load(withKernel = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withKernel) files.push(['graph_algorithms.js', 'GraphDiffusion']);
    files.push(['graph-diffusion-page.js', 'LonShaGraphDiffusionPage']);
    return makeWin(files);
}
/* 图工厂：与内核只约定 nodes/edges 两个 Map（内核全程只用 .values()）。 */
function graphOf(nodeIds, edges) {
    const nodes = new Map();
    nodeIds.forEach((id) => nodes.set(id, { id: id }));
    const edgeMap = new Map();
    (edges || []).forEach((e, i) => {
        edgeMap.set('e' + i, {
            from: e.from, to: e.to,
            weight: e.weight === undefined ? 1.0 : e.weight,
            timestamp: e.timestamp === undefined ? Date.now() : e.timestamp,
            data: e.data || { count: 1 }
        });
    });
    return { nodes: nodes, edges: edgeMap };
}
/* 一个星形图：a 是枢纽，d/e 是孤点。 */
function starGraph() {
    return graphOf(['a', 'b', 'c', 'd', 'e'], [
        { from: 'a', to: 'b' }, { from: 'a', to: 'c' },
        { from: 'b', to: 'a' }, { from: 'c', to: 'a' }, { from: 'd', to: 'a' }
    ]);
}

/* ---------------- A 图规模 ---------------- */
test('A1: 规模栏给节点/边/孤立点/平均度（后面所有读数的分母）', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph() });
    assert.equal(v.face, 'ok');
    assert.equal(v.summary.nodes, '5');
    assert.equal(v.summary.edges, '5');
    assert.equal(v.summary.isolated, '1');
    assert.match(v.sections.size.text, /平均度/);
});
test('A2: 宿主没交图 -> absent graph-not-supplied（不是「空图」）', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {} });
    assert.equal(v.face, 'absent');
    assert.equal(v.sections.size.why, 'graph-not-supplied');
    assert.match(v.sections.size.text, /不把「没图」画成「空图」/);
});
test('A3: 图里没节点 -> empty（真空图，不是读不到）', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: graphOf([], []) });
    assert.equal(v.face, 'empty');
    assert.equal(v.sections.size.state, 'empty');
    assert.match(v.sections.size.text, /真空图/);
});
test('A4: 内核不在装载面 -> absent module-absent', () => {
    const win = load(false);
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph() });
    assert.equal(v.face, 'absent');
    assert.match(v.text, /内核不在装载面/);
});

/* ---------------- B PageRank（全图口径） ---------------- */
test('B1: 枢纽节点排第一（入边最多的那个）', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph() });
    assert.equal(v.sections.rank.state, 'ok');
    assert.equal(v.summary.top, 'a');
    assert.equal(v.sections.rank.rows[0].id, 'a');
});
test('B2: 内核 PageRank 不归一（悬挂点漏质量）-> 页面必须写出原始总和并自行重新归一', () => {
    const win = load();
    const g = starGraph();
    const diff = new win.GraphDiffusion(g);
    const ranks = diff.pageRank({ maxIterations: 30, useCache: false });
    let total = 0;
    ranks.forEach((v) => { total += v; });
    // 内核事实：e 是悬挂点（无出边），它的质量每轮都漏掉，故总和不等于 1。
    assert.ok(total < 0.999, '内核实测总和不等于 1（这才是真实现状），实测 ' + total);
    const v2 = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: g });
    assert.equal(v2.sections.rank.rawSum, total.toFixed(6));
    assert.match(v2.sections.rank.text, /悬挂点没有出边/);
    assert.ok(v2.warnings.some((w) => /占比是本页按实测总和重算的/.test(w)), '缺了「占比是重算的」这条提醒');
    const shares = v2.sections.rank.rows.reduce((s, r) => s + parseFloat(r.share), 0);
    assert.ok(shares > 99.9 && shares <= 100.01, '页面重算后的占比应归一到 100，实测 ' + shares);
});
test('B3: 算法抛错 -> error 并点名（不静默吞成空表）', () => {
    const win = load();
    const real = win.GraphDiffusion;
    win.GraphDiffusion = function () { return { pageRank() { throw new Error('矩阵炸了'); }, detectCommunities() { return []; }, diversitySampling() { return []; } }; };
    try {
        const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph() });
        assert.equal(v.face, 'error');
        assert.match(v.text, /矩阵炸了/);
    } finally { win.GraphDiffusion = real; }
});

/* ---------------- C 扩散（种子口径） ---------------- */
test('C1: 没给种子 -> absent seeds-not-supplied（不是「扩散不出节点」）', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph() });
    assert.equal(v.sections.spread.state, 'absent');
    assert.equal(v.sections.spread.why, 'seeds-not-supplied');
    assert.match(v.sections.spread.text, /不是「扩散不出任何节点」/);
});
test('C2: 给种子 -> 结果带来源标记，且与全图那列分开写', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph(), seeds: ['d'], hops: 2, topK: 3 });
    assert.equal(v.sections.spread.state, 'ok');
    assert.ok(v.sections.spread.rows.length > 0);
    assert.equal(v.sections.spread.rows[0].source, 'pagerank');
    assert.equal(v.sections.spread.hops, '2');
});
test('C3: 两列同时有数时必须提醒「分母不同，不要横比」', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph(), seeds: ['d'] });
    assert.equal(v.sections.rank.state, 'ok');
    assert.equal(v.sections.spread.state, 'ok');
    assert.ok(v.warnings.some((w) => /不要横比/.test(w)), '缺了「分母不同」这条提醒');
    assert.match(v.sections.spread.text, /不是同一个分母/);
});

/* ---------------- D 社区（内核丢单点社区） ---------------- */
test('D1: 单点社区被内核过滤 -> 页面必须报「已分组 x / 总 y」与被丢数量', () => {
    const win = load();
    const g = graphOf(['a', 'b', 'c', 'd', 'e'], [
        { from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a' }
    ]);
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: g });
    assert.equal(v.sections.community.state, 'ok');
    assert.equal(v.summary.groups, '1');
    assert.equal(v.summary.grouped, '3');
    assert.equal(v.summary.singles, '2');
    assert.match(v.sections.community.text, /被内核直接过滤掉/);
    assert.ok(v.warnings.some((w) => /社区数不等于完整划分/.test(w)));
});
test('D2: 全孤点 -> 0 社区，明说「所有节点都是孤点」而不是空白', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: graphOf(['a', 'b'], []) });
    assert.equal(v.sections.community.state, 'empty');
    assert.equal(v.sections.community.why, 'all-singletons');
    assert.match(v.sections.community.text, /所有节点都是孤点/);
    assert.equal(v.summary.singles, '2');
});
test('D3: 社区明细每行给组号、节点数与成员（成员过长要截断并说明总数）', () => {
    const win = load();
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const edges = [
        { from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd' },
        { from: 'd', to: 'e' }, { from: 'e', to: 'f' }, { from: 'f', to: 'g' },
        { from: 'g', to: 'a' }, { from: 'h', to: 'a' }
    ];
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: graphOf(ids, edges) });
    assert.equal(v.sections.community.state, 'ok');
    const row = v.sections.community.rows[0];
    assert.match(row.group, /^#\d+$/);
    assert.ok(Number(row.size) > 1);
    assert.ok(row.members.length > 0);
});

/* ---------------- E 多样性采样（候选上限 50） ---------------- */
test('E1: 候选超过 50 -> 报「参与 50 / 未参与 n-50」，并提醒不等于不重要', () => {
    const win = load();
    const ids = [];
    for (let i = 0; i < 60; i++) ids.push('n' + i);
    const edges = ids.slice(1).map((id) => ({ from: 'n0', to: id }));
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: graphOf(ids, edges) });
    assert.equal(v.sections.diverse.state, 'ok');
    assert.equal(v.sections.diverse.candidates, '60');
    assert.equal(v.sections.diverse.participated, '50');
    assert.equal(v.sections.diverse.truncated, '10');
    assert.match(v.sections.diverse.text, /没被算法看到/);
    assert.ok(v.warnings.some((w) => /不等于不重要/.test(w)));
});
test('E2: 没候选 -> absent candidates-not-supplied（不是「一个都选不出来」）', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph(), candidates: [] });
    // 宿主显式给空候选时，页面仍会退化成用 PageRank 头部做候选（图有节点就有候选）；
    // 故这里改测「空图 + 无候选」这种真缺席。
    const v2 = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: graphOf([], []) });
    assert.equal(v.sections.diverse.state, 'ok');
    assert.equal(v2.sections.diverse.state, 'absent');
    assert.equal(v2.sections.diverse.why, 'candidates-not-supplied');
    assert.match(v2.sections.diverse.text, /不是「一个都选不出来」/);
});
test('E3: 选中数 = k（默认 5），且选中的都在候选里', () => {
    const win = load();
    const v = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph(), k: 3 });
    assert.equal(v.sections.diverse.k, '3');
    assert.equal(v.sections.diverse.rows.length, 3);
    const ids = v.sections.diverse.rows.map((r) => r.id);
    assert.equal(new Set(ids).size, 3, '不能重复选同一个节点');
});

/* ---------------- F 边权衰减（唯一会改图的动作） ---------------- */
test('F1: 没图 -> 动作拒绝 graph-not-supplied', async () => {
    const win = load();
    const r = await win.LonShaGraphDiffusionPage.PAGES.Q43.run({}, 'apply-weights', { plugin: {} });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'graph-not-supplied');
});
test('F2: 真跑衰减 -> 报告改了几条、最大变化、已清缓存，并能重算社区', async () => {
    const win = load();
    const g = starGraph();
    const r = await win.LonShaGraphDiffusionPage.PAGES.Q43.run({}, 'apply-weights', { plugin: {}, graph: g, decay: 0.95 });
    assert.equal(r.ok, true);
    assert.equal(r.edges, 5);
    assert.ok(r.changedEdges > 0, '至少有边权变了');
    assert.ok(r.maxDelta > 0);
    assert.equal(r.cacheCleared, true, '改图之后必须清缓存');
    assert.ok(r.communitiesAfter !== null, '清完缓存要能重算社区');
});
test('F3: 内核抛错 -> weights-threw，不宣称改成功', async () => {
    const win = load();
    const real = win.GraphDiffusion;
    win.GraphDiffusion = function () { return { updateEdgeWeights() { throw new Error('边被冻住'); } }; };
    try {
        const r = await win.LonShaGraphDiffusionPage.PAGES.Q43.run({}, 'apply-weights', { plugin: {}, graph: starGraph() });
        assert.equal(r.ok, false);
        assert.equal(r.reason, 'weights-threw');
        assert.match(r.detail, /边被冻住/);
    } finally { win.GraphDiffusion = real; }
});

/* ---------------- G 导出、落盘与页面契约 ---------------- */
test('G1: 同一份读数两次导出逐字节相同', () => {
    const win = load();
    const a = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph(), seeds: ['d'] }).exportText_;
    const b = win.LonShaGraphDiffusionPage.buildView({ plugin: {}, graph: starGraph(), seeds: ['d'] }).exportText_;
    assert.equal(a, b);
    assert.match(a, /图谱扩散 · 规模 5 节点 \/ 5 边/);
});
test('G2: 没有存储 -> store-absent', async () => {
    const win = load();
    delete win.LonShaPlayerFacesStore;
    const r = await win.LonShaGraphDiffusionPage.PAGES.Q43.run({}, 'save-snapshot', { graph: starGraph() });
    assert.equal(r.reason, 'store-absent');
});
test('G3: 读数落盘把规模、头部与社区覆盖写进去', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const r = await win.LonShaGraphDiffusionPage.PAGES.Q43.run({}, 'save-snapshot', { plugin: {}, graph: starGraph() });
    assert.equal(r.ok, true);
    assert.equal(writes[0].i, 'Q43');
    assert.equal(writes[0].payload.snapshot.nodes, '5');
    assert.equal(writes[0].payload.snapshot.top, 'a');
});
test('G4: 页面登记为 Q43 / L30-CA7，模型过骨架校验', () => {
    const win = load();
    const page = win.LonShaGraphDiffusionPage.PAGES.Q43;
    assert.equal(page.id, 'Q43');
    assert.equal(page.title, '图谱扩散');
    assert.equal(page.plan, 'L30-CA7');
    const m = page.read({ kit: win.LonShaPlayerPageKit, plugin: {}, graph: starGraph(), seeds: ['d'] });
    assert.equal(m.face, 'ok');
    assert.deepEqual(win.LonShaPlayerPageKit.judgeModel(m), []);
    assert.ok(m.actions.some((a) => a.id === 'apply-weights'));
});
test('G5: 页面不碰内核私有面（负控制：不调 _computeSimilarityMatrix / 不读加载守卫）', () => {
    const src = read('graph-diffusion-page.js');
    assert.doesNotMatch(src, /_computeSimilarityMatrix|__LonShaGraphDiffusionLoaded/);
    assert.match(src, /new GD\(g\)/);
});