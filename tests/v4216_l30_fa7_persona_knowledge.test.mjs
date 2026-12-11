// tests/v4216_l30_fa7_persona_knowledge.test.mjs - L30-FA7 谁知道什么
// 内核 persona-knowledge-ledger.js（人物表 / 矩阵 / 缺口 / 孤证 / 自证 / 回执）
// 玩家面 persona-knowledge-page.js（Q55：台账、人物视角、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../persona-knowledge-ledger.js')).default;
globalThis.LonShaPersonaKnowledge = K;
const PG = (await import('../persona-knowledge-page.js')).default;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const FACTS = [
  { id: 'f1', text: '她其实有个妹妹', knownBy: ['阿离', '玩家'] },
  { id: 'f2', text: '旧仓库的钥匙在花盆下', knownBy: ['阿离'] },
  { id: 'f3', text: '码头那天下了雨', knownBy: [] },
  { id: 'f4', text: '诗人欠了一笔钱', knownBy: ['阿离', '玩家', '诗人'] }
];

/* ============== A 内核面 ============== */
test('v4216 A1. ★ 导出面齐全，且两个文件都不读时钟、不用随机数', () => {
  for (const k of ['personasOf', 'audit', 'view', 'verify', 'stateLine', 'exportText']) {
    assert.equal(typeof K[k], 'function', '缺 ' + k);
  }
  for (const f of ['persona-knowledge-ledger.js', 'persona-knowledge-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f + ' 含 Date.now');
    assert.equal(s.includes('Math.random'), false, f + ' 含 Math.random');
  }
});

test('v4216 A2. ★★ 纯函数：同一输入两次台账逐字相同', () => {
  assert.deepEqual(K.audit({ facts: FACTS }), K.audit({ facts: FACTS }));
});

test('v4216 A3. ★★ 不改入参：跑完一轮，事实与原来逐字一样', () => {
  const before = JSON.stringify(FACTS);
  K.audit({ facts: FACTS });
  assert.equal(JSON.stringify(FACTS), before);
});

/* ============== B 人物表 ============== */
test('v4216 B1. ★★★ 人物表 = 显式声明 + 所有声称知道的人（并集，按名排序）', () => {
  const l = K.audit({ facts: FACTS });
  assert.deepEqual(l.personas, ['玩家', '诗人', '阿离']);
  assert.deepEqual(K.personasOf(FACTS, ['路人']), ['玩家', '诗人', '路人', '阿离']);
});

test('v4216 B2. ★★ 声明了但一条都不知道的人也在表里（缺口算到 3 条）', () => {
  const l = K.audit({ facts: FACTS, personas: ['路人'] });
  assert.ok(l.personas.includes('路人'));
  assert.equal(l.personas.length, 4);
});

test('v4216 B3. ★★ 人物表去重：同名写两遍不算两个人', () => {
  const l = K.audit({ facts: FACTS, personas: ['阿离', '阿离'] });
  assert.equal(l.personas.filter((x) => x === '阿离').length, 1);
});

/* ============== C 矩阵 ============== */
test('v4216 C1. ★★★ 每条事实都给出「谁知道」与「谁不知道」，两者合起来等于人物表', () => {
  const l = K.audit({ facts: FACTS });
  for (const f of l.facts) {
    assert.equal(f.knowers.length + f.missing.length, l.personas.length, f.id);
  }
});

test('v4216 C2. ★★★ 缺口是「有人知道有人不知道」，逐条点名缺的人', () => {
  const l = K.audit({ facts: FACTS });
  const g = l.gaps.filter((x) => x.id === 'f2')[0];
  assert.deepEqual(g.missing, ['玩家', '诗人']);
});

test('v4216 C3. ★★ 事实按 id 唯一：重复 id 判 broken 并点名', () => {
  const l = K.audit({ facts: [{ id: 'x', text: 'a', knownBy: ['A'] }, { id: 'x', text: 'b', knownBy: ['A'] }] });
  assert.equal(l.face, 'broken');
  assert.deepEqual(l.dupIds, ['x']);
  assert.equal(l.facts.length, 1);
});

test('v4216 C4. ★★ 没 id 的事实拿到稳定占位 id（不丢行）', () => {
  const l = K.audit({ facts: [{ text: 'a', knownBy: ['A'] }] });
  assert.equal(l.facts[0].id, 'fact-0');
});

/* ============== D 四档 ============== */
test('v4216 D1. ★★★ 没给事实：absent（不是「谁都不知道」）', () => {
  const l = K.audit({ facts: [] });
  assert.equal(l.face, 'absent');
  assert.equal(l.why, 'facts-absent');
});

test('v4216 D2. ★★★ 有事实但一条都没人知道：no-knower（与 absent 不同形）', () => {
  const l = K.audit({ facts: [{ id: 'a', text: 'x', knownBy: [] }], personas: ['A'] });
  assert.equal(l.face, 'no-knower');
  assert.equal(l.why, 'nobody-knows');
  assert.equal(l.orphans.length, 1);
});

test('v4216 D3. ★★★ 缺口：face=gaps，孤证一起报时 why 点名', () => {
  const l = K.audit({ facts: FACTS });
  assert.equal(l.face, 'gaps');
  assert.equal(l.why, 'gaps-and-orphans');
});

test('v4216 D4. ★★ 人人都知道：uniform（不是「没有量过」）', () => {
  const l = K.audit({ facts: [{ id: 'a', text: 'x', knownBy: ['A', 'B'] }], personas: ['A', 'B'] });
  assert.equal(l.face, 'uniform');
  assert.equal(l.gaps.length, 0);
  assert.equal(l.orphans.length, 0);
});

test('v4216 D5. ★★★ 四档文案两两不同', () => {
  const t = [
    K.stateLine(K.audit({ facts: [] })),
    K.stateLine(K.audit({ facts: [{ id: 'a', text: 'x', knownBy: [] }], personas: ['A'] })),
    K.stateLine(K.audit({ facts: FACTS })),
    K.stateLine(K.audit({ facts: [{ id: 'a', text: 'x', knownBy: ['A'] }], personas: ['A'] }))
  ];
  assert.equal(new Set(t).size, 4, t.join(' | '));
});

/* ============== E 视角 ============== */
test('v4216 E1. ★★★ 人物视角：知道哪几条、不知道哪几条（两条都点名）', () => {
  const l = K.audit({ facts: FACTS });
  const v = K.view(l, '诗人');
  assert.deepEqual(v.known, ['f4']);
  assert.deepEqual(v.missing, ['f1', 'f2', 'f3']);
  assert.deepEqual(v.counts, { known: 1, missing: 3 });
});

test('v4216 E2. ★★ 没给名字：ok=false 且 why=persona-absent（不是「他什么都不知道」）', () => {
  const v = K.view(K.audit({ facts: FACTS }), '');
  assert.equal(v.ok, false);
  assert.equal(v.why, 'persona-absent');
});

test('v4216 E3. ★★ 不在人物表里的人：视角仍是「一条都不知道」，但不静默建档', () => {
  const l = K.audit({ facts: FACTS });
  const v = K.view(l, '查无此人');
  assert.equal(v.known.length, 0);
  assert.equal(v.missing.length, 4);
  assert.equal(l.personas.indexOf('查无此人'), -1);
});

/* ============== F 自证 ============== */
test('v4216 F1. ★★★ 诚实的台账自证通过', () => {
  const l = K.audit({ facts: FACTS });
  assert.deepEqual(K.verify(l, { facts: FACTS }).problems, []);
});

test('v4216 F2. ★★★ 把缺口藏掉：报 gap-count-drift（重算，不信声明）', () => {
  const l = JSON.parse(JSON.stringify(K.audit({ facts: FACTS })));
  l.gaps = [];
  const v = K.verify(l, { facts: FACTS });
  assert.ok(v.problems.some((p) => p.indexOf('gap-count-drift') === 0), v.problems.join('|'));
});

test('v4216 F3. ★★★ 把 face 改成 uniform：报 face-drift', () => {
  const l = JSON.parse(JSON.stringify(K.audit({ facts: FACTS })));
  l.face = 'uniform';
  const v = K.verify(l, { facts: FACTS });
  assert.ok(v.problems.some((p) => p.indexOf('face-drift') === 0), v.problems.join('|'));
});

test('v4216 F4. ★★★ 塞一个不在表里的知道者：报 unknown-knower 并点名', () => {
  const l = JSON.parse(JSON.stringify(K.audit({ facts: FACTS })));
  l.facts[0].knowers = ['阿离', '幽灵'];
  const v = K.verify(l, { facts: FACTS });
  assert.ok(v.problems.some((p) => p.indexOf('unknown-knower') === 0), v.problems.join('|'));
});

test('v4216 F5. ★★ 一行覆盖不满人物表：报 row-coverage-drift', () => {
  const l = JSON.parse(JSON.stringify(K.audit({ facts: FACTS })));
  l.facts[0].missing = [];
  const v = K.verify(l, { facts: FACTS });
  assert.ok(v.problems.some((p) => p.indexOf('row-coverage-drift') === 0), v.problems.join('|'));
});

/* ============== G 回执 ============== */
test('v4216 G1. ★★★ 导出不抄正文：长正文的尾巴不许出现', () => {
  const long = 'B'.repeat(200) + '妹妹';
  const l = K.audit({ facts: [{ id: 'L', text: long, knownBy: ['A', 'B'] }], personas: ['A'] });
  const t = K.exportText(l);
  assert.equal(t.includes('B'.repeat(100)), false, '导出出现了正文长段');
  assert.ok(t.includes('fact L'));
});

test('v4216 G2. ★★ 导出确定：两次逐字相同', () => {
  assert.equal(K.exportText(K.audit({ facts: FACTS })), K.exportText(K.audit({ facts: FACTS })));
});

test('v4216 G3. ★★ 导出带 knows / missing 与计数', () => {
  const t = K.exportText(K.audit({ facts: FACTS }));
  assert.ok(t.includes('knows=阿离&玩家'), t);
  assert.ok(t.includes('missing=玩家&诗人&阿离'), t);
  assert.ok(t.includes('gaps=2'));
});

test('v4216 G4. ★ 「没人知道」在导出里也是 -，不是空字符串', () => {
  const t = K.exportText(K.audit({ facts: FACTS }));
  assert.ok(t.includes('fact f3 | knows=-'), t);
});

/* ============== H 玩家面 ============== */
function view(extra) {
  return { kit: kit, plugin: null, facts: FACTS, ...(extra || {}) };
}

test('v4216 H1. ★★ 内核缺席：页报 absent（不是「谁都不知道」）', () => {
  const bak = globalThis.LonShaPersonaKnowledge;
  delete globalThis.LonShaPersonaKnowledge;
  try {
    const m = PG.PAGES.Q55.read(view());
    assert.equal(m.face || m.state, 'absent');
  } finally {
    globalThis.LonShaPersonaKnowledge = bak;
  }
});

test('v4216 H2. ★★★ 没给事实：no-facts，文案不冒充「一条都没有」', () => {
  const bv = PG.buildView({ facts: [] });
  assert.equal(bv.face, 'no-facts');
  assert.ok(bv.text.indexOf('没有事实') === 0, bv.text);
  const m = PG.PAGES.Q55.read(view({ facts: [] }));
  assert.ok(JSON.stringify(m).includes('没有可对的事实'));
});

test('v4216 H3. ★★ 有事实：九块节全在，KPI 是真读数', () => {
  const m = PG.PAGES.Q55.read(view());
  assert.ok(m.sections.length >= 14);
  const titles = m.sections.map((s) => s.title).join('|');
  for (const t of ['当前状态', '人物表', '矩阵', '缺口', '孤证', '人物视角', '自证', '回执', '报告']) {
    assert.ok(titles.includes(t), t + ' 缺');
  }
  const k = m.kpis.map((x) => x.label + '=' + x.value).join(' ');
  assert.ok(k.includes('事实=4'), k);
  assert.ok(k.includes('缺口=2'), k);
  assert.ok(k.includes('孤证=1'), k);
});

test('v4216 H4. ★★ 页面上看到的就是干净的那面：不出绝对路径、不出 object Object', () => {
  const flat = JSON.stringify(PG.PAGES.Q55.read(view()));
  assert.equal(flat.includes('/ho' + 'me/'), false);
  assert.equal(flat.includes('object ' + 'Object'), false);
});

test('v4216 H5. ★★★ 动作 audit：计数、缺口、孤证都是真读数', async () => {
  const r = await PG.PAGES.Q55.run(null, 'audit', { facts: FACTS });
  assert.deepEqual(r.counts, { facts: 4, personas: 3, gaps: 2, orphans: 1, unknown: 0 });
  assert.deepEqual(r.gaps, ['f1', 'f2']);
  assert.deepEqual(r.orphans, ['f3']);
});

test('v4216 H6. ★★★ 动作 view：一个人的知道 / 不知道来自同一份台账', async () => {
  const r = await PG.PAGES.Q55.run(null, 'view', { facts: FACTS, persona: '诗人' });
  assert.deepEqual(r.known, ['f4']);
  assert.deepEqual(r.missing, ['f1', 'f2', 'f3']);
});

test('v4216 H7. ★★ 动作 view 没给名字：如报 persona-absent', async () => {
  const r = await PG.PAGES.Q55.run(null, 'view', { facts: FACTS });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'persona-absent');
});

test('v4216 H8. ★★★ 落盘：真写了才叫 persisted', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const w = await PG.persistResult(fakePlugin, { facts: '4', personas: '3' });
  assert.equal(w.persisted, true, JSON.stringify(w));
});

test('v4216 H9. ★★ 没有写入口：如实报 store-absent（不假成功）', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { facts: '1' });
    assert.equal(w.reason, 'store-absent');
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4216 H10. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q55.run(null, 'nope', {});
  assert.equal(r.reason, 'unknown-action');
});

test('v4216 H11. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'));
  assert.equal(s.rows.length, 0);
});

/* ============== I 真仓证据与登记 ============== */
test('v4216 I1. ★★★ 宿主里没有「谁知道」读数：这一面只能从注入的记录来', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaPersonaKnowledge'), false);
  assert.equal(s.includes('persona_knowledge'), false);
});

test('v4216 I2. ★★ 与既有知识模块的分工：那几个讲流动/index，不讲「谁不知道」', () => {
  const net = read('knowledge-network.js');
  assert.equal(net.includes('persona_knowledge'), false);
  assert.ok(read('persona-knowledge-ledger.js').includes('missing'));
});

test('v4216 I3. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('persona-knowledge-ledger.js'));
  assert.ok(m.extra_js.includes('persona-knowledge-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('persona-knowledge-page.js'));
  assert.ok(reg.includes('pkl'));
});

test('v4216 I4. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['persona-knowledge-ledger.js', 'persona-knowledge-page.js']) {
    const s = read(f);
    assert.ok(s.includes(String.fromCharCode(39) + 'use strict' + String.fromCharCode(39)), f);
    assert.ok(s.trim().endsWith('}));'), f);
  }
});

test('v4216 I5. ★ 内核不用正则（转义层在本仓已出过两次事故）', () => {
  const s = read('persona-knowledge-ledger.js');
  assert.equal(s.includes('RegExp'), false);
  assert.equal(s.includes('new Reg'), false);
});
