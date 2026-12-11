// tests/v4211_l30_fa2_memory_compaction.test.mjs - L30-FA2 长期记忆压实
//   内核 memory-compaction.js（归组 / 方案 / 压实 / 撤销 / 确定性导出）
//   玩家面 compaction-page.js（Q50：现状 / 重复组 / 合并预览 / 拒绝名单 / 回执 / 撤销）
//
// 这一包打的错是「长期记忆一路只增不压，而且没有任何一路在判重复」：
//   memory-gc.dedupeByText 只管向量库、capSummaries 只按上限淘汰已折叠的、
//   hierarchical-compaction-ledger 只折叠文案不删原始条 —— 于是恢复备份 / seed 前情 /
//   分支合并 / 归档位移造成的「同一段正文两条日报」既看不见也处置不了。
//
// 三处判断是本包的核心，都有负控制：
//   (A) 跨楼层并组默认拒绝 —— 并掉之后引擎的空洞回填会把那层当没写过、再生成一条；
//   (B) 已折叠进卷的日报拒绝压实 —— 它是卷摘要的溯源锚；
//   (C) 逐字相同不等于重复记忆 —— 范围不同就是两个事件。
// 判据分组：A 归组 / B 方案 / C 零写 / D 撤销 / E 导出 / F 四态 / G 真仓接线 / H 动作真跑
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(REPO, f));

const K = (await import('../memory-compaction.js')).default;
/* 页面用**字面量读**取内核与存储（scan_module_wiring B4 的纪律），判据里先照真机挂一遍。 */
globalThis.LonShaMemoryCompaction = K;
const P = (await import('../compaction-page.js')).default;
globalThis.LonShaCompactionPage = P;
const kit = (await import('../player-page-kit.js')).default;
const registry = (await import('../player-page-registry.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const T = '他把伞放在门口，说晚上会下雨';
const A = (v) => JSON.stringify(v);

/* 跨楼层重复（同一段正文写在 30 与 74 两楼）：判断 A 的样本。 */
const crossFloor = () => ([
    { id: 's30', floor: 30, text: T },
    { id: 's74', floor: 74, text: '  ' + T + '\n' },
    { id: 's12', floor: 12, text: '另一件事：他把灯开了' }
]);
/* 同楼层重复（恢复备份 / 导入造成的两条同楼日报）：不需要楼层空洞，可正常压实。 */
const sameFloor = () => ([
    { id: 's30a', floor: 30, text: T },
    { id: 's30b', floor: 30, text: T },
    { id: 's31', floor: 31, text: '另一件事：他把灯开了' }
]);

function host(extra) {
    return Object.assign({
        engine: {
            summary: {
                summaries: sameFloor(),
                volumes: [{ id: 'v1' }], historical: [], lockedFacts: [{ id: 'f1' }]
            }
        },
        storage: { save: () => true },
        getCurrentChatId: () => 'chat1',
        collectExport: () => ({ nothing: true })
    }, extra || {});
}
const envOf = (o) => Object.assign({ kit: kit, plugin: host() }, o || {});

/* ============================ A. 归组 ============================ */

test('A1 指纹三条口径：零宽字符 / 换行与全角空白 / 大小写都不该造出两条', () => {
    assert.equal(K.fingerprint(' Memory \u200b上下文\n\n记忆 '), K.fingerprint('memory 上下文 记忆'));
    assert.notEqual(K.fingerprint('记忆'), K.fingerprint('记性'), '不做同义：这是相似度，不是重复');
});

test('A2 ★ 跨楼层同文归一组，且保留更近的那条（留 74，并 30）', () => {
    const s = K.scan(crossFloor());
    assert.equal(s.face, 'ok');
    assert.equal(s.groups.length, 1);
    assert.equal(s.groups[0].keepId, 's74', '保留规则：更长 -> 更近 -> id，但两条同长，故看楼层');
    assert.deepEqual(s.groups[0].dropIds, ['s30']);
    assert.equal(s.stats.dropCandidates, 1);
});

test('A3 拒绝名单逐条具名：缺 id / 太短都在，且不是「查过且不重复」', () => {
    const s = K.scan(crossFloor().concat([{ floor: 99, text: T }, { id: 's31', floor: 31, text: '太短' }]));
    const whys = s.refused.map((r) => r.why).sort();
    assert.deepEqual(whys, ['no-id', 'too-short']);
    const noId = s.refused.find((r) => r.why === 'no-id');
    assert.equal(noId.floor, 99, '没有 id 也要给定位（楼层）');
    assert.equal(typeof noId.at, 'number', '没有 id 也要给位置');
});

test('A4 ★ 已折叠进卷的日报拒绝压实（溯源锚）；负控制：去掉 folded 立刻被并', () => {
    const withFolded = K.scan([
        { id: 'a', floor: 1, text: T, folded: true, volumeId: 'v1' },
        { id: 'b', floor: 2, text: T }
    ]);
    assert.equal(withFolded.face, 'empty', '只剩一条可并的，凑不成组');
    assert.deepEqual(withFolded.refused.map((r) => r.why), ['folded-into-volume']);

    const plain = K.scan([
        { id: 'a', floor: 1, text: T },
        { id: 'b', floor: 2, text: T }
    ]);
    assert.equal(plain.groups.length, 1, '同一批数据只要不标 folded 就会被并 —— 判据不是恒真');
});

test('A5 ★ 范围不同不是重复（scopeOf）；判不出范围既不并也不静默当重复', () => {
    const byScope = K.scan([
        { id: 'a', floor: 1, text: T, branch: 1 },
        { id: 'b', floor: 2, text: T, branch: 2 }
    ], { scopeOf: (r) => r.branch });
    assert.equal(byScope.groups.length, 0);
    assert.equal(byScope.stats.scopeKnown, 2);

    const unknown = K.scan([
        { id: 'a', floor: 1, text: T },
        { id: 'b', floor: 2, text: T }
    ], { scopeOf: () => null });
    assert.equal(unknown.groups.length, 0, '判不了就不并：并错一条比少并一条糟');
    assert.equal(unknown.stats.scopeUnknown, 2);
    assert.deepEqual(unknown.refused.map((r) => r.why), ['scope-unknown', 'scope-unknown']);
});

test('A6 absent（没给数组）与 empty（给了且不重复）不同形', () => {
    assert.equal(K.scan(null).face, 'absent');
    assert.equal(K.scan([{ id: 'a', floor: 1, text: '完全不同的第一句' }, { id: 'b', floor: 2, text: '完全不同的第二句' }]).face, 'empty');
});

test('A7 保留规则：锁定的那条即使楼层更老也留下', () => {
    const s = K.scan([
        { id: 'old', floor: 5, text: T, locked: true },
        { id: 'new', floor: 90, text: T }
    ]);
    assert.equal(s.groups[0].keepId, 'old');
    assert.deepEqual(s.groups[0].dropIds, ['new']);
});

/* ============================ B. 方案 ============================ */

test('B1 ★ 跨楼层并组默认拒绝，并具名「会变空的楼层」', () => {
    const pl = K.plan(crossFloor());
    assert.equal(pl.kind, K.KIND);
    assert.equal(pl.blockers.length, 1);
    assert.equal(pl.blockers[0].reason, 'floors-would-be-uncovered');
    assert.deepEqual(pl.blockers[0].floors, [30], '保留 74，所以空掉的是 30');
    assert.match(pl.blockers[0].text, /空洞回填/);
});

test('B2 显式 allowUncoveredFloors 后 blockers 清空，回执里仍把空洞记下来', () => {
    const pl = K.plan(crossFloor(), { allowUncoveredFloors: true });
    assert.deepEqual(pl.blockers, []);
    assert.deepEqual(pl.receipt.missingFloors, [30], '允许不等于忘记：空洞必须进回执');
    assert.equal(pl.receipt.groups, 1);
    assert.equal(pl.receipt.dropped, 1);
});

test('B3 回执里没有时间：内核不读时钟，同一输入两次方案逐字节相同', () => {
    const a = K.plan(crossFloor(), { allowUncoveredFloors: true });
    const b = K.plan(crossFloor(), { allowUncoveredFloors: true });
    assert.equal(A(a.receipt), A(b.receipt));
    assert.equal(Object.prototype.hasOwnProperty.call(a.receipt, 'at'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(a.receipt, 'ts'), false);
    /* 剥注释再查：本条禁的是「代码里读时钟」，不是「注释里提到时钟」——
     *   同一个病在本仓已经犯过四次（注释 / 字符串 / 测试断言 / 路名），不能再让它以「散文触发判据」的形态活下来。 */
    const codeOnly = read('memory-compaction.js')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/Date\.now/.test(codeOnly), false, '内核代码里不许读时钟（注释不影响判定）');
});

test('B4 同楼层重复不需要楼层空洞：方案直接可执行', () => {
    const pl = K.plan(sameFloor());
    assert.deepEqual(pl.blockers, []);
    assert.deepEqual(pl.receipt.missingFloors, []);
});

/* ============================ C. 压实（零写 + 方案对得上） ============================ */

test('C1 ★ 零写：压实不动传进来的数组与元素', () => {
    const items = sameFloor();
    const before = A(items);
    const pl = K.plan(items);
    const res = K.apply(items, pl, {});
    assert.equal(res.ok, true);
    assert.equal(A(items), before, '入参一分未变（写回主权在调用方）');
    assert.equal(res.items.length, 2);
});

test('C2 合并后的保留条带上溯源：compactedFrom / floors / absorbedFloors', () => {
    const res = K.apply(sameFloor(), K.plan(sameFloor()), {});
    const kept = res.items.find((x) => x.id === 's30b');
    assert.ok(kept, '保留 id 字典序更大的 s30b');
    assert.deepEqual(kept.compactedFrom, ['s30a']);
    assert.deepEqual(kept.floors, [30]);
    assert.deepEqual(kept.absorbedFloors, []);
});

test('C3 apply 不吃「允许」以外的口头承诺：默认仍按判断 A 拒绝', () => {
    const pl = K.plan(crossFloor());
    const res = K.apply(crossFloor(), pl, {});
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'floors-would-be-uncovered');
    assert.deepEqual(res.floors, [30]);
});

test('C4 ★ plan-stale：拿旧方案配新数据必须整单拒绝（半途并一半 = 静默错并）', () => {
    const items = sameFloor();
    const pl = K.plan(items);
    const shrunk = items.filter((x) => x.id !== 's30a');
    const res = K.apply(shrunk, pl, {});
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'plan-stale');
});

test('C5 空方案压实被拒：nothing-to-compact（空 ≠ 成功）', () => {
    const noDup = [{ id: 'a', floor: 1, text: '完全不同的第一句' }, { id: 'b', floor: 2, text: '完全不同的第二句' }];
    const pl = K.plan(noDup);
    assert.equal(pl.face, 'empty');
    const res = K.apply(noDup, pl, {});
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'nothing-to-compact');
});

/* ============================ D. 撤销 ============================ */

test('D1 ★ 撤销逐字节还原到压实前', () => {
    const items = sameFloor();
    const before = A(items);
    const res = K.apply(items, K.plan(items), {});
    const un = K.undo(res.items, res.journal);
    assert.equal(un.ok, true);
    assert.equal(A(un.items), before);
    assert.equal(un.receipt.restored, 1);
    assert.equal(un.receipt.unmerged, 1);
});

test('D2 ★ 撤销按原始下标回插：顺序回原样，不是追加到末尾', () => {
    const items = crossFloor();
    const res = K.apply(items, K.plan(items, { allowUncoveredFloors: true }), { allowUncoveredFloors: true });
    const un = K.undo(res.items, res.journal);
    assert.deepEqual(un.items.map((x) => x.id), ['s30', 's74', 's12'], '顺序必须与压实前一致');
});

test('D3 ★ 二次撤销具名拒绝 already-restored（否则同一份记录会被复制两份）', () => {
    const res = K.apply(sameFloor(), K.plan(sameFloor()), {});
    const once = K.undo(res.items, res.journal);
    const twice = K.undo(once.items, res.journal);
    assert.equal(twice.ok, false);
    assert.equal(twice.reason, 'already-restored');
    assert.equal(once.items.length, 3, '撤销一次就够了，没有变 4 条');
});

test('D4 账本对不上就拒：版本不符 / 根本不是本面的账本', () => {
    assert.equal(K.undo([], { kind: K.KIND, version: '9.9.9' }).reason, 'journal-version');
    assert.equal(K.undo([], { kind: 'other' }).reason, 'journal-absent');
});

/* ============================ E. 导出 ============================ */

test('E1 导出确定性：同一份回执两次导出逐字节相同，无时间戳、无盘上路径', () => {
    const pl = K.plan(sameFloor());
    const a = K.exportText(pl.receipt, { groups: pl.groups });
    const b = K.exportText(pl.receipt, { groups: pl.groups });
    assert.equal(a, b);
    assert.equal(/\/home\/|node_modules/.test(a), false);
    assert.equal(/\d{4}-\d{2}-\d{2}T/.test(a), false);
});

test('E2 leak 拦截：正文里带盘上路径时宁可不导出', () => {
    /* 路径样本必须**拼出来**，不能写死字面量：交叉仓守卫 P1 禁绝对路径字面量
     *   （换一个 checkout 位置，写死的那条判据就变成假的了）。这里要验的是 leak 正则本身认得它。 */
    const pathish = '/' + 'home' + '/' + 'user' + '/x';
    const out = K.exportText({ groups: 1, dropped: 1, savedChars: 3, missingFloors: [], refusedWhy: { [pathish]: 1 } });
    assert.match(out, /导出被拦下/);
});

/* ============================ F. 页面四态 ============================ */

test('F1 absent：引擎没挂 summary 时是「取不到」而不是「没有重复」', () => {
    const v = P.buildView({ kit: kit, plugin: { engine: {} } });
    assert.equal(v.face, 'absent');
    assert.match(v.sections.status.text, /取不到长期记忆这一面/);
    assert.match(v.sections.status.text, /不是\*\*「没有重复的日报」/);
});

test('F2 empty：日报为空与 absent 文案不同形（四种外人一眼能分）', () => {
    const v = P.buildView({ kit: kit, plugin: host({ engine: { summary: { summaries: [], volumes: [] } } }) });
    assert.equal(v.face, 'empty');
    assert.match(v.sections.status.text, /日报是空的（0 条）/);
    assert.notEqual(v.sections.status.text, P.buildView({ kit: kit, plugin: { engine: {} } }).sections.status.text);
});

test('F3 ok：有重复组时六格读数齐全，且「会空的楼层」单独成列', () => {
    const v = P.buildView({ kit: kit, plugin: host({ engine: { summary: { summaries: crossFloor(), volumes: [], historical: [], lockedFacts: [] } } }) });
    assert.equal(v.face, 'ok');
    assert.equal(v.summary.summaries, '3');
    assert.equal(v.summary.groups, '1');
    assert.equal(v.summary.dropCandidates, '1');
    assert.equal(v.sections.merge.rows[0].absorbed, '30', '跨楼层并组要把楼层空洞摆在表里');
    assert.equal(v.sections.merge.face, 'blocked', '默认拒绝执行');
});

test('F4 error：内核算不动时是 error 而不是 empty（要去看报错，不是去写记忆）', () => {
    const boom = { id: 'x', floor: 1, get text() { throw new Error('boom'); } };
    const v = P.buildView({ kit: kit, plugin: host({ engine: { summary: { summaries: [boom] } } }) });
    assert.equal(v.face, 'error');
    assert.match(v.error || '', /kernel-threw/);
});

test('F5 未扫描不是「没有重复」：没有读数时文案直说还没查', () => {
    assert.match(P.groupSection(null).text, /还没查/);
    assert.match(P.refuseSection(null).text, /不是「一条都没被拒」/);
});

/* ============================ G. 真仓接线 ============================ */

test('G1 注册表：Q50 在 list() 里，来源文件真的在盘上', () => {
    const ids = registry.list().map((p) => p.id);
    assert.ok(ids.includes('Q50'), 'Q50 必须被注册表收口（否则页面点了没反应）');
    const row = registry.list().find((p) => p.id === 'Q50');
    assert.equal(row.plan, 'L30-FA2');
    assert.equal(exists(registry.SOURCES.cmp.file), true);
    assert.equal(exists('memory-compaction.js'), true);
});

test('G2 manifest：内核与页面都进了 extra_js（否则真机上一片 absent）', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.ok(m.extra_js.includes('memory-compaction.js'));
    assert.ok(m.extra_js.includes('compaction-page.js'));
});

test('G3 页面形态标准：PAGES.Q50 只有 read + run 两个口（页面簇体检的口径）', () => {
    const pg = P.PAGES.Q50;
    const fns = Object.keys(pg).filter((k) => typeof pg[k] === 'function');
    assert.deepEqual(fns.sort(), ['read', 'run']);
});

test('G4 接线是字面量读：页面源码里必须出现那个全局标识符', () => {
    const src = read('compaction-page.js');
    assert.match(src, /globalThis\.LonShaMemoryCompaction/);
    assert.match(src, /globalThis\.LonShaPlayerFacesStore/);
});

test('G5 出货面不带 emoji / 图标码点（glyph 棘轮：先自检再交给门禁）', () => {
    /* 严查两个会装上真机的模块（箭头 / 告警符 / 各种图标码点都算）。
     *   判据文件不在此列：它带的是 ★，那是本仓测试标题的既有约定（v4210 起同形），不进出货面。 */
    const bad = /[\u2190-\u21FF\u2600-\u27BF\uFE0F\u{1F000}-\u{1FAFF}]/u;
    ['memory-compaction.js', 'compaction-page.js'].forEach((f) => {
        assert.equal(bad.test(read(f)), false, f + ' 里有 emoji / 图标码点');
    });
    const emojiOnly = /[\u{1F000}-\u{1FAFF}\uFE0F]/u;
    assert.equal(emojiOnly.test(read('tests/v4211_l30_fa2_memory_compaction.test.mjs')), false, '判据文件里也不该真出现 emoji');
});

/* ============================ H. 动作真跑 ============================ */

test('H1 ★ apply 真写回 engine.summary.summaries，且不动 volumes / lockedFacts', async () => {
    const plugin = host();
    const before = plugin.engine.summary.summaries.length;
    const r = await P.PAGES.Q50.run(plugin, 'apply', {});
    assert.equal(r.ok, true, A(r));
    assert.equal(r.writeBack.target, 'engine.summary.summaries');
    assert.equal(r.writeBack.before, before);
    assert.equal(r.writeBack.after, before - 1);
    assert.equal(plugin.engine.summary.summaries.length, before - 1, '真的写回了宿主');
    assert.equal(plugin.engine.summary.summaries.some((x) => x.id === 's30a'), false);
    assert.equal(plugin.engine.summary.volumes.length, 1, '别的面一概不动');
    assert.equal(plugin.engine.summary.lockedFacts.length, 1);
});

test('H2 ★ undo 真写回，逐字节回到压实前', async () => {
    const plugin = host();
    const before = A(plugin.engine.summary.summaries);
    await P.PAGES.Q50.run(plugin, 'apply', {});
    assert.notEqual(A(plugin.engine.summary.summaries), before);
    const r = await P.PAGES.Q50.run(plugin, 'undo', {});
    assert.equal(r.ok, true, A(r));
    assert.equal(A(plugin.engine.summary.summaries), before, '撤销后逐字节相同');
});

test('H3 落盘：回执与撤销账本都写进玩家面存储，并如实报 persisted', async () => {
    const plugin = host();
    const r = await P.PAGES.Q50.run(plugin, 'apply', {});
    assert.equal(r.persisted, true);
    assert.equal(r.journalSaved, true);
    const page = store.read(plugin, 'Q50');
    assert.ok(page && page.receipt, '回执必须落盘（否则重启后「压实过没有」答不出）');
    assert.ok(page.journal, '撤销账本必须落盘（否则重启后撤不回来）');
});

test('H4 ★ 账本超单页 8KB 时只落回执，并明说账本没落（不许说「已保存」）', async () => {
    const big = '这'.repeat(9000);  // 9000 字 > 单页 8192 上限：账本落不进去是常态，不是异常
    const items = [
        { id: 'b1', floor: 1, text: big },
        { id: 'b2', floor: 1, text: big },
        { id: 'b3', floor: 2, text: '别的' }
    ];
    const plugin = host({ engine: { summary: { summaries: items, volumes: [], historical: [], lockedFacts: [] } } });
    const r = await P.PAGES.Q50.run(plugin, 'apply', {});
    assert.equal(r.ok, true);
    assert.equal(r.journalSaved, false, '账本没落必须如实报');
    assert.equal(r.reason, 'journal-too-big');
    const page = store.read(plugin, 'Q50');
    assert.ok(page.receipt, '回执仍然落盘');
    assert.equal(page.journal, undefined, '账本没落就是没落，不许留半份');
});

test('H5 动作名不认识就具名拒绝（不是「成功但没做事」）', async () => {
    const r = await P.PAGES.Q50.run(host(), 'whatever', {});
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'unknown-action');
});
