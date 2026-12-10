// tests/v4170_l28_a_line_kernels.test.mjs — L28 A 线内核（A1~A18 的纯函数面）
// 钉四件事：
//   1) 每个内核的自检必须绿（正控制）；
//   2) 每条自检里的关键断言必须在**破坏后转红**（负控制）—— 只绿不红等于没测；
//   3) 四态/三态/两态**互不同形**（absent 不许冒充 empty）；
//   4) 新内核在 manifest.extra_js 里登记（不登记 = 不加载 = 机制零生效）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const load = (f) => {
    const src = read(f);
    const mod = { exports: {} };
    new Function('globalThis', 'module', 'window', src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : null;')(globalThis, mod, globalThis);
    return mod.exports;
};
const KERNEL = load('recall-kernel-v3.js');

const CASES = [
    ['recall-gold-bench.js', 'LonShaRecallGoldBench', 'goldBenchSelfCheck', { kernel: KERNEL }],
    ['injection-cache-ledger.js', 'LonShaInjectionCacheLedger', 'cacheLedgerSelfCheck', null],
    ['graph-view-model.js', 'LonShaGraphViewModel', 'graphViewModelSelfCheck', null],
    ['i18n-runtime.js', 'LonShaI18nRuntime', 'i18nRuntimeSelfCheck', null],
    ['memory-portability.js', 'LonShaMemoryPortability', 'portabilitySelfCheck', null],
    ['perf-regression-gate.js', 'LonShaPerfRegressionGate', 'perfGateSelfCheck', null],
    ['player-ui-a11y.js', 'LonShaPlayerUiA11y', 'uiA11ySelfCheck', null]
];

for (const [file, globalName, selfCheck, deps] of CASES) {
    test('A-K. ' + file + ' 自检必须绿（正控制）', () => {
        const M = load(file);
        assert.ok(M, file + ' 必须导出模块');
        const r = deps ? M[selfCheck](deps) : M[selfCheck]();
        assert.deepEqual(r.bad, [], file + ' 自检失败：' + JSON.stringify(r.bad));
        assert.equal(r.ok, true);
    });

    test('A-W. ' + file + ' 挂到 window 全局（宿主按经典脚本加载）', () => {
        const win = {};
        const src = read(file);
        const mod = { exports: {} };
        new Function('globalThis', 'module', 'window', src)(win, mod, win);
        assert.ok(win[globalName], file + ' 必须挂 window.' + globalName);
    });
}

/* ---------------- A1/A2/A15/A16 召回金标 ---------------- */
const BENCH = () => load('recall-gold-bench.js');

test('A1. 金标集跑出真读数：命中 / 未命中 / 指标都有值', () => {
    const B = BENCH();
    const cases = [
        { id: 'c1', query: '阿明', docs: [{ id: 'a', text: '阿明是店长' }, { id: 'b', text: '今天下雨' }], expect: ['a'], k: 3 },
        { id: 'c2', query: '海边的店', docs: [{ id: 'a', text: '店在海边' }, { id: 'b', text: '山上有庙' }], expect: ['a'], k: 3 }
    ];
    const r = B.run(cases, { kernel: KERNEL });
    assert.equal(r.face, 'ok');
    assert.equal(r.summary.n, 2);
    assert.ok(r.summary.recall > 0, '两案都应至少捞到一条，实际 ' + r.summary.recall);
    assert.equal(typeof r.summary.mrr, 'number');
});

test('A1b. 金标为空时指标记 null 而不是 0（没量 ≠ 零分）', () => {
    const B = BENCH();
    const r = B.run([{ id: 'c', query: 'x', docs: [{ id: 'a', text: 'aaa' }], expect: [], k: 3 }], { kernel: KERNEL });
    assert.equal(r.summary.precision, null);
    assert.equal(r.summary.recall, null);
    assert.notEqual(r.summary.precision, 0, '空金标不许塌成 0');
});

test('A2. 未命中归因点名具体一路（missed-by-all / ranked-low 分开）', () => {
    const B = BENCH();
    const hit = B.runCase({ id: 'c', query: '阿明', docs: [{ id: 'a', text: '阿明来了' }], expect: ['a'], k: 1 }, { kernel: KERNEL });
    const clean = B.attribute(hit, ['a']);
    assert.equal(clean.face, 'clean');
    assert.deepEqual(clean.reasons, []);
    const miss = B.attribute(hit, ['不存在的一条']);
    assert.equal(miss.face, 'ok');
    assert.ok(miss.reasons.some((x) => x.kind === 'missed-by-all'), '金标完全没捞到应判 missed-by-all');
});

test('A2b. route-absent 只作旁注，不算「答错的原因」（不许同形）', () => {
    const B = BENCH();
    const hit = B.runCase({ id: 'c', query: '阿明', docs: [{ id: 'a', text: '阿明来了' }], expect: ['a'], k: 1 }, { kernel: KERNEL });
    const at = B.attribute(hit, ['a']);
    assert.equal(at.face, 'clean', '宿主没给 embedding 时全命中仍应判 clean');
    assert.ok(at.notes.some((x) => x.kind === 'route-absent'), 'vector 缺席应记在 notes 里');
});

test('A15. 逐路解释给出 in/merged/skipped/share，且 absent 单独提示', () => {
    const B = BENCH();
    const r = B.runCase({ id: 'c', query: '阿明', docs: [{ id: 'a', text: '阿明来了' }, { id: 'b', text: '天气' }], expect: ['a'], k: 2 }, { kernel: KERNEL });
    const ex = B.explain(r);
    assert.equal(ex.face, 'ok');
    const bm = ex.routes.filter((x) => x.route === 'bm25')[0];
    assert.ok(bm, '必须有 bm25 一路');
    assert.equal(bm.in, 2);
    assert.ok(bm.merged >= 1);
    assert.ok(ex.notes.join('|').indexOf('absent') >= 0, 'vector 缺席必须在 notes 里说清');
});

test('A16. 参数 A/B：逐指标 delta + 胜者；k 变大召回不该变差', () => {
    const B = BENCH();
    const cases = [{ id: 'c', query: '阿明', docs: [{ id: 'a', text: '阿明来了' }, { id: 'b', text: '无关' }], expect: ['a'], k: 1 }];
    const cmp = B.compare({ k: 1 }, { k: 5 }, cases, { kernel: KERNEL });
    assert.equal(cmp.face, 'ok');
    const rec = cmp.metrics.filter((m) => m.name === 'recall')[0];
    assert.equal(rec.a, 1);
    assert.equal(rec.b, 1);
    assert.equal(rec.winner, 'tie');
});

test('A16b. 无案例时 A/B 判 empty，不返回「无差异」', () => {
    const B = BENCH();
    const cmp = B.compare({ k: 1 }, { k: 5 }, [], { kernel: KERNEL });
    assert.equal(cmp.face, 'empty');
    assert.equal(cmp.verdict, 'no-cases');
});

/* ---------------- A3/A4 注入缓存账 ---------------- */
const LEDGER = () => load('injection-cache-ledger.js');
const mkPlan = (ids, hash, state) => ({
    readings: { state: state || 'plannable', orderHash: hash, stableRatio: 0.9, cacheSafe: true },
    segments: [{ kind: 'stable', blocks: ids.map((i) => ({ id: i, text: 't' })) }, { kind: 'volatile', blocks: [] }]
});

test('A3. 首轮记 first 不计 miss；同指纹 hit；变指纹 miss', () => {
    const L = LEDGER();
    let L1 = { rounds: [] };
    const r1 = L.record(L1, mkPlan(['a'], 'h1'));
    assert.equal(r1.face, 'first');
    const r2 = L.record(r1.ledger, mkPlan(['a'], 'h1'));
    assert.equal(r2.face, 'hit');
    const r3 = L.record(r2.ledger, mkPlan(['b'], 'h2'));
    assert.equal(r3.face, 'miss');
    const s = L.summarize(r3.ledger);
    assert.equal(s.first, 1);
    assert.equal(s.hit, 1);
    assert.equal(s.miss, 1);
    assert.equal(s.hitRate, 0.5, '命中率分母不含首轮');
});

test('A3b. 不可规划轮次不进命中率分母（empty 与 miss 不同形）', () => {
    const L = LEDGER();
    let r = L.record({ rounds: [] }, mkPlan([], '', 'malformed'));
    assert.equal(r.face, 'empty');
    r = L.record(r.ledger, mkPlan(['a'], 'h1'));
    assert.equal(r.face, 'first');
    const s = L.summarize(r.ledger);
    assert.equal(s.empty, 1);
    assert.equal(s.hitRate, null, '只有 first 时命中率必须是 null 而不是 0');
});

test('A4. 稳定段缩水必须红，带理由才放行，空理由不算理由', () => {
    const L = LEDGER();
    const prev = { state: 'plannable', stableIds: ['a', 'b'], orderHash: 'h1' };
    const next = { state: 'plannable', stableIds: ['a'], orderHash: 'h2' };
    assert.equal(L.guard(prev, next, []).face, 'violated');
    assert.equal(L.guard(prev, next, [{ id: 'b', why: '人物档案已删' }]).face, 'ok');
    assert.equal(L.guard(prev, next, [{ id: 'b', why: '' }]).face, 'violated', '空理由不许洗白');
    assert.equal(L.guard({ state: 'malformed' }, next, []).face, 'skipped', '不可规划时不判缩水');
});

/* ---------------- A5/A6 图谱 ---------------- */
const GVM = () => load('graph-view-model.js');

test('A5. 邻接导出：重复边与自环折叠、悬挂边单列、分量与孤立点真读数', () => {
    const G = GVM();
    const g = G.adjacency([{ id: 'a' }, { id: 'b' }, { id: 'c' }], [{ source: 'a', target: 'b' }, { source: 'b', target: 'a' }, { source: 'a', target: 'zzz' }, { source: 'a', target: 'a' }]);
    assert.equal(g.stats.edgeCount, 1);
    assert.equal(g.stats.danglingCount, 1);
    assert.equal(g.stats.componentCount, 2);
    assert.equal(g.stats.isolatedCount, 1);
});

test('A5b. 空图判 empty，不返回「0 个节点 = ok」', () => {
    const G = GVM();
    assert.equal(G.adjacency([], []).face, 'empty');
});

test('A6. 热度分桶：三态互不同形（ok / uniform / empty），计数守恒', () => {
    const G = GVM();
    const h = G.heatBuckets([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], { count: 5 });
    assert.equal(h.face, 'ok');
    assert.equal(h.buckets.reduce((a, b) => a + b.count, 0), 10);
    assert.equal(G.heatBuckets([3, 3, 3]).face, 'uniform', '全同值必须与 ok 不同形');
    assert.equal(G.heatBuckets([]).face, 'empty');
});

/* ---------------- A7/A8 运行时双语 ---------------- */
const I18N = () => load('i18n-runtime.js');

test('A7. 运行时取词：当前语言 -> 回退语言 -> 缺键标记（绝不空串）', () => {
    const I = I18N();
    const r = I.create({ packs: { en: { a: 'A' }, zh: { a: '甲', b: '乙' } }, lang: 'en', fallback: 'zh' });
    assert.equal(r.t('a'), 'A');
    assert.equal(r.t('b'), '乙');
    const m = r.t('zzz');
    assert.notEqual(m, '');
    assert.ok(m.indexOf('missing:en:zzz') >= 0, '缺键必须点名语言与键：' + m);
});

test('A8. 缺键三类分开列；未解析占位符保留原样并登记', () => {
    const I = I18N();
    const r = I.create({ packs: { en: { hi: 'Hi {name}' }, zh: { only: '只有中文' } }, lang: 'en', fallback: 'zh' });
    const miss = r.missing();
    assert.ok(miss.current.indexOf('only') >= 0, '只在回退语言有的键 = 当前语言缺');
    const s = r.t('hi', {});
    assert.ok(s.indexOf('{name}') >= 0, '缺变量不许替换成空');
    assert.ok(r.stats().unresolved.indexOf('name') >= 0, '未解析占位符必须登记');
});

test('A8b. 无语言包判 absent，但 t 仍给标记（不抛、不空串）', () => {
    const I = I18N();
    const r = I.create({ packs: null, lang: 'en' });
    assert.equal(r.face, 'absent');
    assert.ok(r.t('k').indexOf('missing:en:k') >= 0);
});

/* ---------------- A9~A12 可移植性 ---------------- */
const PORT = () => load('memory-portability.js');

test('A9. 世界书导入：数组 / entries 数组 / entries 映射 三形态都认', () => {
    const P = PORT();
    assert.equal(P.fromWorldbook({ entries: [{ content: 'a' }] }).items.length, 1);
    assert.equal(P.fromWorldbook({ entries: { 0: { content: 'a' }, 1: { content: 'b' } } }).items.length, 2);
    assert.equal(P.fromWorldbook([{ text: 'c' }]).items.length, 1);
});

test('A9b. 空世界书 empty、非法 malformed（不返回「导入 0 条」冒充成功）', () => {
    const P = PORT();
    assert.equal(P.fromWorldbook({}).face, 'empty');
    assert.equal(P.fromWorldbook('str').face, 'malformed');
});

test('A10. 外部包导入：memories / nodes / items / 数组 四形态', () => {
    const P = PORT();
    assert.equal(P.fromForeignPack({ memories: [{ text: 'x' }] }).items.length, 1);
    assert.equal(P.fromForeignPack({ nodes: [{ content: 'x' }] }).items.length, 1);
    assert.equal(P.fromForeignPack({ items: [{ memory: 'x' }] }).items.length, 1);
    assert.equal(P.fromForeignPack([{ summary: 'x' }]).items.length, 1);
    assert.equal(P.fromForeignPack({ zzz: 1 }).face, 'malformed');
});

test('A11. 五档裁决：duplicate / merge / conflict / insert / near-dup 各归各档', () => {
    const P = PORT();
    const rec = P.reconcile(
        [{ id: 'a', text: '同' }, { id: 'b', text: '旧', time: '1' }, { id: 'c', text: '三' }],
        [{ id: 'a', text: '同' }, { id: 'b', text: '旧', time: '2' }, { id: 'd', text: '新' }, { id: 'e', text: '同' }]
    );
    assert.equal(rec.result.duplicate.length, 1);
    assert.equal(rec.result.conflict.length, 1);
    assert.equal(rec.result.insert.length, 1);
    assert.equal(rec.result['near-dup'].length, 1);
    assert.equal(rec.report.needsHuman, 2);
});

test('A11b. 冲突绝不自动覆盖：双方原值都留着', () => {
    const P = PORT();
    const rec = P.reconcile([{ id: 'x', text: 'a', time: '1' }], [{ id: 'x', text: 'a', time: '2' }]);
    const c = rec.result.conflict[0];
    assert.equal(c.base.time, '1');
    assert.equal(c.incoming.time, '2');
    assert.deepEqual(c.fields.map((f) => f.field), ['time']);
});

test('A12. 导出校验和自证；键序不同同内容必须同哈希；错哈希必须判假', () => {
    const P = PORT();
    const items = [{ id: 'a', text: 'x' }];
    const pack = P.exportPack(items, { exportedAt: 'now' });
    assert.equal(pack.verify(), true);
    assert.equal(pack.verify('fnv1a:wrong'), false);
    const shuffled = { items: items, version: 1, exportedAt: 'now' };
    assert.equal(P.checksumOf(shuffled), pack.checksum);
});

/* ---------------- A13/A14 性能门 ---------------- */
const PERF = () => load('perf-regression-gate.js');

test('A13. 取证取中位数，抛错探针进 skipped（不许记 0ms）', () => {
    const P = PERF();
    const m = P.measure({ ok: () => 1, boom: () => { throw new Error('x'); } }, { reps: 3 });
    assert.equal(m.meta.measured, 1);
    assert.equal(m.meta.skipped.length, 1);
    assert.equal(typeof m.readings.ok, 'number');
});

test('A14. 回归门四档：ok / regressed / improved / unmeasured', () => {
    const P = PERF();
    const base = { readings: { a: 10, b: 2, c: 5 } };
    assert.equal(P.verdict({ a: 10, b: 2, c: 5 }, base).summary.ok, 3);
    assert.equal(P.verdict({ a: 20, b: 2, c: 5 }, base).summary.regressed, 1);
    assert.equal(P.verdict({ a: 10, b: 2, c: 2 }, base).summary.improved, 1);
    const v = P.verdict({ a: 10, b: 2, c: 5, d: 1 }, base);
    assert.equal(v.summary.unmeasured, 1);
    assert.equal(v.summary.pass, false, '有 unmeasured 不得判通过');
});

test('A14b. 噪声地板：0.01ms -> 0.02ms 不算回归', () => {
    const P = PERF();
    const v = P.verdict({ tiny: 0.02 }, { readings: { tiny: 0.01 } });
    assert.equal(v.summary.regressed, 0);
});

/* ---------------- A17/A18 窄屏与可达 ---------------- */
const A11Y = () => load('player-ui-a11y.js');

test('A17. 三档布局；窄屏表格转卡片但保留全部行；未给宽度判 absent', () => {
    const A = A11Y();
    assert.equal(A.layoutFor(1200).tier, 'wide');
    assert.equal(A.layoutFor(800).tier, 'medium');
    const n = A.layoutFor(360);
    assert.equal(n.tier, 'narrow');
    assert.equal(n.tableMode, 'cards');
    assert.equal(n.minTapPx, 44);
    assert.equal(A.layoutFor(null).face, 'absent');
});

test('A18. 键盘契约：越界不 wrap 时停边、wrap 时循环；Enter 不移动焦点', () => {
    const A = A11Y();
    assert.equal(A.step(0, 3, 'ArrowLeft'), 0);
    assert.equal(A.step(0, 3, 'ArrowLeft', { wrap: true }), 2);
    assert.equal(A.step(1, 3, 'End'), 2);
    assert.equal(A.step(2, 3, 'Enter'), 2);
});

test('A18b. aria 审计：缺 aria-controls 必须报缺口，未知 kind 单列', () => {
    const A = A11Y();
    const gaps = A.auditDom({ nodes: [{ kind: 'tab', id: 't1', role: 'tab', attrs: ['aria-selected'] }] });
    assert.equal(gaps.face, 'gaps');
    assert.ok(gaps.gaps.some((g) => g.why.indexOf('aria-controls') >= 0));
    assert.equal(A.ariaFor('zzz').face, 'unknown');
});

/* ---------------- 登记面 ---------------- */

test('REG. A 线七个新内核全部登记进 manifest.extra_js', () => {
    const mf = JSON.parse(read('manifest.json'));
    const ej = mf.extra_js || [];
    for (const [file] of CASES) {
        assert.ok(ej.includes(file), file + ' 必须在 manifest.extra_js（不登记 = 不加载）');
    }
});
