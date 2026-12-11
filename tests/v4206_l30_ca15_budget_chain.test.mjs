// tests/v4206_l30_ca15_budget_chain.test.mjs - L30-CA15 注入与预算簇（预算链三环）
//
// 这一包打的是一条**读者会看错方向**的错：
//   预算簇里的零调用点不是「这个零件多余了」，而是「这条链少了一环」。
//   报成「1 个死方法」，处置方向正好相反 —— 那个 trim 函数不是该删的，
//   是该接进链里的。
//
// 五条判据：
//   ① 环要按「分配 → 裁剪 → 注入」读，不能只报死方法条数；
//   ② 本簇里根本没有这一环的模块 ⇒ absent（空不等于断）；
//   ③ 没有活跃度读数 ⇒ unknown（读不到，不许当断）；
//   ④ 归不进任何一环的名字必须点名（不许静默塞进注入环）；
//   ⑤ ★ 账本的「活」只说明有人调用，不说明行为正确 ——
//      本包真缺陷（plan 里没有 maxChars，`length > undefined` 恒假、截断分支从未执行）
//      在账本上完全看不出来，必须靠行为测试盯住。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { REPO } from './_iife_load.mjs';
import { clusterOf } from '../tools/scan_dead_methods.mjs';

const require = createRequire(import.meta.url);
const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const ledgerOnDisk = () => JSON.parse(read('tests/audit/dead_method_ledger.json'));
const rowsOf = () => read('tests/audit/dead_method_disposition.tsv').split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => { const c = l.split('\t'); return { module: c[0], line: Number(c[1]), name: c[2], verdict: c[3], reason: c[4], revivify: c[5] }; });
function load() {
    const win = {};
    const mod = { exports: {} };
    const src = read('dead-method-page.js');
    const loader = new Function('globalThis', 'module', 'window',
        src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.LonShaDeadMethodPage;');
    loader(win, mod, win);
    win.LonShaDeadMethodPage = win.LonShaDeadMethodPage || mod.exports;
    assert.ok(win.LonShaDeadMethodPage, '页面必须可装载');
    return win.LonShaDeadMethodPage;
}
const P = () => load();

function fixture(over = {}) {
    const base = {
        schema: 'dead-method-ledger@2',
        plan: 'L30-CA15',
        scope: '文本口径：测试夹具',
        index_version: '3.490.0',
        cluster_order: ['injection-budget'],
        clusters: {
            'injection-budget': {
                modules: ['m-alloc.js', 'm-trim.js', 'm-inject.js'],
                definitions: 7,
                dead: [{ module: 'm-trim.js', line: 10, name: 'filterAndTrim' }],
                bareReferenced: [],
                testOnly: [{ module: 'm-alloc.js', line: 30, name: 'allocateBudgets' }],
                constructorExcluded: 0
            }
        },
        modulesLive: {
            'm-alloc.js': ['allocateBudget', 'exportState'],
            'm-trim.js': ['enforceBudget'],
            'm-inject.js': ['buildInjection', '_planInjectionSegments']
        },
        totals: { modules: 3, definitions: 7, dead: 1, bareReferenced: 0, testOnly: 1, constructorExcluded: 0 }
    };
    return Object.assign(base, over);
}

/* ============ A 三环判定 ============ */
test('A1: ★ 分配/注入有人在用 + 裁剪有活有死 -> wired / half（不是「1 个死方法」那么平）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'injection-budget' });
    const ring = (id) => v.sections.budget.rows.find((r) => r.id === id);
    assert.equal(ring('allocate').state, 'wired');
    assert.equal(ring('inject').state, 'wired');
    assert.equal(ring('trim').state, 'half');
    assert.equal(ring('trim').dead, 1);
    assert.match(ring('trim').names, /filterAndTrim/);
    assert.match(v.sections.budget.text, /断在半路的是/);
});
test('A2: 一环全死 -> broken（整环没在跑，和 half 不是一回事）', () => {
    const L = fixture();
    L.modulesLive['m-trim.js'] = [];
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'injection-budget' });
    assert.equal(v.sections.budget.rows.find((r) => r.id === 'trim').state, 'broken');
    assert.match(v.sections.budget.text, /broken/);
});
test('A3: 本簇里没有这一环的模块 -> absent（空不等于断）', () => {
    const L = fixture();
    L.clusters['injection-budget'].modules = ['m-alloc.js'];
    L.clusters['injection-budget'].dead = [];
    L.clusters['injection-budget'].testOnly = [];
    delete L.modulesLive['m-trim.js'];
    delete L.modulesLive['m-inject.js'];
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'injection-budget' });
    assert.equal(v.sections.budget.rows.find((r) => r.id === 'trim').state, 'absent');
    assert.match(v.sections.budget.rows.find((r) => r.id === 'trim').note, /空不等于断/);
});
test('A4: 没有活跃度读数 -> unknown（读不到，不许当断，也不许当活）', () => {
    const L = fixture();
    delete L.modulesLive;
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'injection-budget' });
    assert.equal(v.sections.budget.rows.find((r) => r.id === 'trim').state, 'unknown');
    assert.match(v.sections.budget.rows.find((r) => r.id === 'trim').note, /读不到/);
});
test('A5: 归不进任何一环的名字必须点名（不许静默塞进注入环）', () => {
    const L = fixture();
    L.clusters['injection-budget'].dead.push({ module: 'm-trim.js', line: 20, name: 'weirdThing' });
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'injection-budget' });
    const un = v.sections.budget.rows.find((r) => r.id === 'unclaimed');
    assert.equal(un.state, 'broken');
    assert.match(un.names, /weirdThing/);
    assert.equal(v.summary.budgetUnclaimed, 1);
    assert.match(v.sections.budget.text, /归不进任何一环/);
});
test('A6: 状态存取单列，不算预算环（exportState/hydrateState 不许混进分配）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'injection-budget' });
    const st = v.sections.budget.rows.find((r) => r.id === 'state');
    assert.equal(st.state, 'wired');
    assert.equal(st.live, 1, 'exportState 进状态环，不算进分配环');
    assert.equal(v.sections.budget.rows.find((r) => r.id === 'allocate').live, 1, '分配环只该有 allocateBudget');
});

/* ============ B 真仓 ============ */
test('B1: ★ 真仓：分配 wired / 注入 wired / 裁剪 half，断在半路的是 filterAndTrim', () => {
    const v = P().buildView({ plugin: {}, ledger: ledgerOnDisk(), cluster: 'injection-budget' });
    const ring = (id) => v.sections.budget.rows.find((r) => r.id === id);
    assert.equal(ring('inject').state, 'wired');
    assert.equal(ring('allocate').state, 'wired');
    assert.equal(ring('trim').state, 'half');
    assert.match(ring('trim').names, /filterAndTrim/);
    assert.equal(v.summary.budgetHalf, 1);
    assert.equal(v.summary.budgetUnclaimed, 0, 'sweep 之后没有归不进环的名字');
});
test('B2: 真仓：filterAndTrim 已判 feed-it 且理由说的是接线（不是「多余」）', () => {
    const row = rowsOf().find((r) => r.name === 'filterAndTrim');
    assert.ok(row, '工具链里缺处置行');
    assert.equal(row.verdict, 'feed-it');
    assert.ok(row.reason.length >= 120);
    assert.match(row.reason, /blind character slice|salience/i, '理由必须点出「现在只有盲切」');
    assert.ok(row.revivify && row.revivify.length > 20, '踩活条件不能空');
});
test('B3: 真仓：分配环里 allocateBudgets 只有测试在调，必须点名（有契约、生产没走）', () => {
    const v = P().buildView({ plugin: {}, ledger: ledgerOnDisk(), cluster: 'injection-budget' });
    const alloc = v.sections.budget.rows.find((r) => r.id === 'allocate');
    assert.equal(alloc.testOnly, 1);
    assert.match(v.sections.budget.text, /只有测试在调/);
});

/* ============ C 行为（账本看不见的那一类） ============ */
test('C1: ★ allocateBudget 现在真的会返回 maxChars（原来没有这个字段，截断分支恒不执行）', () => {
    const Balancer = require('../adaptive-attention-budget-balancer.js');
    const plan = new Balancer().allocateBudget({ emotionalArousal: 0.9, narrativeTension: 0.9 });
    assert.ok(Number.isFinite(plan.maxChars) && plan.maxChars > 0, 'maxChars 必须是正整数：' + plan.maxChars);
    assert.equal(plan.maxChars, Math.floor(plan.totalAllocated * 1.8), '与 enforceBudget 同一把尺（1 token ≈ 1.8 字符）');
});
test('C2: ★ 传数字不再静默降级：metricsIgnored 会把它记在读数里，弹性也真的弹', () => {
    const Balancer = require('../adaptive-attention-budget-balancer.js');
    const b = new Balancer();
    const bad = b.allocateBudget(1200);
    assert.equal(bad.metricsIgnored, true, '把数字当 metrics 传进来必须可见');
    const calm = b.allocateBudget({ emotionalArousal: 0.05, narrativeTension: 0.05 });
    const crisis = b.allocateBudget({ emotionalArousal: 0.95, narrativeTension: 0.95 });
    assert.equal(calm.metricsIgnored, false);
    assert.ok(crisis.urgencyScore > calm.urgencyScore + 0.3, '张力/唤醒度必须真的改变分配');
    assert.equal(crisis.mode, 'crisis_flash');
    assert.notEqual(crisis.allocations.immediateFacts, calm.allocations.immediateFacts);
});
test('C3: ★ 编排器调用点不许再把 length 当 metrics：必须是对象，且用上 maxChars', () => {
    const src = read('memory-symphony-orchestrator.js');
    assert.ok(!/allocateBudget\(\s*generatedDirectives\.length/.test(src), '调用点仍是数字实参（数字上没有 metrics 字段）');
    assert.match(src, /allocateBudget\(\{/, '应当传真正的 metrics 对象');
    assert.match(src, /budgetAlloc\.maxChars/, '截断判据必须读 maxChars');
});
test('C4: 负控制：把 metrics 换回数字，弹性立刻退化（判据不是恒真）', () => {
    const Balancer = require('../adaptive-attention-budget-balancer.js');
    const b = new Balancer();
    const a = b.allocateBudget(1).allocations.immediateFacts;
    const c = b.allocateBudget(999).allocations.immediateFacts;
    assert.equal(a, c, '数字实参下两种输入给出同一组预算 —— 这正是原来在生产上的行为');
});

/* ============ D 接线 ============ */
test('D1: 预算链已导出，且 Q48 的 read 里真的有一栏（不是只在 buildView 里算）', () => {
    const p = P();
    assert.equal(typeof p.budgetSection, 'function');
    assert.equal(typeof p.ringOf, 'function');
    const src = read('dead-method-page.js');
    assert.match(src, /title: '预算链三环（分配 → 裁剪 → 注入）'/);
    assert.match(src, /rows: s\.budget\.rows/);
});
test('D2: 落盘快照带上预算环读数（事后能查）', () => {
    const src = read('dead-method-page.js');
    assert.match(src, /budgetWired: view\.summary\.budgetWired/);
    assert.match(src, /budgetHalf: view\.summary\.budgetHalf/);
});
test('D3: 页面版本锚已在 l30ca15 之后（口径变了就换版本；后包的包只许往前）', () => {
    /* ★ 不要写死整串：写死等于「下一个包一改版本，这个包就红」——
     *   那是把「版本锚存在」这件事变成了「版本永远停在本包」。判据要盯方向，不盯具体值。 */
    const v = P().VERSION;
    const m = /^1\.(\d+)\.(\d+)-l30ca(\d+)$/.exec(v);
    assert.ok(m, '版本锚格式不对：' + v);
    assert.ok(Number(m[3]) >= 15, '版本锚不许回退到 CA15 之前：' + v);
});
