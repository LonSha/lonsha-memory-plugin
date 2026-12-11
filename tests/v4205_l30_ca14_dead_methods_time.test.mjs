// tests/v4205_l30_ca14_dead_methods_time.test.mjs - L30-CA14 时间与钟簇（缺口聚合）
//
// 这一包打的是一条**报数方式**的错：同一个模块里三条同因的死方法，
//   报成「3 个问题」就是把一件事拆成三件 —— 修的时候会当成三处去修，
//   而它们其实只差一个接线点（分层压缩的三级、时空解析的三步，都是同一个缺口）。
//
// 六条判据：
//   ① 同模块 + 同判决 ⇒ 一个缺口（明细仍要列全，聚的是缺口不是明细）；
//   ② 同模块 + 不同判决 ⇒ 不许并（那是两件事）；
//   ③ 未判不许并进已判（pending 单独）；
//   ④ 聚合只改展示不改计数（total 仍是 dead 条数）；
//   ⑤ 缺处置读数时状态是 unknown，不是「已判」；
//   ⑥ 真仓：时间与钟簇 8 条 → 4 个模块缺口，其中 3 条分层压缩是同判决。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';
import { clusterOf, classify } from '../tools/scan_dead_methods.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const ledgerOnDisk = () => JSON.parse(read('tests/audit/dead_method_ledger.json'));
const rowsOf = () => read('tests/audit/dead_method_disposition.tsv').split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => { const c = l.split('\t'); return { module: c[0], line: Number(c[1]), name: c[2], verdict: c[3], reason: c[4], revivify: c[5] }; });
const keyOf = (r) => r.module + ':' + r.line;

function makeWin() {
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
const P = () => makeWin();

function fixture(over = {}) {
    const base = {
        schema: 'dead-method-ledger@2',
        plan: 'L30-CA12',
        scope: '文本口径：测试夹具',
        index_version: '3.490.0',
        cluster_order: ['time-clock'],
        clusters: {
            'time-clock': {
                modules: ['m-compact.js', 'm-single.js'],
                definitions: 6,
                dead: [
                    { module: 'm-compact.js', line: 10, name: 'compactToScene' },
                    { module: 'm-compact.js', line: 20, name: 'compactToEpoch' },
                    { module: 'm-compact.js', line: 30, name: 'traceBackOrigins' },
                    { module: 'm-single.js', line: 40, name: 'getTelemetry' }
                ],
                bareReferenced: [],
                testOnly: [],
                constructorExcluded: 0
            }
        },
        modulesLive: { 'm-compact.js': ['recordRawFact'], 'm-single.js': ['enqueueTask'] },
        totals: { modules: 2, definitions: 6, dead: 4, bareReferenced: 0, testOnly: 0, constructorExcluded: 0 }
    };
    return Object.assign(base, over);
}
const dispo = (rows) => rows.map((r) => ({ module: r.module, line: r.line, name: r.name, verdict: 'feed-it', reason: 'one wiring point is missing for all of them, see the module comment', revivify: 'wire at the record path' }));

/* ============ A 聚合判据 ============ */
test('A1: ★ 同模块 + 同判决 3 条 -> 1 个缺口（明细仍是 3 条）', () => {
    const L = fixture();
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'time-clock', disposition: dispo(L.clusters['time-clock'].dead) });
    const row = v.sections.gap.rows.find((r) => r.module === 'm-compact.js');
    assert.equal(row.state, 'one-gap');
    assert.equal(row.gaps, 1);
    assert.equal(row.methods, 3);
    assert.match(row.note, /3 条同判决 = 1 个缺口/);
    assert.equal(v.sections.gap.gapCount, 2, '两个模块各一个缺口');
    assert.equal(v.sections.gap.merged, 2, '并掉 2 条（3 条并成 1 条，减 2）');
});
test('A2: ★ 同模块 + 不同判决 -> 不许并（mixed，按条数记）', () => {
    const L = fixture();
    const d = dispo(L.clusters['time-clock'].dead);
    d[1].verdict = 'keep-internal';
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'time-clock', disposition: d });
    const row = v.sections.gap.rows.find((r) => r.module === 'm-compact.js');
    assert.equal(row.state, 'mixed');
    assert.equal(row.gaps, 3, '不同判决时按条数记，不许合并');
    assert.match(row.note, /必须分开看/);
    assert.equal(v.sections.gap.gapCount, 4, 'mixed 模块 3 + single 模块 1');
});
test('A3: 未判不许并进已判（pending 单独计数）', () => {
    const L = fixture();
    const d = dispo(L.clusters['time-clock'].dead).slice(0, 1); // 只判一条
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'time-clock', disposition: d });
    const row = v.sections.gap.rows.find((r) => r.module === 'm-compact.js');
    assert.equal(row.state, 'unjudged');
    assert.match(row.note, /还没人判/);
    assert.equal(row.gaps, 3, '未判时不许缩成 1');
});
test('A4: 聚合只改展示不改计数（summary.dead 仍是 4）', () => {
    const L = fixture();
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'time-clock', disposition: dispo(L.clusters['time-clock'].dead) });
    assert.equal(v.summary.dead, 4);
    assert.equal(v.summary.gaps, 2);
    assert.match(v.sections.gap.text, /总数仍是 4/);
});
test('A5: 没给处置 -> 状态 unknown（unknown 不是 pending，也不是已判）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'time-clock' });
    const row = v.sections.gap.rows[0];
    assert.equal(row.state, 'unjudged');
    assert.equal(row.verdict, '—');
});
test('A6: 空簇要说人话（不是空白）', () => {
    const L = fixture();
    L.clusters['time-clock'].dead = [];
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'time-clock' });
    assert.match(v.sections.gap.text, /缺口聚合为空（不是读取失败）/);
    assert.equal(v.summary.gaps, 0);
});

/* ============ B 真仓：时间与钟簇 ============ */
test('B1: ★ 真仓 8 条 -> 4 个模块缺口（并掉 4 条）', () => {
    const L = ledgerOnDisk();
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'time-clock', disposition: rowsOf() });
    assert.equal(v.summary.dead, 8, '时间与钟簇当前是 8 条零调用点');
    assert.equal(v.summary.gaps, 4, '落在 4 个模块里');
    assert.equal(v.sections.gap.merged, 4);
});
test('B2: 本簇已全部判过（0 pending），且判决都是 feed-it（同一失败模式）', () => {
    const L = ledgerOnDisk();
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'time-clock', disposition: rowsOf() });
    assert.equal(v.summary.pendingDisposition, 0);
    const verdicts = v.sections.disposition.rows.map((r) => r.verdict);
    assert.deepEqual([...new Set(verdicts)], ['feed-it'], '这一簇全是「引擎在、没人喂」');
});
test('B3: ★ 三条分层压缩被聚成一个缺口（报成 3 个问题就是把一件事拆成三件）', () => {
    const L = ledgerOnDisk();
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'time-clock', disposition: rowsOf() });
    const row = v.sections.gap.rows.find((r) => r.module === 'hierarchical-compaction-ledger.js');
    assert.equal(row.state, 'one-gap');
    assert.equal(row.methods, 3);
    assert.match(row.names, /compactToScene/);
    assert.match(row.names, /compactToEpoch/);
    assert.match(row.names, /traceBackOrigins/);
});
test('B4: 负控制：把同模块里一条改成另一种判决 -> 该模块立刻变 mixed（聚合不是恒并）', () => {
    const L = ledgerOnDisk();
    const rows = rowsOf().map((r) => ({ ...r }));
    const target = rows.find((r) => r.module === 'hierarchical-compaction-ledger.js');
    target.verdict = 'keep-internal';
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'time-clock', disposition: rows });
    const row = v.sections.gap.rows.find((r) => r.module === 'hierarchical-compaction-ledger.js');
    assert.equal(row.state, 'mixed');
    assert.equal(v.summary.gaps, 6, '4 -> 6：三条不再并成一条，另两条各算一个');
});
test('B5: 台账已接手时间簇 = 整簇判完（不许留半判的簇；兜底桶 other 除外）', () => {
    const L = ledgerOnDisk();
    const rows = rowsOf();
    const touched = new Set(rows.map((r) => clusterOf(r.module)).filter((c) => c !== 'other'));
    assert.ok(touched.has('time-clock'), '本包必须让台账碰到时间与钟簇');
    const expected = [...touched].reduce((a, c) => a + ((L.clusters[c] || { dead: [] }).dead.length), 0);
    const judged = rows.filter((r) => clusterOf(r.module) !== 'other').length;
    assert.equal(judged, expected, 'cur ' + judged + ' / expect ' + expected);
    const covered = new Set(rows.filter((r) => clusterOf(r.module) === 'time-clock').map(keyOf));
    for (const r of L.clusters['time-clock'].dead) assert.ok(covered.has(keyOf(r)), '漏判：' + keyOf(r));
});

/* ============ C 接线 ============ */
test('C1: 缺口聚合已导出，且 Q48 的 read 里真的有一栏（不是只在 buildView 里算）', () => {
    const p = P();
    assert.equal(typeof p.gapSection, 'function');
    const src = read('dead-method-page.js');
    assert.match(src, /title: '缺口聚合（同模块同判决 = 一个缺口）'/);
    assert.match(src, /rows: s\.gap\.rows/);
});
test('C2: 落盘快照带上缺口数（读数能事后查）', () => {
    const src = read('dead-method-page.js');
    assert.match(src, /gaps: view\.summary\.gaps/);
});
test('C3: 口径栏把本包两条新口径写明（测试侧只认使用形状 / 兜底桶不参与整簇要求）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'time-clock' });
    assert.match(v.sections.scope.text, /提到名字不算引用/);
    assert.match(v.sections.scope.text, /不参与「整簇判完」的要求/);
});
/* ============ D 守卫不许把账本改活（本包自己踩的坑） ============ */
test('D1: ★ 测试侧「提到」不算「用」：正则里出现名字仍是 dead，属性访问/调用形状才算仅测试', () => {
    const defs = new Set(['m-compact.js']);
    const prod = { 'm-compact.js': '  compactToScene() { return 1; }' };
    const t = (body) => classify('compactToScene', defs, prod, { 'tests/x.test.mjs': body });
    /* 这三种是「断言里提到名字」：拿源码正则去守账本会用到的写法，一个都不许算成引用 */
    assert.equal(t('assert.match(row.names, /compactToScene/)'), 'dead', '正则字面量里的裸名字');
    assert.equal(t('assert.match(src, /compactToScene\\(\\)/)'), 'dead', '正则里的转义左括号不是调用');
    assert.equal(t('assert.match(s, /x/, "compactToScene 没人调")'), 'dead', '断言消息里的名字');
    /* 这两种是真在使用：有契约的测试不该被判死 */
    assert.equal(t('assert.equal(typeof mod.compactToScene, "function")'), 'test-only', '属性访问');
    assert.equal(t('mod.compactToScene()'), 'test-only', '调用形状');
});
test('D2: 真仓自证：本包的守卫提到三个分层压缩方法，它们仍在 dead 档（守卫不改活账本）', () => {
    const dead = ledgerOnDisk().clusters['time-clock'].dead.map((r) => r.name);
    for (const n of ['compactToScene', 'compactToEpoch', 'traceBackOrigins']) {
        assert.ok(dead.includes(n), n + ' 被自己的测试改活了：账本读的不是仓，是账本自己的注释');
    }
});
test('D3: 兜底桶口径：other 里的条目按条判，不许拿它去要求「整桶判完」', () => {
    const L = ledgerOnDisk();
    const rows = rowsOf();
    const inOther = rows.filter((r) => clusterOf(r.module) === 'other');
    assert.ok(inOther.length > 0, '兜底桶里应该有本包顺手判掉的条目');
    assert.ok((L.clusters.other || { dead: [] }).dead.length > inOther.length,
        '兜底桶里剩下的必须还能是「未判」——否则任何增量判都得先判完整个桶');
    const named = new Set(rows.map((r) => clusterOf(r.module)).filter((c) => c !== 'other'));
    assert.ok(named.size > 0 && !named.has('other'));
});