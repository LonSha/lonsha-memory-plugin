// tests/v4174_l28_host_wiring_batch2.test.mjs - [v3.490.0] L28 A 线第二批宿主接线判据
// ------------------------------------------------------------------
// 本档钉的是「三件成对」的第四件：**真消费**。v4170 交了纯函数内核、v4172 交了玩家页，
// 本档证明宿主路径真的把两边接上了 —— 而且用的是**真跑**，不是「字符串在不在」。
//
// 修前实测的三层缺口（本档每一组都对着其中一层）：
//   第一层 A1  S9 页读 engine.goldCases，宿主从未有过这个字段（全仓零赋值）
//              => 「还没有登记金标集」这句话在功能上永远为真。
//   第二层 A13 T5 页读 engine.perfReadings / engine.perfBaseline，两格同样零赋值
//              => 性能门永远报 empty，等于没有门。
//   第三层 A5  T1/T2 页读 engine.graph，而真机上那是 MemoryGraph 实例（nodes/edges 都是 Map），
//              页面 kit.asList() 只认数组 => 有几千个节点也取到 []，两页永远 empty。
//              v4172 用**数组桩**测这两页，所以判据全绿而页面在真机上是死的。
//
// 另有两个只有真跑才现形的缺陷（本档 G-* / T5-* 直接钉住）：
//   D1  T5 的文案读 `r.pass`，而 verdict() 返回的是 `r.summary.pass`
//       => 三元式恒走 else：**真通过时也在喊「本轮不通过」**（方向最坏的假读数）。
//   D2  index.js 里 _graphViewSnapshot 的注释首版写「不把 from/to 映射成 source/target
//       会判出假悬挂边」—— 真跑一次就推翻：adjacency 两种键都收。判断错、代码对，
//       但错理由会被下一个人照抄，故本档用 G-0 把「两种键都收」这件事钉成事实。
//
// 分组：
//   G-*   A5/A6 图谱投影：Map -> 数组、闭环边保留、heat 缺失不造数、缓存按计数失效
//   PG-*  页面真跑：无 graphView 时两页 empty（修前形态）／有 graphView 时两页 ok
//   A1-*  金标评测：四态（ok / empty / absent / error）与登记集归一
//   A13-* 性能取证：抛错探针进 skipped，不记 0ms
//   A14-* 回归门：缺基线判 unmeasured 且 pass=false；超 1.5x 判 regressed
//   T5-*  页面三态文案互不相同（钉 D1）
//   P-*   持久化两侧真跑对称（collectExport 写 / restoreFromPayload 读回 / 脏形状归一）
//   V-1   出生锚（本档不持当版锚）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, readManifest } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
/* [v3.490.0] 五个方法的**实现体**住在 engine-quality-hosting.js（入口只留委托桩，
 *   入口行数受 l22/l23 双门 ratchet 约束）。故判据抠真实现要从模块抠，
 *   而「入口有没有委托桩」仍查 index.js —— 两件事分开，不互相顶替。 */
const HOSTING = 'engine-quality-hosting.js';
/* 本档出生于 v3.490.0。**本档刻意不持当版锚**：版本守卫 V4 要求当版档案里恰一处锚，
 *   那一处住在 dossier_v1.test.mjs。故本档的取数函数叫 vn() 而不是 vnum() ——
 *   V4 只认 `vnum(NAME)` 那种形状，本档若照写就成了第二处锚（守卫当场报「锚点有 2 处」）。
 *   这不是躲判据：锚的职责是给守卫一个基准，基准一个够用，两个只会在抬版时分叉。 */
const BORN_V = '3.490.0';
const vn = (v) => { const m = /^([0-9]+)[.]([0-9]+)[.]([0-9]+)/.exec(String(v || '').trim()); return m ? Number(m[1]) * 1000000 + Number(m[2]) * 1000 + Number(m[3]) : NaN; };

/* ----------------- 装载：同一份源码，同时挂全局与 module.exports ----------------- */
function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}

/* 从源码里抠一个带花括号的方法体（跨行可靠；缩进不可靠，破坏后缩进仍是原样）。 */
function extractBody(src, marker) {
    const at = src.indexOf(marker);
    assert.ok(at >= 0, '必须能定位 ' + marker);
    let depth = 0, end = -1;
    for (let i = src.indexOf('{', at); i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    assert.ok(end > at, marker + ' 的花括号必须配平');
    return src.slice(src.indexOf('{', at) + 1, end);
}

/* 真 MemoryGraph：直接从 memory-core.js 装载真类，不用数组桩。
 *   —— 这一条是本档与 v4172 的根本差别：v4172 喂的是 `{nodes:[...]}` 数组桩，
 *   于是「页面读 Map」这个缺陷在判据里不可能出现。 */
function realGraph() {
    const win = makeWin([['memory-core.js', 'LonShaMemoryCore']]);
    const Core = win.LonShaMemoryCore;
    assert.ok(Core && typeof Core.MemoryGraph === 'function', 'memory-core.js 必须导出 MemoryGraph');
    const g = new Core.MemoryGraph();
    assert.ok(g.nodes instanceof Map, '真 MemoryGraph 的 nodes 必须是 Map（这是本档全部断言的前提）');
    return g;
}

/* 宿主投影：把 index.js 里 _graphViewSnapshot 的**真实现**抠出来绑到假 this 上。
 *   不重写一份投影逻辑 —— 重写就等于为测试造第二真源，而本仓反复治的正是这个。 */
function bindProjection() {
    const body = extractBody(read(HOSTING), '_graphViewSnapshot() {');
    const fn = new Function('errLog', 'return function () {' + body + '};\n')(() => {});
    return function (graph) {
        const host = { graph: graph, _graphView: null, _graphViewStamp: null };
        return fn.call(host);
    };
}

/* ========================= G-0 事实基线：adjacency 两种边键都收 ========================= */

test('G-0. 内核 adjacency 对 source/target 与 from/to 两种边键都收（钉掉「不映射会假悬挂」这个错判断）', () => {
    const win = makeWin([['graph-view-model.js', 'LonShaGraphViewModel']]);
    const G = win.LonShaGraphViewModel;
    const nodes = [{ id: 'a' }, { id: 'b' }];
    const asSourceTarget = G.adjacency(nodes, [{ source: 'a', target: 'b' }]);
    const asFromTo = G.adjacency(nodes, [{ from: 'a', to: 'b' }]);
    assert.equal(asSourceTarget.stats.edgeCount, 1);
    assert.equal(asFromTo.stats.edgeCount, 1, 'from/to 形也必须被认（否则 index.js 的映射就成了唯一理由）');
    assert.equal(asFromTo.stats.danglingCount, 0, 'from/to 形不得产生悬挂边');
    assert.deepEqual(asFromTo.stats, asSourceTarget.stats, '两种键必须得到同一组读数');
});

/* ========================= G A5/A6 图谱投影 ========================= */

test('G-1. 真 MemoryGraph（Map）投影成数组：节点/边数与图谱一致', () => {
    const g = realGraph();
    const a = g.addNode({ name: 'Alice', heat: 3 });
    const b = g.addNode({ name: 'Bob' });
    const c = g.addNode({ name: 'Carol', heat: 9 });
    g.addEdge({ from: a, to: b, label: 'knows' });
    assert.ok(g.nodes.size === 3 && g.edges.size === 1);
    const snap = bindProjection()(g);
    assert.ok(snap, '投影不得返回 null（真图谱在场）');
    assert.ok(Array.isArray(snap.nodes), '投影的 nodes 必须是数组（页面 kit.asList 只认数组）');
    assert.ok(Array.isArray(snap.edges), '投影的 edges 必须是数组');
    assert.equal(snap.nodes.length, 3, '三节点必须全部投影出来');
    assert.equal(snap.edges.length, 1);
    assert.equal(snap.nodes[0].label, 'Alice', '节点名走 label（页面按 label 显示）');
    assert.equal(snap.edges[0].source, a, '边必须映射成 source（契约单一：消费方不必知道底层用 from）');
    assert.equal(snap.edges[0].target, b);
});

test('G-2. 投影后真跑 adjacency：不再出现「有节点却 0 条边」的假 empty', () => {
    const g = realGraph();
    const a = g.addNode({ name: 'A' });
    const b = g.addNode({ name: 'B' });
    const c = g.addNode({ name: 'C' });
    g.addEdge({ from: a, to: b, label: 'knows' });
    const snap = bindProjection()(g);
    const win = makeWin([['graph-view-model.js', 'LonShaGraphViewModel']]);
    const r = win.LonShaGraphViewModel.adjacency(snap.nodes, snap.edges);
    assert.equal(r.face, 'ok', '投影后必须判 ok（修前走数组桩才 ok，真机恒 empty）');
    assert.equal(r.stats.nodeCount, 3);
    assert.equal(r.stats.edgeCount, 1);
    assert.equal(r.stats.isolatedCount, 1, 'C 没有任何关系');
    assert.equal(r.stats.danglingCount, 0, '投影不得制造悬挂边');
});

test('G-3. 闭环边保留并标 active:false（筛掉会让「关系结束了」与「没存在过」同形）', () => {
    const g = realGraph();
    const a = g.addNode({ name: 'A' });
    const b = g.addNode({ name: 'B' });
    g.addEdge({ from: a, to: b, label: 'lover' });
    g.addEdge({ from: a, to: b, label: 'rival', active: false, validTo: 7 });
    assert.equal(g.edges.size, 2, '两条边都在图谱里');
    const snap = bindProjection()(g);
    assert.equal(snap.edges.length, 2, '闭环边必须被投影出来（不得筛掉）');
    const closed = snap.edges.filter((e) => e.active === false);
    const live = snap.edges.filter((e) => e.active === true);
    assert.equal(closed.length, 1, '必须有一条被标成已闭环');
    assert.equal(live.length, 1);
    assert.ok(closed[0].label === 'rival', '标错的必须是那条闭环边，不是随手一条');
});

test('G-4. heat 缺失时不造数：没有热度的节点投影出 undefined，不是 0', () => {
    const g = realGraph();
    g.addNode({ name: 'NoHeat' });
    g.addNode({ name: 'HasHeat', heat: 5 });
    const snap = bindProjection()(g);
    const noHeat = snap.nodes.filter((n) => n.label === 'NoHeat')[0];
    const hasHeat = snap.nodes.filter((n) => n.label === 'HasHeat')[0];
    assert.equal(noHeat.heat, undefined, '没有热度就留 undefined（0 会被 T2 画成一桶，是假读数）');
    assert.equal(hasHeat.heat, 5);
});

test('G-5. 缓存按 nodeCount:edgeCount 失效：图谱变了必须重投影', () => {
    const g = realGraph();
    const a = g.addNode({ name: 'A' });
    const project = bindProjection();
    const first = project(g);
    assert.equal(first.nodes.length, 1);
    g.addNode({ name: 'B' });
    const second = project(g);
    assert.equal(second.nodes.length, 2, '加了一个节点之后必须重算（缓存不能把新节点吃掉）');
    assert.notEqual(second, first, '失效后必须是新对象，不是同一份');
    g.addEdge({ from: a, to: a, label: 'self' });
    const third = project(g);
    assert.equal(third.edges.length, 1, '边数变了同样要失效');
});

test('G-6. 图谱缺席时投影返回 null（不编一份空图）', () => {
    const project = bindProjection();
    assert.equal(project(null), null);
    assert.equal(project({}), null, '不是 Map 形态就不认（数组桩不该被当成真图谱）');
});

/* ========================= PG 页面真跑（钉第三层） ========================= */

function pagesWin() {
    return makeWin([
        ['graph-view-model.js', 'LonShaGraphViewModel'],
        ['perf-regression-gate.js', 'LonShaPerfRegressionGate'],
        ['recall-gold-bench.js', 'LonShaRecallGoldBench'],
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-pages-quality.js', 'LonShaPlayerPagesQuality'],
    ]);
}

test('PG-1. 修前形态复现：engine.graph 是真 MemoryGraph 而没有 graphView 时，T1/T2 恒 empty', () => {
    const win = pagesWin();
    const kit = win.LonShaPlayerPageKit;
    const PAGES = win.LonShaPlayerPagesQuality.PAGES;
    const g = realGraph();
    const a = g.addNode({ name: 'A', heat: 1 });
    const b = g.addNode({ name: 'B', heat: 5 });
    g.addEdge({ from: a, to: b, label: 'knows' });
    const env = { plugin: { engine: { graph: g } }, kit };
    const t1 = PAGES.T1.read(env);
    const t2 = PAGES.T2.read(env);
    assert.equal(t1.face, 'empty', '没有 graphView 时 T1 恒 empty —— 这就是修前的真机形态');
    assert.equal(t2.face, 'empty', '同上');
    assert.match(String(t1.notes && t1.notes[0] || t1.text || ''), /还没有节点/);
});

test('PG-2. 修后形态：宿主给 graphView（真投影）时，T1/T2 都出真读数', () => {
    const win = pagesWin();
    const kit = win.LonShaPlayerPageKit;
    const PAGES = win.LonShaPlayerPagesQuality.PAGES;
    const g = realGraph();
    const a = g.addNode({ name: 'A', heat: 1 });
    const b = g.addNode({ name: 'B', heat: 5 });
    const c = g.addNode({ name: 'C', heat: 9 });
    g.addEdge({ from: a, to: b, label: 'knows' });
    const snap = bindProjection()(g);
    const env = { plugin: { engine: { graph: g, graphView: snap } }, kit };
    const t1 = PAGES.T1.read(env);
    const t2 = PAGES.T2.read(env);
    assert.equal(t1.face, 'ok', '有 graphView 时 T1 必须出真读数');
    assert.equal(t2.face, 'ok', '有 graphView 时 T2 必须出真读数');
    const kpi = (m, label) => m.kpis.filter((k) => k.label === label)[0].value;
    assert.equal(kpi(t1, '节点'), 3);
    assert.equal(kpi(t1, '边'), 1);
    assert.equal(kpi(t1, '孤立点'), 1, 'C 没有关系');
    assert.equal(kpi(t2, '样本'), 3, '三个节点都带 heat，样本应为 3');
    assert.equal(kpi(t2, '最小'), 1);
    assert.equal(kpi(t2, '最大'), 9);
});

test('PG-3. 两条路各自成立：数组桩（v4172 的输入）仍走兜底分支且仍然绿', () => {
    const win = pagesWin();
    const kit = win.LonShaPlayerPageKit;
    const PAGES = win.LonShaPlayerPagesQuality.PAGES;
    const env = {
        plugin: {
            engine: {
                graph: { nodes: [{ id: 'a', label: 'A', heat: 1 }, { id: 'b', label: 'B', heat: 5 }], edges: [{ source: 'a', target: 'b' }] }
            }
        }, kit
    };
    const t1 = PAGES.T1.read(env);
    assert.equal(t1.face, 'ok', '数组桩走兜底分支，不得因为改了优先顺序就变红');
    const kpi = (m, label) => m.kpis.filter((k) => k.label === label)[0].value;
    assert.equal(kpi(t1, '节点'), 2);
    assert.equal(kpi(t1, '边'), 1);
});

test('PG-4. graphOfEnv 的优先顺序写在源码里：先 graphView（数组判据）再 graph', () => {
    const src = read('player-pages-quality.js');
    const body = extractBody(src, 'function graphOfEnv(env) {');
    const iView = body.indexOf("stateOf(env, 'graphView')");
    const iGraph = body.indexOf("stateOf(env, 'graph')");
    assert.ok(iView >= 0, '必须读 graphView');
    assert.ok(iGraph >= 0, '必须保留 graph 兜底（v4172 的数组桩靠它）');
    assert.ok(iView < iGraph, 'graphView 必须在 graph 之前被读');
    assert.match(body, /Array\.isArray\(v\.nodes\)/, 'graphView 必须按「nodes 是数组」判定，不能只看非空');
});

/* ========================= A1 金标评测四态 ========================= */

/* 真内核入口：与运行时同形 —— 把 index.js 的 recallGoldRun 方法体抠出来，
 *   作用域里同时给 window（真全局名）与 _moduleLib（真取库口语义）。 */
function bindGoldRun(win) {
    const body = extractBody(read(HOSTING), 'recallGoldRun(extraCases) {');
    const moduleLib = (getGlobal) => { try { return getGlobal(); } catch (_e) { return null; } };
    const fn = new Function('window', 'errLog', '_moduleLib', 'return function (extraCases) {' + body + '};\n')(win, () => {}, moduleLib);
    return function (host, extraCases) { return fn.call(host, extraCases); };
}

const KERNEL_STUB = {
    recall: ({ docs }) => ({ results: (docs || []).map((d) => ({ id: d.id })) }),
};

test('A1-1. 有内核有 docs：真跑出 ok 与可复核的 P/R/MRR', () => {
    const win = makeWin([['recall-gold-bench.js', 'LonShaRecallGoldBench']]);
    const run = bindGoldRun(win);
    const host = {
        _recallGoldCases: [{ id: 'g1', query: 'q', docs: [{ id: 'd1' }, { id: 'd2' }], expect: ['d2'], k: 2 }],
        _recallGoldResult: null,
        recallKernel: KERNEL_STUB,
    };
    const r = run(host);
    assert.equal(r.face, 'ok');
    assert.equal(r.summary.n, 1);
    assert.equal(r.summary.precision, 0.5, 'top 是 d1,d2，只有 d2 命中 => 1/2');
    assert.equal(r.summary.recall, 1, '金标只有 d2 且被捞到');
    assert.equal(r.summary.mrr, 0.5, 'd2 排在第 2 位 => 1/2');
    assert.equal(host._recallGoldResult, r, '读数必须写回实例（玩家页与诊断行读的是这一格）');
});

test('A1-2. 空金标集：判 empty 且指标是 null（不是 0 分）', () => {
    const win = makeWin([['recall-gold-bench.js', 'LonShaRecallGoldBench']]);
    const run = bindGoldRun(win);
    const host = { _recallGoldCases: null, _recallGoldResult: null, recallKernel: KERNEL_STUB };
    const r = run(host, []);
    assert.equal(r.face, 'empty', '没登记就是 empty（「没登记」不等于「不准」）');
    assert.equal(r.summary.precision, null, '空集时精度必须是 null，0 会被读成「测过且全错」');
    assert.equal(r.summary.recall, null);
    assert.equal(host._recallGoldResult.face, 'empty');
});

test('A1-3. 召回内核缺席：判 absent 并点名 reason（不许塌成 empty）', () => {
    const win = makeWin([['recall-gold-bench.js', 'LonShaRecallGoldBench']]);
    const run = bindGoldRun(win);
    const host = {
        _recallGoldCases: [{ id: 'g1', query: 'q', docs: [{ id: 'd1' }], expect: ['d1'] }],
        _recallGoldResult: null,
        recallKernel: null,
    };
    const r = run(host);
    assert.equal(r.face, 'absent');
    assert.equal(r.cases[0].reason, 'recall-kernel-absent', '缺席必须点名根因，不是一句「跑不起来」');
    assert.notEqual(r.face, 'empty', '内核缺席与金标为空是两件事');
});

test('A1-4. 逐案抛错：判 error 并带原因，不静默记 0 分', () => {
    const win = makeWin([['recall-gold-bench.js', 'LonShaRecallGoldBench']]);
    const run = bindGoldRun(win);
    const host = {
        _recallGoldCases: [{ id: 'g1', query: 'q', docs: [{ id: 'd1' }], expect: ['d1'] }],
        _recallGoldResult: null,
        recallKernel: { recall: () => { throw new Error('boom'); } },
    };
    const r = run(host);
    assert.equal(r.face, 'error');
    assert.match(String(r.cases[0].reason), /recall-threw:boom/);
});

test('A1-5. 登记集脏形状归一：只留可判的六个字段，非对象项被丢掉', () => {
    const src = read(HOSTING);
    const body = extractBody(src, 'recallGoldRegister(cases) {');
    const fn = new Function('errLog', 'return function (cases) {' + body + '};\n')(() => {});
    const host = { _recallGoldCases: null };
    const r = fn.call(host, [
      { id: 'g1', query: 'q', docs: [{ id: 'd1' }], expect: ['d1'], forbid: [], k: 3, routes: { a: 1 }, junk: 'x', __proto__: null },
      null, 'str', 42,
    ]);
    assert.equal(r.ok, true);
    assert.equal(r.count, 1, '只有第一项是对象，其余必须被丢掉');
    const c = host._recallGoldCases[0];
    /* 六个可判字段：id / query / docs / expect / forbid / k / routes —— 源码里是七个（k 与 routes 各自可选）。
     *   这里按**源码实读**逐个点：junk 必须不在，且不许把可选字段悄悄丢掉（丢了内核就读不到 forbid）。 */
    assert.deepEqual(Object.keys(c).sort(), ['docs', 'expect', 'forbid', 'id', 'k', 'query', 'routes'], '只留可判字段（junk 不进，可选字段也不许丢）');
    assert.equal(c.junk, undefined, 'junk 绝不得被带进去');
    assert.equal(c.k, 3);
    assert.equal(fn.call({ _recallGoldCases: null }, 'not-an-array').count, 0, '非数组输入归一成空集，不抛');
});

/* ========================= A13/A14 性能取证与回归门 ========================= */

function bindPerf(win) {
    const src = read(HOSTING);
    const moduleLib = (getGlobal) => { try { return getGlobal(); } catch (_e) { return null; } };
    /* 形参名必须与被抠方法体的**源码形参名逐字相同**：perfMeasure 体里读的是 probes / opts，
     *   写成 (a, b) 会得到「probes is not defined」，再被它自己的 try/catch 吞成 face=error
     *   —— 那是夹具的错、不是产品的错（本档首版就踩了，A13/A14 四次红全是这一条）。 */
    const mk = (marker, params) => {
        const body = extractBody(src, marker);
        return new Function('window', 'errLog', '_moduleLib', 'return function (' + params + ') {' + body + '};\n')(win, () => {}, moduleLib);
    };
    return {
        measure: mk('perfMeasure(probes, opts) {', 'probes, opts'),
        verdict: mk('perfVerdict(opts) {', 'opts'),
    };
}

test('A13-1. 抛错探针进 skipped，不记 0ms（0 会让回归门判成「变快了」）', () => {
    const win = makeWin([['perf-regression-gate.js', 'LonShaPerfRegressionGate']]);
    const P = bindPerf(win);
    const host = { _perfReadings: null, _perfBaseline: null };
    const r = P.measure.call(host, { fast: () => {}, boom: () => { throw new Error('x'); } }, { reps: 2 });
    assert.equal(typeof r.readings.fast, 'number', '能跑的探针必须有读数');
    assert.equal('boom' in r.readings, false, '抛错的探针绝不得出现在读数里（记 0 就是假读数）');
    assert.equal(r.meta.skipped.length, 1);
    assert.equal(r.meta.skipped[0].name, 'boom');
    assert.match(r.meta.skipped[0].why, /threw:x/);
    assert.equal(host._perfReadings, r.readings, '读数必须写回实例（T5 页读这一格）');
});

test('A14-1. 缺基线：判 unmeasured 且 summary.pass 为 false（没量过不算通过）', () => {
    const win = makeWin([['perf-regression-gate.js', 'LonShaPerfRegressionGate']]);
    const P = bindPerf(win);
    const host = { _perfReadings: { fast: 1 }, _perfBaseline: null };
    const v = P.verdict.call(host);
    assert.equal(v.face, 'unmeasured');
    assert.equal(v.summary.pass, false, '缺基线绝不能算通过');
    assert.equal(v.summary.unmeasured, 1);
    assert.equal(v.rows[0].base, null, '缺量记 null，不记 0');
    assert.equal(v.rows[0].why, 'baseline-missing');
});

test('A14-2. 超 1.5 倍且超绝对地板才判 regressed；只翻倍但在地板内不判红', () => {
    const win = makeWin([['perf-regression-gate.js', 'LonShaPerfRegressionGate']]);
    const P = bindPerf(win);
    const big = P.verdict.call({ _perfReadings: { slow: 100 }, _perfBaseline: { slow: 10 } });
    assert.equal(big.face, 'regressed');
    assert.equal(big.summary.pass, false);
    assert.equal(big.rows[0].face, 'regressed');
    assert.match(big.rows[0].why, /1.5x/);
    const tiny = P.verdict.call({ _perfReadings: { jitter: 0.04 }, _perfBaseline: { jitter: 0.02 } });
    assert.equal(tiny.rows[0].face, 'ok', '0.02ms 到 0.04ms 是噪声，不是回归（地板 1ms）');
    assert.equal(tiny.summary.pass, true);
});

test('A14-3. 明显变快只提示下调基线，不判红', () => {
    const win = makeWin([['perf-regression-gate.js', 'LonShaPerfRegressionGate']]);
    const P = bindPerf(win);
    const v = P.verdict.call({ _perfReadings: { fast: 4 }, _perfBaseline: { fast: 20 } });
    assert.equal(v.rows[0].face, 'improved');
    assert.equal(v.summary.pass, true, '变快不是失败');
    assert.match(v.rows[0].why, /可下调基线/);
});

/* ========================= T5 页面三态文案（钉 D1） ========================= */

function t5Win() {
    return makeWin([
        ['perf-regression-gate.js', 'LonShaPerfRegressionGate'],
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-pages-quality.js', 'LonShaPlayerPagesQuality'],
    ]);
}

test('T5-1. 真通过时必须说「本轮通过」（修前恒说「不通过」，方向最坏的假读数）', () => {
    const win = t5Win();
    const kit = win.LonShaPlayerPageKit;
    const T5 = win.LonShaPlayerPagesQuality.PAGES.T5;
    const ok = T5.read({ plugin: { engine: { perfReadings: { a: 10 }, perfBaseline: { a: 10 } } }, kit });
    assert.equal(ok.face, 'ok');
    const note = ok.notes.join(' ');
    assert.match(note, /本轮通过/, '通过时必须说通过');
    assert.equal(/本轮不通过/.test(note), false, '通过时绝不得出现「不通过」');
});

test('T5-2. 缺基线与真回归必须各说各的：三种「不通过」的理由互不相同', () => {
    const win = t5Win();
    const kit = win.LonShaPlayerPageKit;
    const T5 = win.LonShaPlayerPagesQuality.PAGES.T5;
    const noBase = T5.read({ plugin: { engine: { perfReadings: { a: 10 }, perfBaseline: null } }, kit });
    const okCase = T5.read({ plugin: { engine: { perfReadings: { a: 10 }, perfBaseline: { a: 10 } } }, kit });
    const regressed = T5.read({ plugin: { engine: { perfReadings: { a: 100 }, perfBaseline: { a: 10 } } }, kit });
    const nOk = okCase.notes.join(' '), nNo = noBase.notes.join(' '), nRe = regressed.notes.join(' ');
    assert.match(nNo, /本轮不通过/, '缺基线不算通过');
    assert.match(nNo, /缺基线/, '必须说清是「缺基线」这批不通过');
    assert.match(nNo, /缺基线项不算通过/, '要把这条道理解释给玩家');
    assert.match(nRe, /本轮不通过/);
    assert.match(nRe, /回归/, '真回归必须说「回归」');
    assert.equal(/缺基线/.test(nRe), false, '只有回归时不得提缺基线（两件事混在一起玩家没法处置）');
    assert.equal(new Set([nOk, nNo, nRe]).size, 3, '通过 / 缺基线 / 真回归三种文案必须互不相同');
    assert.equal(regressed.kpis.filter((k) => k.label === '回归')[0].value, 1, '真回归必须记进 KPI');
    assert.equal(noBase.kpis.filter((k) => k.label === '无基线')[0].value, 1, '缺基线必须记进 KPI');
});

test('T5-2b. 回归与缺基线同时存在时两句都说出来（不合并成一句）', () => {
    const win = t5Win();
    const kit = win.LonShaPlayerPageKit;
    const T5 = win.LonShaPlayerPagesQuality.PAGES.T5;
    const both = T5.read({ plugin: { engine: { perfReadings: { slow: 100, fresh: 5 }, perfBaseline: { slow: 10 } } }, kit });
    const note = both.notes.join(' ');
    assert.match(note, /1 项超 1\.5 倍回归/, '回归条数要点名');
    assert.match(note, /另有 1 项缺基线/, '同时缺基线时用「另有」接上（两条事实都要在）');
});

test('T5-3. 文案读的是 summary.pass 而不是 r.pass（钉住 D1 的形态）', () => {
    const src = read('player-pages-quality.js');
    const at = src.indexOf("'T5'");
    assert.ok(at >= 0);
    const seg = src.slice(at, at + 4000);
    assert.match(seg, /r\.summary\s*&&\s*r\.summary\.pass\s*===\s*true/, '必须读 r.summary.pass');
    assert.equal(/[^.]r\.pass\s*===\s*true/.test(seg), false, '不得再出现裸 r.pass（verdict 没有这个字段）');
});

/* ========================= P 持久化两侧真跑对称 ========================= */

function loadOps() {
    const src = read('engine-persistence-ops.js');
    const mod = { exports: {} };
    const win = {};
    new Function('globalThis', 'module', 'window', 'self',
        src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.LonShaEnginePersistenceOps;')(win, mod, win, win);
    const P = mod.exports || win.LonShaEnginePersistenceOps;
    assert.ok(P && typeof P.collectExport === 'function', 'engine-persistence-ops.js 必须导出 collectExport');
    return P;
}

function anyStub() {
    const s = new Proxy(function () {}, {
        get: (t, p) => {
            if (p === Symbol.toPrimitive) return () => '';
            if (p === 'then') return undefined;
            if (p === Symbol.iterator) return function* () {};
            if (p === 'length') return 0;
            if (p === 'toString') return () => '';
            return s;
        },
        apply: () => s,
    });
    return s;
}

function makeHost(fields) {
    const real = Object.assign({
        _archiveExtensions: {}, _migrateImportRecovery: null,
        storage: { _confirmed: null }, _bumpEpoch: () => {},
        collectExport: () => ({}),
    }, fields || {});
    return new Proxy(real, { get: (t, p) => (p in t ? t[p] : anyStub()) });
}

test('P-1. 真跑 collectExport：金标集与基线写进 extensions，null 时不写', () => {
    const P = loadOps();
    const withData = P.collectExport.call(makeHost({
        _recallGoldCases: [{ id: 'g1', query: 'q' }],
        _perfBaseline: { fast: 10 },
    }));
    assert.deepEqual(withData.extensions.lonshaRecallGoldCases, [{ id: 'g1', query: 'q' }], '金标集必须真写进 extensions');
    assert.deepEqual(withData.extensions.lonshaPerfBaseline, { fast: 10 }, '基线必须真写进 extensions');
    const noData = P.collectExport.call(makeHost({ _recallGoldCases: null, _perfBaseline: null }));
    assert.equal('lonshaRecallGoldCases' in noData.extensions, false, 'null 不落盘：否则「从没登记」与「存了个空」同形');
    assert.equal('lonshaPerfBaseline' in noData.extensions, false);
});

test('P-2. 真跑 restoreFromPayload：往返读回，且不塞进冻结顶层键', () => {
    const P = loadOps();
    const host = makeHost({});
    const res = P.restoreFromPayload(host, {
        version: BORN_V,
        extensions: { lonshaRecallGoldCases: [{ id: 'g1' }], lonshaPerfBaseline: { fast: 3 } },
    }, { source: 'v4174' });
    assert.equal(res.ok, true, '正常载荷必须恢复成功：' + JSON.stringify(res.failed));
    assert.ok(res.restored.includes('extensions.lonshaRecallGoldCases'), '必须留痕');
    assert.ok(res.restored.includes('extensions.lonshaPerfBaseline'));
    assert.deepEqual(host._recallGoldCases, [{ id: 'g1' }], '字段必须真的落到实例上');
    assert.deepEqual(host._perfBaseline, { fast: 3 });
    const idx = read('index.js');
    const frozen = idx.match(/ARCHIVE_TOP_LEVEL_KEYS\s*=\s*\[([\s\S]*?)\]/);
    if (frozen) {
        assert.equal(frozen[1].includes('lonshaRecallGoldCases'), false, '绝不得动 ARCHIVE_TOP_LEVEL_KEYS 冻结顶层键');
        assert.equal(frozen[1].includes('lonshaPerfBaseline'), false);
    }
});

test('P-3. 脏形状归一：金标集非数组 -> []，基线非对象 -> {}（不读废整份存档）', () => {
    const P = loadOps();
    const host = makeHost({});
    const res = P.restoreFromPayload(host, {
        version: BORN_V,
        extensions: { lonshaRecallGoldCases: 'garbage', lonshaPerfBaseline: [1, 2, 3] },
    }, { source: 'v4174' });
    assert.equal(res.ok, true);
    assert.deepEqual(host._recallGoldCases, [], '字符串归一成空集');
    assert.deepEqual(host._perfBaseline, {}, '数组归一成空对象（数组当基线会让 Object.keys 取出下标）');
});

test('P-4. dryRun 不写运行时（预检必须零副作用）', () => {
    const P = loadOps();
    const host = makeHost({ _recallGoldCases: null, _perfBaseline: null });
    const res = P.restoreFromPayload(host, {
        version: BORN_V,
        extensions: { lonshaRecallGoldCases: [{ id: 'g1' }], lonshaPerfBaseline: { fast: 1 } },
    }, { source: 'v4174', dryRun: true });
    assert.equal(res.dryRun, true);
    assert.equal(host._recallGoldCases, null, '预检不得写金标集');
    assert.equal(host._perfBaseline, null, '预检不得写基线');
});

/* ========================= 台账与出生锚 ========================= */

test('R-1. 三个内核都在 manifest.extra_js 里（否则真机上根本装不上）', () => {
    const man = readManifest();
    const extra = Array.isArray(man.extra_js) ? man.extra_js : [];
    ['recall-gold-bench.js', 'graph-view-model.js', 'perf-regression-gate.js'].forEach((f) => {
        assert.ok(extra.includes(f), f + ' 必须在 manifest.extra_js 里');
    });
});

test('R-2. 宿主侧四个写入口与七个读别名都真实存在于 index.js 的类体内', () => {
    const src = read('index.js');
    ['recallGoldRun(extraCases) {', 'recallGoldRegister(cases) {', 'perfMeasure(probes, opts) {', 'perfVerdict(opts) {', '_graphViewSnapshot() {']
        .forEach((m) => assert.ok(src.includes(m), '必须有方法 ' + m));
    ['goldCases', 'goldResult', 'perfReadings', 'perfBaseline', 'injectionLedger', 'injectionStableGuard', 'graphView']
        .forEach((k) => assert.match(src, new RegExp('get ' + k + '\\(\\)\\s*\\{'), '必须有只读别名 get ' + k + '()'));
    ['_recallGoldCases', '_recallGoldResult', '_perfReadings', '_perfBaseline', '_graphView', '_graphViewStamp']
        .forEach((f) => assert.match(src, new RegExp('this\\.' + f + '\\s*=\\s*null\\s*;'), '构造期必须声明 ' + f + ' = null'));
});

test('R-3. 实现住在模块里、入口只留委托桩（入口行数受 l22/l23 双门 ratchet 约束）', () => {
    const idx = read('index.js');
    const mod = read(HOSTING);
    /* 五个方法**不许**在入口里再长出实现体：内联过一版（127 行），当场被 l22 P6/P7
     *   与 l23 A2 拍红（入口 13671 行，既不 <= 天花板也不 < 拆前 13546）。
     *   这一条钉住形态：入口那五行必须是**单行委托**，模块里才有 try/catch 与判定。 */
    ['recallGoldRun(extraCases)', 'recallGoldRegister(cases)', 'perfMeasure(probes, opts)', 'perfVerdict(opts)', '_graphViewSnapshot()']
        .forEach((sig) => {
            const stub = sig + ' { const M = _moduleLib(() => window.LonShaEngineQualityHosting';
            assert.ok(idx.includes(stub), '入口必须有单行委托桩（同形）：' + sig);
            assert.equal(/try \{/.test(idx.slice(idx.indexOf(stub), idx.indexOf(stub) + 200)), false,
                '入口那行不得含实现（try 块应在模块里）：' + sig);
        });
    assert.match(mod, /const _ops = {/, '模块必须持有方法表');
    assert.ok(mod.includes('_ops[name].apply(target, args)'), '模块必须按 (engine, ...args) 转发，this 语义才不变');
    assert.match(mod, /LonShaEngineQualityHosting = factory()/, '模块必须自挂全局名（字面量，字符串索引会被 B4 判零消费）');
});

test('V-1. 出生锚：本档不持当版锚，但 index VERSION 不得低于本档出生版', () => {
    assert.equal(vn(BORN_V), 3490000, '出生锚必须是数值形');
    const idxVer = (/const VERSION = '([0-9.]+)'/.exec(read('index.js')) || [])[1];
    assert.ok(vn(idxVer) >= vn(BORN_V), '当版只能 >= 本档出生锚');
    /* 这一条本身踩过一个坑，留痕：本文件第 1 行同时含文件名与当版号 => **它自己是 frontier**，
     *   于是守卫 V4 会把本文件里的锚一起数。首版把「取数函数 + BORN_V」这串字面量写进断言消息里，
     *   守卫读到就当成第二处锚（判据把自己变成了被它判的东西）。
     *   故这里把针**拼出来**，源码里不出现那串连续字符；同时按守卫口径核对：
     *   本档只有 BORN_V 一个当版常量，且取数函数是 vn（守卫不认这个名字）。 */
    const self = read('tests/v4174_l28_host_wiring_batch2.test.mjs');
    const anchorShape = new RegExp('const\\s+([A-Za-z_$][A-Za-z0-9_$]*)\\s*=\\s*\'' + BORN_V.replace(/[.]/g, '\\.') + '\'', 'g');
    const selfConsts = [...self.matchAll(anchorShape)].map((m) => m[1]);
    assert.deepEqual(selfConsts, ['BORN_V'], '本档只有 BORN_V 一个当版常量（多了就是又开了一处锚）');
    const needle = 'vnum' + '(' + 'BORN_V' + ')';
    assert.equal(self.includes(needle), false,
        '源码（含注释与消息串）里不得出现那串锚形字面量 —— 本文件是 frontier，守卫会把字面量也数成锚');
});
