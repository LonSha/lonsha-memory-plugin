// tests/v4218_l30_fa9_budget_autopilot.test.mjs - L30-FA9 记忆预算自动驾驶
// 内核 budget-autopilot.js（闭集分层 / 淘汰回执 / 撤销代价 / 漂移四类 / 自证重排）
// 玩家面 budget-autopilot-page.js（Q57：两列账、撤销代价、漂移、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../budget-autopilot.js')).default;
globalThis.LonShaBudgetAutopilot = K;
const PG = (await import('../budget-autopilot-page.js')).default;
globalThis.LonShaBudgetAutopilotPage = PG;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

/* 6 条 / 67 字：mandatory 24 + optional 23 + conflict 12 + unknown 8 */
const CAND = [
  { id: 'm1', tier: 'mandatory', chars: 14 },
  { id: 'm2', tier: 'mandatory', chars: 10 },
  { id: 'o1', tier: 'optional', chars: 11 },
  { id: 'o2', tier: 'optional', chars: 12 },
  { id: 'c1', tier: 'conflict', chars: 12 },
  { id: 'u1', tier: 'unknown', chars: 8 }
];

const clone = (x) => JSON.parse(JSON.stringify(x));

/* ============== A 内核面 ============== */
test('v4218 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数', () => {
  for (const k of ['plan', 'undo', 'verifyUndo', 'driftOf', 'verify', 'stateLine', 'exportText']) {
    assert.equal(typeof K[k], 'function', k);
  }
  for (const f of ['budget-autopilot.js', 'budget-autopilot-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
  }
});

test('v4218 A2. ★★ 纯函数：同一输入两次编排逐字相同', () => {
  assert.deepEqual(K.plan({ candidates: CAND, budgetChars: 60 }), K.plan({ candidates: CAND, budgetChars: 60 }));
});

test('v4218 A3. ★★ 不改入参：编排完一轮，候选清单逐字一样', () => {
  const before = JSON.stringify(CAND);
  K.plan({ candidates: CAND, budgetChars: 60, locked: ['o2'] });
  assert.equal(JSON.stringify(CAND), before);
});

test('v4218 A4. ★★ 两层账守恒：放进字 + 挤出字 = 候选总字', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 60 });
  assert.equal(r.chars.admitted + r.chars.evicted, 67);
  assert.equal(r.counts.admitted + r.counts.evicted, r.rows.length);
});

/* ============== B 分层 ============== */
test('v4218 B1. ★★★ 层顺序是闭集，且恰好四个', () => {
  assert.deepEqual(K.TIER_ORDER, ['mandatory', 'optional', 'conflict', 'unknown']);
  assert.equal(K.tierOf('MANDATORY'), 'mandatory');
  assert.equal(K.tierOf('mandatory'), 'mandatory');
  assert.equal(K.tierOf('vip'), '');
  assert.equal(K.tierOf(null), '');
});

test('v4218 B2. ★★★ 预算只够必需层时，放的只有必需层', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 24 });
  assert.deepEqual(r.admitted.map((x) => x.id), ['m1', 'm2']);
  assert.equal(r.counts.evicted, 4);
});

test('v4218 B3. ★★★ 同一层内保持原始顺序（不靠运气）', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 47 });
  assert.deepEqual(r.admitted.map((x) => x.id), ['m1', 'm2', 'o1', 'o2']);
});

test('v4218 B4. ★★ 未知层排最后：只够再放一条时，放的是 conflict 不是 unknown', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 59 });
  assert.ok(r.admitted.some((x) => x.id === 'c1'));
  assert.ok(!r.admitted.some((x) => x.id === 'u1'));
});

test('v4218 B5. ★★ 没写层的能进来，但必须留痕（fits-untiered）', () => {
  const r = K.plan({ candidates: [{ id: 'x', chars: 5 }], budgetChars: 10 });
  assert.equal(r.rows[0].reason, 'fits-untiered');
  assert.equal(r.rows[0].tier, '');
  assert.equal(K.verify(r).ok, true, JSON.stringify(K.verify(r).problems));
});

/* ============== C 淘汰回执 ============== */
test('v4218 C1. ★★★ 每条被挤出的都带字数与原因', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 60 });
  assert.equal(r.evictions.length, 1);
  assert.equal(r.evictions[0].id, 'u1');
  assert.equal(r.evictions[0].chars, 8);
  assert.equal(r.evictions[0].reason, 'over-budget');
});

test('v4218 C2. ★★★ 被挤出的确实放不下（原因不是套话）', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 60 });
  const used = r.chars.admitted;
  for (const e of r.evictions) assert.ok(used + e.chars > r.budget, e.id);
});

test('v4218 C3. ★★★ 锁定项绝不被挤出，哪怕超预算（并如实报 over）', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 10, locked: ['o2'] });
  assert.ok(r.admitted.some((x) => x.id === 'o2'));
  assert.ok(!r.evictions.some((x) => x.id === 'o2'));
  assert.equal(r.chars.over, 2);
  assert.equal(K.verify(r).ok, true, JSON.stringify(K.verify(r).problems));
});

test('v4218 C4. ★★ 零字条目预算刚好用满也能进（它不占地方）', () => {
  const r = K.plan({ candidates: [{ id: 'm1', tier: 'mandatory', chars: 14 }, { id: 'z', tier: 'optional', chars: 0 }], budgetChars: 14 });
  assert.deepEqual(r.admitted.map((x) => x.id).sort(), ['m1', 'z']);
  assert.equal(r.face, 'within');
});

test('v4218 C5. ★★ 字数只认显式 chars；没给就按 text 的字符数', () => {
  assert.equal(K.charsOf({ chars: 7 }), 7);
  assert.equal(K.charsOf({ text: 'abcd' }), 4);
  assert.equal(K.charsOf({ text: '阿离剑客' }), 4);
  assert.equal(K.charsOf({}), 0);
});

/* ============== D 五档 face ============== */
test('v4218 D1. ★★★ 没给候选：absent（不是「全放得下」）', () => {
  const r = K.plan({ candidates: [], budgetChars: 10 });
  assert.equal(r.face, 'absent');
  assert.equal(r.why, 'candidates-absent');
  assert.equal(r.planned, false);
  assert.equal(r.counts.evicted, 0);
});

test('v4218 D2. ★★★ 没给预算 / 预算非正：refused，且一条都不挤', () => {
  const a = K.plan({ candidates: CAND });
  assert.equal(a.face, 'refused');
  assert.equal(a.why, 'budget-absent');
  assert.equal(a.counts.evicted, 0);
  const b = K.plan({ candidates: CAND, budgetChars: 0 });
  assert.equal(b.face, 'refused');
  assert.equal(b.why, 'budget-not-positive');
  assert.equal(b.counts.admitted, 0);
});

test('v4218 D3. ★★★ 账本重复 id / 缺 id：broken，先修账不编排', () => {
  const a = K.plan({ candidates: [{ id: 'x', tier: 'optional', chars: 5 }, { id: 'x', tier: 'optional', chars: 6 }], budgetChars: 100 });
  assert.equal(a.face, 'broken');
  assert.equal(a.why, 'duplicate-id');
  assert.deepEqual(a.dupIds, ['x']);
  assert.equal(a.planned, false);
  const b = K.plan({ candidates: [{ tier: 'optional', chars: 5 }], budgetChars: 100 });
  assert.equal(b.face, 'broken');
  assert.equal(b.why, 'missing-id');
  assert.equal(b.noId, 1);
});

test('v4218 D4. ★★★ 全放得下 = within；有挤出 = evicted', () => {
  assert.equal(K.plan({ candidates: CAND, budgetChars: 200 }).face, 'within');
  assert.equal(K.plan({ candidates: CAND, budgetChars: 60 }).face, 'evicted');
});

test('v4218 D5. ★★★ 五档文案互不相同（不许用一句话搪塞两档）', () => {
  const lines = [
    K.stateLine(K.plan({ candidates: [], budgetChars: 10 })),
    K.stateLine(K.plan({ candidates: CAND })),
    K.stateLine(K.plan({ candidates: [{ id: 'x', tier: 'optional', chars: 1 }, { id: 'x', tier: 'optional', chars: 2 }], budgetChars: 10 })),
    K.stateLine(K.plan({ candidates: CAND, budgetChars: 200 })),
    K.stateLine(K.plan({ candidates: CAND, budgetChars: 60 }))
  ];
  assert.equal(new Set(lines).size, 5, JSON.stringify(lines));
  assert.equal(lines[0].includes('全放得下'), true);
  assert.equal(lines[1].includes('拒绝编排'), true);
});

/* ============== E 撤销 ============== */
test('v4218 E1. ★★★ 撤销就是把被挤出的逐条放回（集合相等，不多不少）', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 60 });
  const u = K.undo(r);
  assert.deepEqual(u.restored, ['u1']);
  assert.equal(u.restoredChars, 8);
  assert.equal(K.verifyUndo(r, u).ok, true);
});

test('v4218 E2. ★★★ 撤销不改预算：放回去超多少就报多少', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 60 });
  const u = K.undo(r);
  assert.equal(u.admittedCharsAfter, 67);
  assert.equal(u.overflow, 7);
});

test('v4218 E3. ★★ 没东西可撤销：如实报 nothing-evicted', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 200 });
  const u = K.undo(r);
  assert.equal(u.reason, 'nothing-evicted');
  assert.deepEqual(u.restored, []);
});

test('v4218 E4. ★★★ 撤销也要被验：少放回一条就红', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 60 });
  const u = K.undo(r);
  const bad = clone(u);
  bad.restored = [];
  assert.ok(K.verifyUndo(r, bad).problems.includes('undo-set-drift'));
});

test('v4218 E5. ★★★ 撤销也要被验：把没被挤出的一条也算放回就红', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 60 });
  const u = K.undo(r);
  const bad = clone(u);
  bad.restored = ['m1', 'u1'];
  assert.ok(K.verifyUndo(r, bad).problems.includes('undo-restored-already-admitted:m1'));
});

test('v4218 E6. ★★ 撤销字数对不上也红', () => {
  const r = K.plan({ candidates: CAND, budgetChars: 60 });
  const u = K.undo(r);
  const bad = clone(u);
  bad.restoredChars = 99;
  assert.ok(K.verifyUndo(r, bad).problems.includes('undo-chars-drift'));
});

/* ============== F 漂移 ============== */
test('v4218 F1. ★★★ 新被挤出的 = newly-evicted，等级 alert', () => {
  const a = K.plan({ candidates: CAND, budgetChars: 200 });
  const b = K.plan({ candidates: CAND, budgetChars: 60 });
  const d = K.driftOf(a, b);
  assert.ok(d.alerts.some((x) => x.kind === 'newly-evicted' && x.id === 'u1'));
  assert.equal(d.level, 'alert');
});

test('v4218 F2. ★★★ 预算变了、字数摆动了都要单独点名', () => {
  const a = K.plan({ candidates: CAND, budgetChars: 60 });
  const b = K.plan({ candidates: CAND, budgetChars: 24 });
  const d = K.driftOf(a, b);
  assert.ok(d.alerts.some((x) => x.kind === 'budget-changed' && x.from === 60 && x.to === 24));
  assert.ok(d.alerts.some((x) => x.kind === 'char-swing'));
});

test('v4218 F3. ★★ 同一份结果对两次：没有漂移，等级 none', () => {
  const a = K.plan({ candidates: CAND, budgetChars: 60 });
  const d = K.driftOf(a, a);
  assert.equal(d.level, 'none');
  assert.deepEqual(d.alerts, []);
});

test('v4218 F4. ★★ 漂移警报是确定的：两次逐字相同', () => {
  const a = K.plan({ candidates: CAND, budgetChars: 60 });
  const b = K.plan({ candidates: CAND, budgetChars: 24 });
  assert.deepEqual(K.driftOf(a, b), K.driftOf(a, b));
});

test('v4218 F5. ★★ 少了一边就说少了一边（不是「没漂移」）', () => {
  const d = K.driftOf(K.plan({ candidates: CAND, budgetChars: 60 }), null);
  assert.equal(d.ok, false);
  assert.equal(d.reason, 'missing-side');
});

/* ============== G 自证 ============== */
test('v4218 G1. ★★★ 自证在真结果上必须过', () => {
  for (const b of [10, 24, 60, 200]) {
    const r = K.plan({ candidates: CAND, budgetChars: b });
    assert.equal(K.verify(r).ok, true, b + ':' + JSON.stringify(K.verify(r).problems));
  }
});

test('v4218 G2. ★★★ 把 applied 改成 true：报 applied-not-false（它没写回通道）', () => {
  const r = clone(K.plan({ candidates: CAND, budgetChars: 60 }));
  r.applied = true;
  assert.ok(K.verify(r).problems.includes('applied-not-false'));
});

test('v4218 G3. ★★★ 把一条挤出藏掉：报 row-evicted-not-in-receipt 与两侧字数漂移', () => {
  const r = clone(K.plan({ candidates: CAND, budgetChars: 60 }));
  r.evictions = [];
  const p = K.verify(r).problems;
  assert.ok(p.includes('row-evicted-not-in-receipt:u1'), JSON.stringify(p));
  assert.ok(p.includes('row-coverage-drift'));
  assert.ok(p.includes('evicted-chars-drift'));
});

test('v4218 G4. ★★★ 把回执里的字数改小：报 evicted-chars-drift', () => {
  const r = clone(K.plan({ candidates: CAND, budgetChars: 60 }));
  r.evictions[0].chars = 1;
  assert.ok(K.verify(r).problems.includes('evicted-chars-drift'));
});

test('v4218 G5. ★★★ 把 face 说成 within（明明挤了东西）：报 face-replan-drift', () => {
  const r = clone(K.plan({ candidates: CAND, budgetChars: 60 }));
  r.face = 'within';
  assert.ok(K.verify(r).problems.includes('face-replan-drift'));
});

test('v4218 G6. ★★★ 把锁定项标成被挤出：报 locked-evicted', () => {
  const r = clone(K.plan({ candidates: CAND, budgetChars: 10, locked: ['o2'] }));
  const row = r.rows.filter((x) => x.id === 'o2')[0];
  row.admitted = false;
  row.reason = 'over-budget';
  r.admitted = r.admitted.filter((x) => x.id !== 'o2');
  r.evictions.push({ id: 'o2', tier: 'optional', chars: 12, reason: 'over-budget' });
  assert.ok(K.verify(r).problems.includes('locked-evicted:o2'), JSON.stringify(K.verify(r).problems));
});

test('v4218 G7. ★★ 挤出没写原因：报 eviction-without-reason', () => {
  const r = clone(K.plan({ candidates: CAND, budgetChars: 60 }));
  r.evictions[0].reason = '';
  assert.ok(K.verify(r).problems.includes('eviction-without-reason:u1'));
});

test('v4218 G8. ★★ 计数对不上：报 evicted-count-drift', () => {
  const r = clone(K.plan({ candidates: CAND, budgetChars: 60 }));
  r.counts.evicted = 0;
  assert.ok(K.verify(r).problems.includes('evicted-count-drift'));
});

test('v4218 G9. ★★ 没编排却有两列账：报 decided-without-plan', () => {
  const r = clone(K.plan({ candidates: CAND }));
  r.admitted = [{ id: 'm1', tier: 'mandatory', chars: 14 }];
  assert.ok(K.verify(r).problems.includes('decided-without-plan'));
});

test('v4218 G10. ★★ 没写层的被放进来且不留痕：报 untiered-admitted-silently', () => {
  const r = clone(K.plan({ candidates: [{ id: 'x', chars: 5 }], budgetChars: 10 }));
  r.rows[0].reason = 'fits';
  assert.ok(K.verify(r).problems.includes('untiered-admitted-silently:x'));
});

/* ============== H 玩家面 Q57 ============== */
test('v4218 H1. ★★★ 内核缺席：页报 absent（不是「全放得下」）', () => {
  const bak = globalThis.LonShaBudgetAutopilot;
  delete globalThis.LonShaBudgetAutopilot;
  try {
    const page = PG.PAGES.Q57.read({ plugin: {}, kit: kit, candidates: CAND, budgetChars: 60 });
    assert.equal(page.face, 'absent');
    assert.ok(String(page.text).includes('不是'), String(page.text));
  } finally {
    globalThis.LonShaBudgetAutopilot = bak;
  }
});

test('v4218 H2. ★★★ 没候选：文案不冒充「全放得下」', () => {
  const page = PG.PAGES.Q57.read({ plugin: {}, kit: kit, candidates: [], budgetChars: 60 });
  assert.ok(JSON.stringify(page).includes('没给数据'), JSON.stringify(page).slice(0, 400));
});

test('v4218 H3. ★★★ KPI 是真读数（与内核同一组数）', () => {
  const page = PG.PAGES.Q57.read({ plugin: {}, kit: kit, candidates: CAND, budgetChars: 60 });
  const r = K.plan({ candidates: CAND, budgetChars: 60 });
  const m = {};
  for (const k of page.kpis) m[k.label] = k.value;
  assert.equal(m['预算'], String(r.budget));
  assert.equal(m['候选'], String(r.counts.candidates));
  assert.equal(m['放进'], String(r.counts.admitted));
  assert.equal(m['挤出'], String(r.counts.evicted));
  assert.equal(m['自证'], '通过');
});

test('v4218 H4. ★★★ 淘汰回执逐条上表：id / 层 / 字 / 原因都在', () => {
  const v = PG.buildView({ candidates: CAND, budgetChars: 60 });
  const s = PG.evictionSection(v);
  assert.equal(s.rows.length, 1);
  assert.deepEqual(s.rows[0], { id: 'u1', tier: 'unknown', chars: '8', reason: 'over-budget' });
});

test('v4218 H5. ★★★ 撤销那段把代价写出来，不说「已恢复」', () => {
  const v = PG.buildView({ candidates: CAND, budgetChars: 60 });
  const s = PG.undoSection(v);
  assert.ok(s.text.includes('会超 7 字'), s.text);
  assert.ok(!s.text.includes('已恢复'));
});

test('v4218 H6. ★★★ 没有上一次可对：说「不适用」，不说「没漂移」', () => {
  const s = PG.driftSection(PG.buildView({ candidates: CAND, budgetChars: 60 }));
  assert.ok(s.text.includes('不适用'), s.text);
  assert.equal(s.level, 'n/a');
  assert.equal(s.rows.length, 0);
});

test('v4218 H7. ★★★ 动作 plan：计数与 face 都是真读数', async () => {
  const r = await PG.PAGES.Q57.run({}, 'plan', { candidates: CAND, budgetChars: 60 });
  assert.equal(r.face, 'evicted');
  assert.equal(r.counts.admitted, 5);
  assert.equal(r.counts.evicted, 1);
  assert.deepEqual(r.evicted, ['u1']);
  assert.equal(r.drift, 'n/a');
});

test('v4218 H8. ★★★ 动作 undo：放回清单 + 代价 + 自验通过', async () => {
  const r = await PG.PAGES.Q57.run({}, 'undo', { candidates: CAND, budgetChars: 60 });
  assert.deepEqual(r.restored, ['u1']);
  assert.equal(r.overflow, '7');
  assert.equal(r.verified, true);
});

test('v4218 H9. ★★★ 落盘：真写了才叫 persisted', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const w = await PG.persistResult(fakePlugin, { budget: '60', evicted: '1' });
  assert.equal(w.persisted, true, JSON.stringify(w));
});

test('v4218 H10. ★★ 没有写入口：如实报 store-absent', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { budget: '1' });
    assert.equal(w.reason, 'store-absent');
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4218 H11. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q57.run(null, 'nope', {});
  assert.equal(r.reason, 'unknown-action');
});

test('v4218 H12. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'));
  assert.equal(s.rows.length, 0);
});

test('v4218 H13. ★★★ 回执不抄候选正文：只写 id 与计数', async () => {
  const r = await PG.PAGES.Q57.run({}, 'save-receipt', {
    candidates: [{ id: 'm1', tier: 'mandatory', text: '主角身份：阿离，十九岁，剑客，右手有疤' }],
    budgetChars: 5
  });
  const s = JSON.stringify(r.receipt);
  assert.equal(s.includes('剑客'), false, s);
  assert.equal(s.includes('右手有疤'), false, s);
  assert.ok(s.includes('m1'));
});

test('v4218 H14. ★★ 页面不出绝对路径、不出 object Object', () => {
  const page = JSON.stringify(PG.PAGES.Q57.read({ plugin: {}, kit: kit, candidates: CAND, budgetChars: 60 }));
  const abs = String.fromCharCode(47) + 'home' + String.fromCharCode(47);
  assert.equal(page.includes(abs), false);
  assert.equal(page.includes('object Object'), false);
  assert.equal(page.includes('[object'), false);
});

/* ============== I 真仓证据与登记 ============== */
test('v4218 I1. ★★★ 宿主里没有逐条淘汰账：这一面只能自己算', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaBudgetAutopilot'), false);
  assert.equal(s.includes('budget_autopilot'), false);
});

test('v4218 I2. ★★★ 与既有编排器的分工：宿主那份只报牺牲条数，本内核逐条带回执与撤销', () => {
  const host = read('memory-budget-orchestrator.js');
  assert.ok(host.includes('sacrificed'));
  assert.equal(host.includes('overflow'), false);
  const mine = read('budget-autopilot.js');
  assert.ok(mine.includes('over-budget'));
  assert.equal(mine.includes('write'), false, '内核不得持有写回通道');
});

test('v4218 I3. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('budget-autopilot.js'));
  assert.ok(m.extra_js.includes('budget-autopilot-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('budget-autopilot-page.js'));
  assert.ok(reg.includes('bap'));
});

test('v4218 I4. ★ Q57 真在注册表的页面清单里', async () => {
  const reg = (await import('../player-page-registry.js')).default;
  const ids = reg.list().map((p) => p.id);
  assert.ok(ids.includes('Q57'), ids.slice(-6).join(','));
});

test('v4218 I5. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['budget-autopilot.js', 'budget-autopilot-page.js']) {
    const s = read(f);
    assert.ok(s.includes(String.fromCharCode(39) + 'use strict' + String.fromCharCode(39)), f);
    assert.ok(s.trim().endsWith('}));'), f);
  }
});

test('v4218 I6. ★ 内核不用正则', () => {
  const s = read('budget-autopilot.js');
  assert.equal(s.includes('RegExp'), false);
  assert.equal(s.includes('new Reg'), false);
});
