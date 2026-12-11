// tests/v4221_l30_fa12_snapshot_diff.test.mjs - L30-FA12 记忆快照对比
// 内核 snapshot-row-diff.js（行身份对齐 / 新增·消失·变更·未变 / 五档 face / 导出）
// 玩家面 snapshot-diff-page.js（Q60：三张表、并排逐格、导出 md/tsv、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../snapshot-row-diff.js')).default;
globalThis.LonShaSnapshotRowDiff = K;
const PG = (await import('../snapshot-diff-page.js')).default;
globalThis.LonShaSnapshotDiffPage = PG;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const NL = String.fromCharCode(10);
const clone = (x) => JSON.parse(JSON.stringify(x));

const BEFORE = [
  { id: 'm1', text: '阿离在雨里等', tier: 'mandatory' },
  { id: 'm2', text: '旧账', tier: 'optional', n: 1 },
  { id: 'm3', text: '要走' },
  { id: 'm9', text: '只在 before' }
];
const AFTER = [
  { id: 'm1', text: '阿离在雨里等', tier: 'mandatory' },
  { id: 'm2', text: '旧账', tier: 'optional', n: 2 },
  { id: 'm4', text: '新来的' },
  { id: 'm5', text: '也新' }
];

/* ============== A 内核面 ============== */
test('v4221 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数', () => {
  for (const k of ['plan', 'verify', 'stateLine', 'exportText', 'normSide', 'fieldDiff', 'kindOf', 'sig']) {
    assert.equal(typeof K[k], 'function', k);
  }
  for (const f of ['snapshot-row-diff.js', 'snapshot-diff-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
  }
});

test('v4221 A2. ★★ 纯函数：同一份两侧两次对比逐字相同', () => {
  assert.deepEqual(K.plan({ before: BEFORE, after: AFTER }), K.plan({ before: BEFORE, after: AFTER }));
});

test('v4221 A3. ★★★ 内核不持有写回通道，applied 恒 false', () => {
  const s = read('snapshot-row-diff.js');
  assert.equal(s.includes('storage'), false);
  assert.equal(s.includes('write('), false);
  assert.equal(K.plan({ before: BEFORE, after: AFTER }).applied, false);
});

test('v4221 A4. ★★ 内核不用正则', () => {
  const s = read('snapshot-row-diff.js');
  assert.equal(s.includes('RegExp'), false);
  assert.equal(s.includes('new Reg'), false);
});

/* ============== B 身份与对齐 ============== */
test('v4221 B1. ★★★ 行身份认 id / key / rowId 三种，不认别的', () => {
  assert.equal(K.idOf({ id: 'a' }), 'a');
  assert.equal(K.idOf({ key: 'b' }), 'b');
  assert.equal(K.idOf({ rowId: 'c' }), 'c');
  assert.equal(K.idOf({ name: 'd' }), '');
  assert.equal(K.idOf(null), '');
});

test('v4221 B2. ★★★ 两侧可以是数组，也可以是 {rows} / {items}', () => {
  const a = K.plan({ before: BEFORE, after: AFTER });
  const b = K.plan({ before: { rows: BEFORE }, after: { items: AFTER } });
  assert.equal(a.counts.added, b.counts.added);
  assert.equal(a.counts.removed, b.counts.removed);
  assert.equal(a.counts.changed, b.counts.changed);
});

test('v4221 B3. ★★★ 有 rows 数组但为空 = empty；根本没给 = absent（不同形）', () => {
  assert.equal(K.plan({ before: [], after: [] }).face, 'empty');
  assert.equal(K.plan({ before: undefined, after: [] }).face, 'absent');
  assert.equal(K.plan({ before: {}, after: [] }).face, 'absent');
});

test('v4221 B4. ★★★ 缺哪一侧要说出来（不是「没有差异」）', () => {
  const r = K.plan({ after: AFTER });
  assert.equal(r.face, 'absent');
  assert.ok(r.why.includes('没给 before'), r.why);
  const r2 = K.plan({ before: BEFORE });
  assert.ok(r2.why.includes('没给 after'), r2.why);
});

/* ============== C 分类 ============== */
test('v4221 C1. ★★★ 新增 / 消失 / 变更 / 未变 四类各自点名', () => {
  const r = K.plan({ before: BEFORE, after: AFTER });
  assert.deepEqual(r.ids.added, ['m4', 'm5']);
  assert.deepEqual(r.ids.removed, ['m3', 'm9']);
  assert.deepEqual(r.ids.changed, ['m2']);
  assert.deepEqual(r.unchangedIds, ['m1']);
  assert.equal(r.face, 'diff');
});

test('v4221 C2. ★★★ 顺序跟着自己的那一侧走（after 序给新增、before 序给消失）', () => {
  const r = K.plan({ before: [{ id: 'z' }, { id: 'y' }], after: [{ id: 'b' }, { id: 'a' }] });
  assert.deepEqual(r.ids.removed, ['z', 'y']);
  assert.deepEqual(r.ids.added, ['b', 'a']);
});

test('v4221 C3. ★★ 计数四项之和能对回两侧行数', () => {
  const r = K.plan({ before: BEFORE, after: AFTER });
  const c = r.counts;
  assert.equal(c.added + c.unchanged + c.changed, c.afterRows);
  assert.equal(c.removed + c.unchanged + c.changed, c.beforeRows);
});

test('v4221 C4. ★★★ 未变样本有上限，超了要有截断标志（不写成「就这些」）', () => {
  const many = [];
  for (let i = 0; i < 80; i++) many.push({ id: 'r' + i, v: 1 });
  const r = K.plan({ before: many, after: many });
  assert.equal(r.counts.unchanged, 80);
  assert.equal(r.unchangedIds.length, 50);
  assert.equal(r.unchangedIdsTruncated, true);
});

test('v4221 C5. ★★ 一侧为空另一侧有行：全算新增（不是「一样」）', () => {
  const r = K.plan({ before: [], after: AFTER });
  assert.equal(r.counts.added, AFTER.length);
  assert.equal(r.counts.removed, 0);
  assert.equal(r.face, 'diff');
});

/* ============== D 三态与逐格 ============== */
test('v4221 D1. ★★★ null / 0 / missing 三者不同形', () => {
  const tri = K.plan({
    before: [{ id: 'a', v: null }, { id: 'b', v: 0 }, { id: 'c' }],
    after: [{ id: 'a', v: 0 }, { id: 'b', v: '' }, { id: 'c', v: null }]
  });
  const kinds = tri.rows.changed.map((c) => c.fields.map((f) => f.before.kind + '->' + f.after.kind));
  assert.deepEqual(kinds, [['null->number'], ['number->string'], ['missing->null']]);
});

test('v4221 D2. ★★★ 类型变了要单独标（kindChanged）', () => {
  const r = K.plan({ before: [{ id: 'a', v: 1 }], after: [{ id: 'a', v: '1' }] });
  assert.equal(r.rows.changed[0].fields[0].kindChanged, true);
});

test('v4221 D3. ★★★ 对象字面量键序不同不算变更（按签名比，不按字面量）', () => {
  const r = K.plan({ before: [{ id: 'a', o: { x: 1, y: 2 } }], after: [{ id: 'a', o: { y: 2, x: 1 } }] });
  assert.equal(r.counts.changed, 0);
  assert.equal(r.face, 'same');
});

test('v4221 D4. ★★★ 每个 changed 行至少带一格前后值，且前后不同', () => {
  const r = K.plan({ before: BEFORE, after: AFTER });
  for (const c of r.rows.changed) {
    assert.ok(c.fields.length > 0, c.id);
    for (const f of c.fields) {
      assert.notEqual(f.before.kind + ':' + f.before.value, f.after.kind + ':' + f.after.value);
    }
  }
});

test('v4221 D5. ★★ 行摘要从 name/text/title 取，取不到就说「（无摘要）」', () => {
  assert.equal(K.labelOf({ text: '阿离' }), '阿离');
  assert.equal(K.labelOf({ id: 'x' }), '（无摘要）');
});

/* ============== E 有界 ============== */
test('v4221 E1. ★★★ 每桶最多列 maxRows 行，余下如实报条数', () => {
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ id: 'r' + i });
  const r = K.plan({ before: [], after: many, maxRows: 5 });
  assert.equal(r.counts.added, 30);
  assert.equal(r.rows.added.length, 5);
  assert.equal(r.truncatedCounts.added, 25);
  assert.equal(r.capped, true);
});

test('v4221 E2. ★★★ 截断的结果自证仍要过（守恒用全量计数，不是可见行数）', () => {
  const many = [];
  for (let i = 0; i < 300; i++) many.push({ id: 'r' + i, v: i });
  const r = K.plan({ before: many.map((x) => ({ id: x.id, v: x.v - 1 })), after: many, maxRows: 5 });
  assert.equal(r.capped, true);
  assert.deepEqual(K.verify(r).problems, []);
});

test('v4221 E3. ★★ 每行最多列 12 格，余下报 moreFields', () => {
  const b = { id: 'a' };
  const a = { id: 'a' };
  for (let i = 0; i < 20; i++) { b['f' + i] = 0; a['f' + i] = 1; }
  const r = K.plan({ before: [b], after: [a] });
  assert.equal(r.rows.changed[0].fieldCount, 20);
  assert.equal(r.rows.changed[0].fields.length, 12);
  assert.equal(r.rows.changed[0].moreFields, 8);
  assert.equal(r.counts.fields, 20);
});

/* ============== F 五档 face ============== */
test('v4221 F1. ★★★ 同一 id 出现两次 = broken（对齐是猜的）', () => {
  const r = K.plan({ before: [{ id: 'a' }, { id: 'a' }], after: [] });
  assert.equal(r.face, 'broken');
  assert.deepEqual(r.dupIds, ['a']);
});

test('v4221 F2. ★★★ 没有 id 的行 = broken 并报条数', () => {
  const r = K.plan({ before: [{ text: 'x' }], after: [] });
  assert.equal(r.face, 'broken');
  assert.equal(r.counts.noId, 1);
});

test('v4221 F3. ★★ 逐行一致 = same，且 why 说的是「逐行对齐」', () => {
  const r = K.plan({ before: [{ id: 'a', v: 1 }], after: [{ id: 'a', v: 1 }] });
  assert.equal(r.face, 'same');
  assert.ok(r.why.includes('逐行'), r.why);
});

test('v4221 F4. ★★★ empty 的文案不许写成「完全一样」', () => {
  const r = K.plan({ before: [], after: [] });
  assert.equal(r.face, 'empty');
  assert.ok(r.why.includes('不是'), r.why);
});

test('v4221 F5. ★★ 畸形输入不抛，收敛成 absent', () => {
  assert.equal(K.plan({ before: 'x', after: 5 }).face, 'absent');
  assert.equal(K.plan(null).face, 'absent');
  assert.equal(K.plan({ before: { rows: 'no' }, after: [] }).face, 'absent');
});

/* ============== G 自证 ============== */
test('v4221 G1. ★★★ 真结果上自证必过（各档 face 都试一遍）', () => {
  const cases = [
    K.plan({ before: BEFORE, after: AFTER }),
    K.plan({ before: [{ id: 'a' }], after: [{ id: 'a' }] }),
    K.plan({ before: [], after: [] }),
    K.plan({ before: [{ id: 'a' }, { id: 'a' }], after: [] }),
    K.plan({ after: AFTER })
  ];
  for (const r of cases) {
    assert.equal(K.verify(r).ok, true, r.face + ':' + JSON.stringify(K.verify(r).problems));
  }
});

test('v4221 G2. ★★★ 给了原始两侧 = recomputed；只给结果 = internal（并明说验不了内容）', () => {
  const r = K.plan({ before: BEFORE, after: AFTER });
  assert.equal(K.verify(r, BEFORE, AFTER).mode, 'recomputed');
  assert.equal(K.verify(r).mode, 'internal');
});

test('v4221 G3. ★★★ 改小新增数：点名 added-count-drift', () => {
  const r = clone(K.plan({ before: BEFORE, after: AFTER }));
  r.counts.added = 1;
  assert.ok(K.verify(r).problems.includes('added-count-drift'));
});

test('v4221 G4. ★★★ 同一个 id 塞进两个桶：点名 id-in-two-buckets', () => {
  const r = clone(K.plan({ before: BEFORE, after: AFTER }));
  r.ids.added.push('m2');
  assert.ok(K.verify(r).problems.some((p) => p.includes('id-in-two-buckets')), JSON.stringify(K.verify(r).problems));
});

test('v4221 G5. ★★★ 把 diff 说成 same：点名 face-same-with-changes', () => {
  const r = clone(K.plan({ before: BEFORE, after: AFTER }));
  r.face = 'same';
  assert.ok(K.verify(r).problems.includes('face-same-with-changes'));
});

test('v4221 G6. ★★★ 改 applied 为 true：点名 applied-not-false', () => {
  const r = clone(K.plan({ before: BEFORE, after: AFTER }));
  r.applied = true;
  assert.ok(K.verify(r).problems.includes('applied-not-false'));
});

test('v4221 G7. ★★★ 变更行里塞一格前后相同的：点名 equal-cell-in-change', () => {
  const r = clone(K.plan({ before: BEFORE, after: AFTER }));
  const f = r.rows.changed[0].fields[0];
  f.after = { kind: f.before.kind, value: f.before.value, truncated: false };
  assert.ok(K.verify(r).problems.some((p) => p.includes('equal-cell-in-change')), JSON.stringify(K.verify(r).problems));
});

test('v4221 G8. ★★★ 藏掉变更行但留着 fields 计数：点名 fields-without-changed-rows', () => {
  const r = clone(K.plan({ before: BEFORE, after: AFTER }));
  r.rows.changed = [];
  r.truncatedCounts.changed = 0;
  r.counts.changed = 0;
  assert.ok(K.verify(r).problems.includes('fields-without-changed-rows'));
});

test('v4221 G9. ★★ 截断数被抹掉：点名 added-count-drift', () => {
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ id: 'r' + i });
  const r = clone(K.plan({ before: [], after: many, maxRows: 5 }));
  r.truncatedCounts.added = 0;
  assert.ok(K.verify(r).problems.includes('added-count-drift'));
});

/* ============== H 玩家面 Q60 ============== */
test('v4221 H1. ★★★ 内核缺席：页报 absent（不是「两侧一样」）', () => {
  const bak = globalThis.LonShaSnapshotRowDiff;
  delete globalThis.LonShaSnapshotRowDiff;
  try {
    const page = PG.PAGES.Q60.read({ plugin: {}, kit: kit, before: BEFORE, after: AFTER });
    assert.equal(page.face, 'absent');
    assert.ok(String(page.text).includes('不是'), String(page.text));
  } finally {
    globalThis.LonShaSnapshotRowDiff = bak;
  }
});

test('v4221 H2. ★★★ 缺 before 的页面文案：说「比不了」，不说「没有差异」', () => {
  const page = PG.PAGES.Q60.read({ plugin: {}, kit: kit, after: AFTER });
  const s = JSON.stringify(page);
  assert.ok(s.includes('算不出'), s.slice(0, 600));
  assert.ok(s.includes('不是'), s.slice(0, 600));
});

test('v4221 H3. ★★★ KPI 是真读数（与内核同一组数）', () => {
  const page = PG.PAGES.Q60.read({ plugin: {}, kit: kit, before: BEFORE, after: AFTER });
  const r = K.plan({ before: BEFORE, after: AFTER });
  const m = {};
  for (const k of page.kpis) m[k.label] = k.value;
  assert.equal(m['新增'], String(r.counts.added));
  assert.equal(m['消失'], String(r.counts.removed));
  assert.equal(m['变更'], String(r.counts.changed));
  assert.equal(m['未变'], String(r.counts.unchanged));
  assert.equal(m['自证'], '通过');
});

test('v4221 H4. ★★★ 三张表各自分开：新增 / 消失 / 变更逐格', () => {
  const v = PG.buildView({ before: BEFORE, after: AFTER });
  assert.equal(PG.addedSection(v).rows.length, 2);
  assert.equal(PG.removedSection(v).rows.length, 2);
  assert.equal(PG.changedSection(v).rows.length, 1);
  assert.equal(PG.unchangedSection(v).text.startsWith('1 行未变'), true);
});

test('v4221 H5. ★★★ 变更表是「字段 + before + after」三列并排，且带类型前缀', () => {
  const v = PG.buildView({ before: BEFORE, after: AFTER });
  const row = PG.changedSection(v).rows[0];
  assert.equal(row.id, 'm2');
  assert.equal(row.field, 'n');
  assert.equal(row.before, 'number:1');
  assert.equal(row.after, 'number:2');
});

test('v4221 H6. ★★★ 新增表带摘要（取 after 的 text），消失表取 before 的', () => {
  const v = PG.buildView({ before: BEFORE, after: AFTER });
  const added = PG.addedSection(v).rows.map((x) => x.label);
  assert.ok(added.includes('新来的'), added.join(','));
  const removed = PG.removedSection(v).rows.map((x) => x.label);
  assert.ok(removed.includes('只在 before'), removed.join(','));
});

test('v4221 H7. ★★★ 截断时文案如实报「余 N 行未列」', () => {
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ id: 'r' + i, text: 't' + i });
  const v = PG.buildView({ before: [], after: many, maxRows: 5 });
  const s = PG.addedSection(v);
  assert.equal(s.rows.length, 5);
  assert.ok(s.text.includes('余 25 行未列'), s.text);
});

test('v4221 H8. ★★★ 动作 preview：计数是真读数、自证是 recomputed', async () => {
  const r = await PG.PAGES.Q60.run({}, 'preview', { before: BEFORE, after: AFTER });
  assert.equal(r.face, 'diff');
  assert.equal(r.added, '2');
  assert.equal(r.changed, '1');
  assert.deepEqual(r.changedIds, ['m2']);
  assert.equal(r.verified, true);
  assert.equal(r.mode, 'recomputed');
});

test('v4221 H9. ★★★ 动作 export-md：导出的是真实对照（含新增表与变更并排）', async () => {
  const r = await PG.PAGES.Q60.run({}, 'export-md', { before: BEFORE, after: AFTER });
  assert.equal(r.ok, true);
  assert.equal(r.format, 'md');
  assert.ok(r.text.includes('记忆快照对比'), r.text.slice(0, 200));
  assert.ok(r.text.includes('| m4 |'), r.text.slice(0, 800));
  assert.ok(r.text.includes('number:1'), r.text.slice(0, 900));
  assert.equal(r.chars, r.text.length);
});

test('v4221 H10. ★★★ 动作 export-tsv：表头齐、变更行列类型前缀', async () => {
  const r = await PG.PAGES.Q60.run({}, 'export-tsv', { before: BEFORE, after: AFTER });
  assert.equal(r.ok, true);
  const lines = r.text.split(NL);
  assert.equal(lines[0], ['bucket', 'id', 'field', 'before', 'after', 'label'].join('\t'));
  assert.ok(lines.some((l) => l.startsWith('added\tm4\t')), r.text);
  assert.ok(lines.some((l) => l.startsWith('changed\tm2\tn\tnumber:1\tnumber:2')), r.text);
});

test('v4221 H11. ★★★ 落盘：真写了才叫 persisted，回执不含记忆正文', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const r = await PG.PAGES.Q60.run(fakePlugin, 'save-receipt', { before: BEFORE, after: AFTER });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.persisted, true, JSON.stringify(r));
  assert.equal(r.receipt.face, 'diff');
  assert.equal(r.receipt.added, '2');
  assert.deepEqual(r.receipt.changedIds, ['m2']);
  assert.equal(JSON.stringify(r.receipt).includes('阿离'), false);
});

test('v4221 H12. ★★ 没有写入口：如实报 store-absent', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { face: 'diff' });
    assert.equal(w.reason, 'store-absent');
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4221 H13. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q60.run(null, 'nope', {});
  assert.equal(r.reason, 'unknown-action');
});

test('v4221 H14. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'));
  assert.equal(s.rows.length, 0);
});

test('v4221 H15. ★★ 页面不出绝对路径、不出 object Object', () => {
  const page = JSON.stringify(PG.PAGES.Q60.read({ plugin: {}, kit: kit, before: BEFORE, after: AFTER }));
  const abs = String.fromCharCode(47) + 'home' + String.fromCharCode(47);
  assert.equal(page.includes(abs), false);
  assert.equal(page.includes('object Object'), false);
});

test('v4221 H16. ★★★ 页也能从 current.before / current.after 取两侧', () => {
  const v = PG.buildView({ current: { before: BEFORE, after: AFTER } });
  assert.equal(v.face, 'diff');
  assert.equal(v.result.counts.added, 2);
});

/* ============== I 仓内证据与登记 ============== */
test('v4221 I1. ★★★ 与 snapshot-checkpoint 分工：它按键面 / 路径，本包按行 id', () => {
  const cp = read('snapshot-checkpoint.js');
  assert.ok(cp.includes('diffPayloads'));
  assert.equal(cp.includes('LonShaSnapshotRowDiff'), false);
  const mine = read('snapshot-row-diff.js');
  assert.ok(mine.includes('byId'));
  assert.equal(mine.includes('onlyInA'), false);
});

test('v4221 I2. ★★★ 宿主里没有这份行级对照：这一面只能自己算', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaSnapshotRowDiff'), false);
  assert.equal(s.includes('snapshot_row_diff'), false);
});

test('v4221 I3. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('snapshot-row-diff.js'));
  assert.ok(m.extra_js.includes('snapshot-diff-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('snapshot-diff-page.js'));
  assert.ok(reg.includes('srd'));
});

test('v4221 I4. ★ Q60 真在注册表的页面清单里', async () => {
  const reg = (await import('../player-page-registry.js')).default;
  const ids = reg.list().map((p) => p.id);
  assert.ok(ids.includes('Q60'), ids.slice(-6).join(','));
});

test('v4221 I5. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['snapshot-row-diff.js', 'snapshot-diff-page.js']) {
    const s = read(f);
    assert.ok(s.includes(String.fromCharCode(39) + 'use strict' + String.fromCharCode(39)), f);
    assert.ok(s.trim().endsWith('}));'), f);
  }
});
