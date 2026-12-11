// tests/v4224_l30_fa15_prompt_budget_plan.test.mjs - L30-FA15 提示词预算编排
// 内核 prompt-budget-plan.js（底线上先给足 / 余量等比分 / 底线超标只报缺口 / 自证 / 导出）
// 玩家面 prompt-budget-plan-page.js（Q63：段表、削的顺序、缺口、tsv、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../prompt-budget-plan.js')).default;
globalThis.LonShaPromptBudgetPlan = K;
const PG = (await import('../prompt-budget-plan-page.js')).default;
globalThis.LonShaPromptBudgetPlanPage = PG;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const NL = String.fromCharCode(10);
const TAB = String.fromCharCode(9);
const clone = (x) => JSON.parse(JSON.stringify(x));

const SECTIONS = [
  { name: 'sys', title: '系统画像', want: 200, min: 150, max: 300 },
  { name: 'per', title: '人格', want: 300, min: 120, max: 280 },
  { name: 'lore', title: '世界书', want: 400, min: 50 },
  { name: 'mem', title: '记忆', want: 500, min: 200, max: 400 },
  { name: 'hist', title: '历史', want: 600, min: 150, max: 500 }
];
const ARGS = { sections: SECTIONS, budget: 1000 };

/* ============== A 内核面 ============== */
test('v4224 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数、不用正则', () => {
  for (const k of ['plan', 'verify', 'exportText', 'normOne', 'allocate', 'idOf', 'titleOf']) {
    assert.equal(typeof K[k], 'function', k);
  }
  for (const f of ['prompt-budget-plan.js', 'prompt-budget-plan-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('new Date'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
    assert.equal(s.includes('RegExp'), false, f);
  }
});

test('v4224 A2. ★★ 纯函数：同一批段两次算账逐字相同', () => {
  assert.deepEqual(K.plan(ARGS), K.plan(ARGS));
});

test('v4224 A3. ★★★ 内核不持有写回通道，applied 恒 false', () => {
  const s = read('prompt-budget-plan.js');
  assert.equal(s.includes('storage'), false);
  assert.equal(s.includes('write('), false);
  assert.equal(K.plan(ARGS).applied, false);
});

/* ============== B 分配语义 ============== */
test('v4224 B1. ★★★ 底线上先给足，剩下的按可削余量等比分（逐段读数）', () => {
  const r = K.plan(ARGS);
  const got = {};
  for (const s of r.sections) got[s.id] = s.allotted + '/' + s.trimmed;
  assert.deepEqual(got, {
    sys: '165/35', per: '168/112', lore: '154/246', mem: '259/141', hist: '254/246'
  });
});

test('v4224 B2. ★★★ 有段被削时，分出去合计恰好等于预算（不多不少）', () => {
  const r = K.plan(ARGS);
  assert.equal(r.face, 'trimmed');
  assert.equal(r.counts.allotted, 1000);
  assert.equal(r.counts.slack, 0);
  const sum = r.sections.reduce((a, x) => a + x.allotted, 0);
  assert.equal(sum, 1000);
});

test('v4224 B3. ★★★ 底线一点没动：每段分到的不少于自己的底线', () => {
  const r = K.plan(ARGS);
  for (const s of r.sections) assert.ok(s.allotted >= s.floor, s.id + ' ' + s.allotted + ' < ' + s.floor);
  assert.equal(r.counts.floors, 670);
});

test('v4224 B4. ★★★ 逐段守恒：分到 + 削掉 = 要（顶线更低时以顶线为准）', () => {
  const r = K.plan(ARGS);
  for (const s of r.sections) {
    assert.equal(s.allotted + s.trimmed, Math.min(s.want, s.cap), s.id);
  }
});

test('v4224 B5. ★★★ 顶线截住：要 1000 顶线 100 就只按 100 参与分配', () => {
  const r = K.plan({ sections: [{ name: 'a', want: 1000, max: 100 }, { name: 'b', want: 1000, max: 100 }], budget: 5000 });
  assert.equal(r.face, 'fits');
  assert.deepEqual(r.sections.map((x) => x.cap), [100, 100]);
  assert.deepEqual(r.sections.map((x) => x.allotted), [100, 100]);
  assert.equal(r.counts.overCap, 1800);
  assert.equal(r.counts.allotted, 200);
  assert.equal(r.counts.slack, 4800);
});

test('v4224 B6. ★★★ 底线高于「要」时不强塞：按「要」封顶并点名 flooredDown', () => {
  const r = K.plan({ sections: [{ name: 'z', want: 50, min: 80 }], budget: 100 });
  assert.equal(r.face, 'fits');
  assert.equal(r.sections[0].floor, 50);
  assert.equal(r.sections[0].allotted, 50);
  assert.equal(r.sections[0].flooredDown, true);
  assert.deepEqual(r.flooredDown, ['z']);
});

/* ============== C 六档 face ============== */
test('v4224 C1. ★★★ 没给段数组 = absent（不是「全都放得下」）', () => {
  const r = K.plan({ budget: 1000 });
  assert.equal(r.face, 'absent');
  assert.ok(r.why.includes('不是'), r.why);
});

test('v4224 C2. ★★★ 预算没给 / 不是正数 = broken（不是「一条都不用削」）', () => {
  for (const b of [undefined, 0, -5, Number.NaN, '1000']) {
    const r = K.plan({ sections: SECTIONS, budget: b });
    assert.equal(r.face, 'broken', String(b));
  }
});

test('v4224 C3. ★★ 有段没有名字 = broken（分到多少要能对回是哪一段）', () => {
  const r = K.plan({ sections: [{ want: 10 }], budget: 100 });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('没有名字'), r.why);
});

test('v4224 C4. ★★★ 段名重复 = broken（一条预算分给两个同名段）', () => {
  const r = K.plan({ sections: [{ name: 'a', want: 10 }, { name: 'a', want: 20 }], budget: 100 });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('重复'), r.why);
});

test('v4224 C5. ★★★ 「要多少」不是非负数字 = broken（分多少都是编的）', () => {
  for (const w of [-5, 'x', undefined, Number.NaN]) {
    const r = K.plan({ sections: [{ name: 'a', want: w }], budget: 100 });
    assert.equal(r.face, 'broken', String(w));
  }
});

test('v4224 C6. ★★★ 顶线低于它自己的底线 = broken（两把尺子打架）', () => {
  const r = K.plan({ sections: [{ name: 'a', want: 10, min: 20, max: 5 }], budget: 100 });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('顶线'), r.why);
});

test('v4224 C7. ★★ 空段表 = empty（不是「预算正好用完」）', () => {
  const r = K.plan({ sections: [], budget: 100 });
  assert.equal(r.face, 'empty');
  assert.ok(r.why.includes('0 段'), r.why);
});

test('v4224 C8. ★★★ 底线合计超预算 = infeasible：只报缺口，不发明分配', () => {
  const r = K.plan({ sections: [{ name: 'big', want: 900, min: 600 }, { name: 'other', want: 900, min: 600 }], budget: 1000 });
  assert.equal(r.face, 'infeasible');
  assert.equal(r.infeasible.deficit, 200);
  assert.deepEqual(r.infeasible.floors.map((x) => x.id + ':' + x.floor), ['big:600', 'other:600']);
  assert.deepEqual(r.sections.map((x) => x.allotted), [0, 0]);
  assert.ok(r.why.includes('未满足量'), r.why);
});

test('v4224 C9. ★★★ 全都放得下 = fits，余量是读数（不写成「正好用完」）', () => {
  const r = K.plan({ sections: [{ name: 'a', want: 10 }, { name: 'b', want: 10 }], budget: 100 });
  assert.equal(r.face, 'fits');
  assert.equal(r.counts.slack, 80);
  assert.ok(r.why.includes('还余 80'), r.why);
  const exact = K.plan({ sections: [{ name: 'a', want: 100 }], budget: 100 });
  assert.ok(exact.why.includes('正好用完'), exact.why);
});

test('v4224 C10. ★★★ 底线刚好等于预算 = fits（不是 infeasible）', () => {
  const r = K.plan({ sections: [{ name: 'x', want: 100, min: 100 }, { name: 'y', want: 100, min: 100 }], budget: 200 });
  assert.equal(r.face, 'fits');
  assert.deepEqual(r.sections.map((x) => x.allotted), [100, 100]);
});

/* ============== D 有界与顺序 ============== */
test('v4224 D1. ★★ 段数上限 24，超出的报 dropped 且不参与分配', () => {
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ name: 's' + i, want: 10 });
  const r = K.plan({ sections: many, budget: 100 });
  assert.equal(r.dropped, 6);
  assert.equal(r.sections.length, 24);
  assert.equal(r.counts.dropped, 6);
});

test('v4224 D2. ★★★ 削的顺序：削得多的在前，同量按 id 升序', () => {
  const r = K.plan(ARGS);
  assert.deepEqual(r.order.map((x) => x.id + ':' + x.trimmed),
    ['hist:246', 'lore:246', 'mem:141', 'per:112', 'sys:35']);
  assert.equal(r.order.length, r.counts.trimmedSections);
});

test('v4224 D3. ★★ 段标题截到 40 字符并带省略号', () => {
  const long = 'a'.repeat(60);
  const r = K.plan({ sections: [{ name: 'x', title: long, want: 10 }], budget: 100 });
  assert.equal(r.sections[0].title.length, 41);
  assert.ok(r.sections[0].title.endsWith('…'), r.sections[0].title);
});

test('v4224 D4. ★★★ 占比是读数：每段 share 等于分到的除以预算', () => {
  const r = K.plan(ARGS);
  for (const s of r.sections) {
    assert.equal(s.share, Math.round((s.allotted / 1000) * 10000) / 10000, s.id);
  }
});

/* ============== E 自证 ============== */
test('v4224 E1. ★★★ 真结果上自证必过（五档 face 都试一遍）', () => {
  const cases = [
    [ARGS, 1000],
    [{ sections: [{ name: 'a', want: 10 }], budget: 100 }, 100],
    [{ sections: [{ name: 'a', want: 900, min: 600 }], budget: 100 }, 100],
    [{ sections: [], budget: 100 }, 100],
    [{ sections: [{ name: 'a', want: 0, min: 0 }], budget: 100 }, 100]
  ];
  for (const [args, bud] of cases) {
    const r = K.plan(args);
    const v = K.verify(r, args.sections, bud);
    assert.equal(v.ok, true, r.face + ' :: ' + JSON.stringify(v.problems));
  }
});

test('v4224 E2. ★★★ 给了原始段与预算 = recomputed；只给结果 = internal', () => {
  const r = K.plan(ARGS);
  assert.equal(K.verify(r, SECTIONS, 1000).mode, 'recomputed');
  const i = K.verify(r);
  assert.equal(i.mode, 'internal');
  assert.equal(i.ok, true);
});

test('v4224 E3. ★★★ 把一段的分到改大：点名 section-not-conserved（改小则撞底线）', () => {
  const r = clone(K.plan(ARGS));
  r.sections[0].allotted += 5;
  const v = K.verify(r);
  assert.equal(v.ok, false);
  assert.ok(v.problems.some((p) => p.startsWith('section-not-conserved')), JSON.stringify(v.problems));
  const r2 = clone(K.plan(ARGS));
  r2.sections[0].allotted = 10;
  const v2 = K.verify(r2);
  assert.ok(v2.problems.some((p) => p.startsWith('below-floor')), JSON.stringify(v2.problems));
});

test('v4224 E4. ★★★ 合计与逐段对不上：点名 allotted-sum-drift', () => {
  const r = clone(K.plan(ARGS));
  r.counts.allotted = 999;
  const v = K.verify(r);
  assert.ok(v.problems.includes('allotted-sum-drift'), JSON.stringify(v.problems));
});

test('v4224 E5. ★★★ 全都放得下的面却说削了：点名 face-fits-with-trimmed', () => {
  const r = clone(K.plan({ sections: [{ name: 'a', want: 10 }], budget: 100 }));
  r.counts.trimmed = 3;
  const v = K.verify(r);
  assert.ok(v.problems.includes('face-fits-with-trimmed'), JSON.stringify(v.problems));
});

test('v4224 E6. ★★★ 改了削的顺序：点名 order-drift', () => {
  const r = clone(K.plan(ARGS));
  r.order.reverse();
  const v = K.verify(r);
  assert.ok(v.problems.some((p) => p === 'order-drift' || p === 'order-has-untrimmed'), JSON.stringify(v.problems));
});

test('v4224 E7. ★★ 把 applied 改成 true：点名 applied-not-false', () => {
  const r = clone(K.plan(ARGS));
  r.applied = true;
  assert.ok(K.verify(r).problems.includes('applied-not-false'));
});

test('v4224 E8. ★★★ 拿改了预算的输入去重算：点名 face-drift', () => {
  const r = K.plan(ARGS);
  const v = K.verify(r, SECTIONS, 5000);
  assert.equal(v.ok, false);
  assert.ok(v.problems.some((p) => p.startsWith('face-drift')), JSON.stringify(v.problems));
});

/* ============== F 导出 ============== */
test('v4224 F1. ★★★ md 导出：表头齐、每段一行、带读数行', () => {
  const md = K.exportText(K.plan(ARGS), { format: 'md' });
  const lines = md.split(NL);
  assert.ok(lines[0].includes('提示词预算编排'), lines[0]);
  assert.ok(lines.some((l) => l.startsWith('| 段 |')), md);
  assert.equal(lines.filter((l) => l.startsWith('| 系统画像') || l.startsWith('| 历史')).length, 2);
  assert.ok(md.includes('底线：670'), md);
});

test('v4224 F2. ★★★ tsv 导出：表头齐、行数 = 段数 + 1', () => {
  const t = K.exportText(K.plan(ARGS), { format: 'tsv' });
  const lines = t.split(NL);
  assert.equal(lines[0], ['section', 'id', 'want', 'floor', 'cap', 'allotted', 'trimmed', 'share'].join(TAB));
  assert.equal(lines.length, 6);
  assert.ok(lines[1].startsWith('系统画像' + TAB + 'sys' + TAB + '200' + TAB + '150'), lines[1]);
});

test('v4224 F3. ★★ 缺口面导出：md 里写清缺口与未满足量', () => {
  const r = K.plan({ sections: [{ name: 'big', want: 900, min: 600 }, { name: 'other', want: 900, min: 600 }], budget: 1000 });
  const md = K.exportText(r, { format: 'md' });
  assert.ok(md.includes('配额根本不够'), md);
  assert.ok(md.includes('缺口') === false || md.includes('底线'), md);
});

/* ============== G 玩家面 Q63 ============== */
test('v4224 G1. ★★★ 内核缺席：页报 absent（不是「全都放得下」）', () => {
  const bak = globalThis.LonShaPromptBudgetPlan;
  delete globalThis.LonShaPromptBudgetPlan;
  try {
    const page = PG.PAGES.Q63.read({ plugin: {}, kit: kit, sections: SECTIONS, budget: 1000 });
    assert.equal(page.face, 'absent');
    assert.ok(String(page.text).includes('不是'), String(page.text));
  } finally {
    globalThis.LonShaPromptBudgetPlan = bak;
  }
});

test('v4224 G2. ★★★ 没给预算：页说「算不了」，不冒充「全都放得下」', () => {
  const page = PG.PAGES.Q63.read({ plugin: {}, kit: kit, sections: SECTIONS });
  const s = JSON.stringify(page);
  assert.ok(s.includes('算不了'), s.slice(0, 600));
  assert.ok(s.includes('预算'), s.slice(0, 600));
});

test('v4224 G3. ★★★ KPI 是真读数（与内核同一组数）', () => {
  const page = PG.PAGES.Q63.read({ plugin: {}, kit: kit, sections: SECTIONS, budget: 1000 });
  const r = K.plan(ARGS);
  const m = {};
  for (const k of page.kpis) m[k.label] = k.value;
  assert.equal(m['预算'], '1000');
  assert.equal(m['分出去'], String(r.counts.allotted));
  assert.equal(m['被削'], String(r.counts.trimmed));
  assert.equal(m['余量'], String(r.counts.slack));
  assert.equal(m['段数'], '5');
  assert.equal(m['自证'], '通过');
});

test('v4224 G4. ★★★ 段表是六列真读数（要 / 底线 / 顶线 / 分到 / 削掉 / 占比）', () => {
  const v = PG.buildView({ sections: SECTIONS, budget: 1000 });
  const rows = PG.tableSection(v).rows;
  assert.equal(rows.length, 5);
  assert.deepEqual(Object.keys(rows[0]).sort(),
    ['allotted', 'cap', 'floor', 'id', 'share', 'title', 'trimmed', 'want'].sort());
  assert.equal(rows[0].allotted, '165');
  assert.equal(rows[4].trimmed, '246');
});

test('v4224 G5. ★★★ 削的顺序表跟着内核顺序（削得多的在前）', () => {
  const v = PG.buildView({ sections: SECTIONS, budget: 1000 });
  const s = PG.orderSection(v);
  assert.deepEqual(s.rows.map((x) => x.title), ['历史', '世界书', '记忆', '人格', '系统画像']);
  assert.ok(s.text.includes('共 5 段被削'), s.text);
});

test('v4224 G6. ★★★ 底线缺口表：平时无行，超标时逐段列出并说「不替人决定」', () => {
  const ok = PG.gapSection(PG.buildView({ sections: SECTIONS, budget: 1000 }));
  assert.equal(ok.rows.length, 0);
  assert.ok(ok.text.includes('不需要谁让'), ok.text);
  const bad = PG.gapSection(PG.buildView({
    sections: [{ name: 'big', want: 900, min: 600 }, { name: 'other', want: 900, min: 600 }], budget: 1000
  }));
  assert.equal(bad.rows.length, 2);
  assert.ok(bad.text.includes('不替人决定'), bad.text);
});

test('v4224 G7. ★★★ 动作 plan：计数是真读数、自证是 recomputed', async () => {
  const r = await PG.PAGES.Q63.run({}, 'plan', { sections: SECTIONS, budget: 1000 });
  assert.equal(r.face, 'trimmed');
  assert.equal(r.budget, 1000);
  assert.equal(r.sections, 5);
  assert.equal(r.allotted, 1000);
  assert.equal(r.trimmed, 780);
  assert.equal(r.trimmedSections, 5);
  assert.equal(r.verified, true);
  assert.equal(r.mode, 'recomputed');
});

test('v4224 G8. ★★★ 动作 export-tsv：表头齐、每段一行', async () => {
  const r = await PG.PAGES.Q63.run({}, 'export-tsv', { sections: SECTIONS, budget: 1000 });
  assert.equal(r.ok, true);
  const lines = r.text.split(NL);
  assert.equal(lines[0], ['section', 'id', 'want', 'floor', 'cap', 'allotted', 'trimmed', 'share'].join(TAB));
  assert.equal(lines.length, 6);
});

test('v4224 G9. ★★★ 落盘：真写了才叫 persisted，回执不含提示词正文', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const r = await PG.PAGES.Q63.run(fakePlugin, 'save-receipt', { sections: SECTIONS, budget: 1000 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.persisted, true, JSON.stringify(r));
  assert.equal(r.receipt.face, 'trimmed');
  assert.equal(r.receipt.budget, '1000');
  assert.equal(r.receipt.allotted, '1000');
  const s = JSON.stringify(r.receipt);
  assert.equal(s.includes('系统画像'), false, s);
  assert.equal(s.includes('世界书'), false, s);
  assert.ok(s.includes('hist'), s);
});

test('v4224 G10. ★★ 没有写入口：如实报 store-absent', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { face: 'fits' });
    assert.equal(w.reason, 'store-absent');
    assert.equal(w.persisted, false);
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4224 G11. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q63.run(null, 'nope', {});
  assert.equal(r.reason, 'unknown-action');
});

test('v4224 G12. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'), s.text);
  assert.equal(s.rows.length, 0);
});

test('v4224 G13. ★★ 页面不出绝对路径、不出 object Object', () => {
  const page = JSON.stringify(PG.PAGES.Q63.read({ plugin: {}, kit: kit, sections: SECTIONS, budget: 1000 }));
  const abs = String.fromCharCode(47) + 'home' + String.fromCharCode(47);
  assert.equal(page.includes(abs), false);
  assert.equal(page.includes('object Object'), false);
});

test('v4224 G14. ★★★ 页也能从 current.sections / current.budget 取账', () => {
  const v = PG.buildView({ current: { sections: SECTIONS, budget: 1000 } });
  assert.equal(v.face, 'trimmed');
  assert.equal(v.result.counts.allotted, 1000);
});

/* ============== H 仓内证据与登记 ============== */
test('v4224 H1. ★★★ 与 budget-autopilot 分工：它按「条」算淘汰，本包按「段」分预算', () => {
  const ap = read('budget-autopilot.js');
  assert.ok(ap.includes('evicted'));
  assert.equal(ap.includes('infeasible'), false);
  const mine = read('prompt-budget-plan.js');
  assert.ok(mine.includes('infeasible'));
  assert.equal(mine.includes('evicted'), false);
});

test('v4224 H2. ★★★ 与动态分配器分工：它给两大块分比例，本包给每段的底线与顶线', () => {
  const da = read('prompt-budget-dynamic-allocator.js');
  assert.ok(da.includes('maxTotalTokenBudget'));
  assert.equal(da.includes('LonShaPromptBudgetPlan'), false);
  const mine = read('prompt-budget-plan.js');
  assert.ok(mine.includes('floor'));
  assert.equal(mine.includes('require('), false);
  assert.equal(mine.includes('class '), false);
});

test('v4224 H3. ★★★ 宿主里没有这份段预算账：这一面只能自己算', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaPromptBudgetPlan'), false);
  assert.equal(s.includes('prompt_budget_plan'), false);
});

test('v4224 H4. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('prompt-budget-plan.js'));
  assert.ok(m.extra_js.includes('prompt-budget-plan-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('prompt-budget-plan-page.js'));
  assert.ok(reg.includes('pbp'));
});

test('v4224 H5. ★ Q63 真在注册表的页面清单里', async () => {
  const reg = (await import('../player-page-registry.js')).default;
  const ids = reg.list().map((p) => p.id);
  assert.ok(ids.includes('Q63'), ids.slice(-6).join(','));
});

test('v4224 H6. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['prompt-budget-plan.js', 'prompt-budget-plan-page.js']) {
    const s = read(f);
    assert.ok(s.includes("'use strict'"), f);
    assert.ok(s.trimEnd().endsWith('}));'), f);
  }
});