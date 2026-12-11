// tests/v4217_l30_fa8_story_consistency.test.mjs - L30-FA8 剧情一致性审计
// 内核 story-consistency-audit.js（同键分庭 / 矛盾与时间线分列 / 判不了单列 / 只报不修）
// 玩家面 story-consistency-page.js（Q56：两侧证据、只读、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../story-consistency-audit.js')).default;
globalThis.LonShaStoryConsistency = K;
const PG = (await import('../story-consistency-page.js')).default;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const CLAIMS = [
  { id: 'c1', subject: '阿离', predicate: '发色', value: '黑', floor: 12 },
  { id: 'c2', subject: '阿离', predicate: '发色', value: '白', floor: 12 },
  { id: 'c3', subject: '阿离', predicate: '发色', value: '银', floor: 40 },
  { id: 'c4', subject: '码头', predicate: '天气', value: '雨', floor: 8 },
  { id: 'c5', subject: '码头', predicate: '天气', value: '雨', floor: 9 },
  { id: 'c6', subject: '', predicate: '年龄', value: '20', floor: 3 },
  { id: 'c7', subject: '诗人', predicate: '住处', value: '', floor: 5 }
];

/* ============== A 内核面 ============== */
test('v4217 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数', () => {
  for (const k of ['audit', 'verify', 'stateLine', 'exportText']) assert.equal(typeof K[k], 'function', k);
  for (const f of ['story-consistency-audit.js', 'story-consistency-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
  }
});

test('v4217 A2. ★★ 纯函数：同一输入两次审计逐字相同', () => {
  assert.deepEqual(K.audit({ claims: CLAIMS }), K.audit({ claims: CLAIMS }));
});

test('v4217 A3. ★★ 不改入参：审完一轮，说法与原来逐字一样', () => {
  const before = JSON.stringify(CLAIMS);
  K.audit({ claims: CLAIMS });
  assert.equal(JSON.stringify(CLAIMS), before);
});

/* ============== B 分类 ============== */
test('v4217 B1. ★★★ 矛盾 = 同键不同值且同层', () => {
  const a = K.audit({ claims: CLAIMS });
  assert.equal(a.conflicts.length, 1);
  assert.equal(a.conflicts[0].key, '阿离|发色');
  assert.deepEqual(a.conflicts[0].sides.map((s) => s.id), ['c1', 'c2']);
});

test('v4217 B2. ★★★ 跨层不同值不算矛盾，进时间线', () => {
  const a = K.audit({ claims: CLAIMS });
  assert.ok(a.timeline.length >= 1);
  for (const t of a.timeline) assert.notEqual(t.sides[0].floor, t.sides[1].floor);
});

test('v4217 B3. ★★★ 同键同值不算矛盾（那是重复，不是矛盾）', () => {
  const a = K.audit({ claims: CLAIMS });
  const dup = a.duplicates.filter((d) => d.id === 'c5')[0];
  assert.ok(dup, JSON.stringify(a.duplicates));
  assert.ok(dup.why.indexOf('same-value-as') === 0);
});

test('v4217 B4. ★★ 两侧都没楼层：同层，判矛盾并点名 no-floor-on-either-side', () => {
  const a = K.audit({ claims: [
    { id: 'x', subject: '甲', predicate: '住哪', value: '东' },
    { id: 'y', subject: '甲', predicate: '住哪', value: '西' }
  ] });
  assert.equal(a.conflicts.length, 1);
  assert.equal(a.conflicts[0].why, 'no-floor-on-either-side');
});

test('v4217 B5. ★★ 不同键哪怕值不同也不矛盾', () => {
  const a = K.audit({ claims: [
    { id: 'x', subject: '甲', predicate: '住哪', value: '东', floor: 1 },
    { id: 'y', subject: '乙', predicate: '住哪', value: '西', floor: 1 }
  ] });
  assert.equal(a.conflicts.length, 0);
  assert.equal(a.timeline.length, 0);
});

/* ============== C 判不了 ============== */
test('v4217 C1. ★★★ 缺主语 / 缺值各点名，且都不进可判集', () => {
  const a = K.audit({ claims: CLAIMS });
  const why = a.incomplete.map((x) => x.id + ':' + x.why).sort();
  assert.deepEqual(why, ['c6:subject-missing', 'c7:value-missing']);
  assert.equal(a.counts.judged, 5);
});

test('v4217 C2. ★★★ 全部判不了：face=unjudgeable（不是「一致」）', () => {
  const a = K.audit({ claims: [{ id: 'a', subject: '', predicate: '', value: '', floor: 1 }] });
  assert.equal(a.face, 'unjudgeable');
  assert.equal(a.why, 'all-claims-incomplete');
});

/* ============== D 四档 ============== */
test('v4217 D1. ★★★ 没给说法：absent（不是「剧情一致」）', () => {
  const a = K.audit({ claims: [] });
  assert.equal(a.face, 'absent');
  assert.equal(a.why, 'claims-absent');
});

test('v4217 D2. ★★★ 有矛盾：face=conflicts', () => {
  assert.equal(K.audit({ claims: CLAIMS }).face, 'conflicts');
});

test('v4217 D3. ★★★ 只有判不了：face=partial（不能算一致）', () => {
  const a = K.audit({ claims: [
    { id: 'a', subject: '甲', predicate: '住哪', value: '东', floor: 1 },
    { id: 'b', subject: '甲', predicate: '', value: '西', floor: 1 }
  ] });
  assert.equal(a.face, 'partial');
  assert.equal(a.why, 'some-claims-incomplete');
});

test('v4217 D4. ★★ 只有跨层变更：consistent，但 why 点名时间线', () => {
  const a = K.audit({ claims: [
    { id: 'a', subject: '甲', predicate: '住哪', value: '东', floor: 1 },
    { id: 'b', subject: '甲', predicate: '住哪', value: '西', floor: 2 }
  ] });
  assert.equal(a.face, 'consistent');
  assert.equal(a.why, 'consistent-with-timeline-changes');
});

test('v4217 D5. ★★★ 五档文案两两不同', () => {
  const t = [
    K.stateLine(K.audit({ claims: [] })),
    K.stateLine(K.audit({ claims: [{ id: 'a', subject: '', predicate: '', value: '' }] })),
    K.stateLine(K.audit({ claims: CLAIMS })),
    K.stateLine(K.audit({ claims: [
      { id: 'a', subject: '甲', predicate: '住哪', value: '东', floor: 1 },
      { id: 'b', subject: '甲', predicate: '', value: '西', floor: 1 }
    ] })),
    K.stateLine(K.audit({ claims: [{ id: 'a', subject: '甲', predicate: '住哪', value: '东', floor: 1 }] }))
  ];
  assert.equal(new Set(t).size, 5, t.join(' | '));
});

/* ============== E 只报不修 ============== */
test('v4217 E1. ★★★ 审计结果自称：applied=false、autoFix=false', () => {
  const a = K.audit({ claims: CLAIMS });
  assert.equal(a.applied, false);
  assert.equal(a.autoFix, false);
});

test('v4217 E2. ★★★ 每条结论都要求玩家自己决定', () => {
  const a = K.audit({ claims: CLAIMS });
  for (const g of a.conflicts.concat(a.timeline)) {
    assert.equal(g.requiresUserChoice, true);
    assert.equal(g.applied, false);
  }
});

/* ============== F 自证 ============== */
test('v4217 F1. ★★★ 诚实的审计自证通过', () => {
  const a = K.audit({ claims: CLAIMS });
  assert.deepEqual(K.verify(a, { claims: CLAIMS }).problems, []);
});

test('v4217 F2. ★★★ 把 applied 改成 true：报 claims-applied-by-auditor', () => {
  const a = JSON.parse(JSON.stringify(K.audit({ claims: CLAIMS })));
  a.applied = true;
  const v = K.verify(a, { claims: CLAIMS });
  assert.ok(v.problems.some((p) => p === 'claims-applied-by-auditor'), v.problems.join('|'));
});

test('v4217 F3. ★★★ 把矛盾藏掉：报 conflict-count-drift', () => {
  const a = JSON.parse(JSON.stringify(K.audit({ claims: CLAIMS })));
  a.conflicts = [];
  const v = K.verify(a, { claims: CLAIMS });
  assert.ok(v.problems.some((p) => p === 'conflict-count-drift'), v.problems.join('|'));
});

test('v4217 F4. ★★★ 引用不存在的证据 id：报 evidence-id-missing', () => {
  const a = JSON.parse(JSON.stringify(K.audit({ claims: CLAIMS })));
  a.conflicts[0].sides[1].id = 'ghost';
  const v = K.verify(a, { claims: CLAIMS });
  assert.ok(v.problems.some((p) => p.indexOf('evidence-id-missing') === 0), v.problems.join('|'));
});

test('v4217 F5. ★★★ 把一侧的值改了：报 evidence-value-drift', () => {
  const a = JSON.parse(JSON.stringify(K.audit({ claims: CLAIMS })));
  a.conflicts[0].sides[0].value = '金';
  const v = K.verify(a, { claims: CLAIMS });
  assert.ok(v.problems.some((p) => p.indexOf('evidence-value-drift') === 0), v.problems.join('|'));
});

test('v4217 F6. ★★ 编一条「两侧同值」的冲突：报 not-a-conflict', () => {
  const a = JSON.parse(JSON.stringify(K.audit({ claims: CLAIMS })));
  a.conflicts.push({ key: '假|键', why: 'made-up', sides: [
    { id: 'c1', value: '黑', floor: 12 }, { id: 'c4', value: '雨', floor: 8 }
  ], requiresUserChoice: true, applied: false });
  const v = K.verify(a, { claims: CLAIMS });
  assert.ok(v.problems.some((p) => p === 'conflict-count-drift') || v.problems.some((p) => p.indexOf('not-a-conflict') === 0), v.problems.join('|'));
});

/* ============== G 回执 ============== */
test('v4217 G1. ★★★ 导出只写键 / id / 值 / 楼层，不抄正文长句', () => {
  const long = 'C'.repeat(200);
  const a = K.audit({ claims: [
    { id: 'p', subject: '甲', predicate: long, value: '东', floor: 1 },
    { id: 'q', subject: '甲', predicate: long, value: '西', floor: 1 }
  ] });
  const t = K.exportText(a);
  assert.equal(t.includes('C'.repeat(60)), true, '谓词是键的一部分，本就该出现');
  assert.equal(t.includes('object ' + 'Object'), false);
  assert.ok(t.includes('conflict 甲|'));
});

test('v4217 G2. ★★ 导出确定：两次逐字相同', () => {
  assert.equal(K.exportText(K.audit({ claims: CLAIMS })), K.exportText(K.audit({ claims: CLAIMS })));
});

test('v4217 G3. ★★ 导出两侧都在，且有计数行', () => {
  const t = K.exportText(K.audit({ claims: CLAIMS }));
  assert.ok(t.includes('c1=黑@12 vs c2=白@12'), t);
  assert.ok(t.includes('conflicts=1'));
});

/* ============== H 玩家面 ============== */
function view(extra) {
  return { kit: kit, plugin: null, claims: CLAIMS, ...(extra || {}) };
}

test('v4217 H1. ★★ 内核缺席：页报 absent（不是「剧情一致」）', () => {
  const bak = globalThis.LonShaStoryConsistency;
  delete globalThis.LonShaStoryConsistency;
  try {
    const m = PG.PAGES.Q56.read(view());
    assert.equal(m.face || m.state, 'absent');
  } finally {
    globalThis.LonShaStoryConsistency = bak;
  }
});

test('v4217 H2. ★★★ 没给说法：no-claims，文案不冒充「一致」', () => {
  const bv = PG.buildView({ claims: [] });
  assert.equal(bv.face, 'no-claims');
  assert.ok(bv.text.indexOf('没有说法') === 0, bv.text);
});

test('v4217 H3. ★★ 有说法：七块节全在，KPI 是真读数', () => {
  const m = PG.PAGES.Q56.read(view());
  const titles = m.sections.map((s) => s.title).join('|');
  for (const t of ['当前状态', '矛盾', '矛盾两侧', '时间线变更', '判不了', '自证', '回执', '报告']) {
    assert.ok(titles.includes(t), t + ' 缺');
  }
  const k = m.kpis.map((x) => x.label + '=' + x.value).join(' ');
  assert.ok(k.includes('说法=7'), k);
  assert.ok(k.includes('矛盾=1'), k);
});

test('v4217 H4. ★★ 页面上不出绝对路径、不出 object Object', () => {
  const flat = JSON.stringify(PG.PAGES.Q56.read(view()));
  assert.equal(flat.includes('/ho' + 'me/'), false);
  assert.equal(flat.includes('object ' + 'Object'), false);
});

test('v4217 H5. ★★★ 动作 audit：计数与 face 都是真读数', async () => {
  const r = await PG.PAGES.Q56.run(null, 'audit', { claims: CLAIMS });
  assert.equal(r.face, 'conflicts');
  assert.equal(r.counts.conflicts, 1);
  assert.equal(r.counts.incomplete, 2);
  assert.deepEqual(r.conflicts, ['阿离|发色']);
});

test('v4217 H6. ★★★ 动作 conflicts：两侧都在，且自称不动手', async () => {
  const r = await PG.PAGES.Q56.run(null, 'conflicts', { claims: CLAIMS });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].left, 'c1=黑');
  assert.equal(r.rows[0].right, 'c2=白');
  assert.equal(r.userChoice, true);
  assert.equal(r.applied, false);
});

test('v4217 H7. ★★★ 落盘：真写了才叫 persisted', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const w = await PG.persistResult(fakePlugin, { claims: '7', conflicts: '1' });
  assert.equal(w.persisted, true, JSON.stringify(w));
});

test('v4217 H8. ★★ 没有写入口：如实报 store-absent', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { claims: '1' });
    assert.equal(w.reason, 'store-absent');
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4217 H9. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q56.run(null, 'nope', {});
  assert.equal(r.reason, 'unknown-action');
});

test('v4217 H10. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'));
  assert.equal(s.rows.length, 0);
});

/* ============== I 真仓证据与登记 ============== */
test('v4217 I1. ★★★ 宿主里没有一致性读数：这一面只能从注入的说法来', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaStoryConsistency'), false);
  assert.equal(s.includes('story_consistency'), false);
});

test('v4217 I2. ★★★ 与既有裁决器的分工：它们会写回，本内核没有写回通道', () => {
  const healer = read('memory-conflict-healing-arbitrator.js');
  assert.ok(healer.length > 0);
  const mine = read('story-consistency-audit.js');
  assert.equal(mine.includes('write'), false, '内核不得持有写回通道');
  assert.equal(mine.includes('apply('), false);
});

test('v4217 I3. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('story-consistency-audit.js'));
  assert.ok(m.extra_js.includes('story-consistency-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('story-consistency-page.js'));
  assert.ok(reg.includes('sca'));
});

test('v4217 I4. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['story-consistency-audit.js', 'story-consistency-page.js']) {
    const s = read(f);
    assert.ok(s.includes(String.fromCharCode(39) + 'use strict' + String.fromCharCode(39)), f);
    assert.ok(s.trim().endsWith('}));'), f);
  }
});

test('v4217 I5. ★ 内核不用正则', () => {
  const s = read('story-consistency-audit.js');
  assert.equal(s.includes('RegExp'), false);
  assert.equal(s.includes('new Reg'), false);
});
