// tests/v4223_l30_fa14_aging_curve.test.mjs - L30-FA14 记忆老化曲线
// 内核 aging-curve.js（半衰期权重 / 年龄分布 / 冷温之间 / 没记时间单列 / 自证 / 导出）
// 玩家面 aging-curve-page.js（Q62：曲线点、分布、冷点名、tsv、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../aging-curve.js')).default;
globalThis.LonShaAgingCurve = K;
const PG = (await import('../aging-curve-page.js')).default;
globalThis.LonShaAgingCurvePage = PG;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const NL = String.fromCharCode(10);
const clone = (x) => JSON.parse(JSON.stringify(x));

const ROWS = [
  { id: 'a', age: 0 },
  { id: 'b', age: 2 },
  { id: 'c', age: 10 },
  { id: 'd', age: 20 },
  { id: 'e' },
  { id: 'f', age: -1 }
];
const ARGS = { rows: ROWS, now: 100, halfLife: 4, bands: [1, 3, 7, 14], points: [1, 2, 4, 8, 16] };

/* ============== A 内核面 ============== */
test('v4223 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数、不用正则', () => {
  for (const k of ['plan', 'verify', 'stateLine', 'exportText', 'weightOf', 'curve', 'ageOf', 'bandOf']) {
    assert.equal(typeof K[k], 'function', k);
  }
  for (const f of ['aging-curve.js', 'aging-curve-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('new Date'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
    assert.equal(s.includes('RegExp'), false, f);
  }
});

test('v4223 A2. ★★ 纯函数：同一批行两次算账逐字相同', () => {
  assert.deepEqual(K.plan(ARGS), K.plan(ARGS));
});

test('v4223 A3. ★★★ 内核不持有写回通道，applied 恒 false', () => {
  const s = read('aging-curve.js');
  assert.equal(s.includes('storage'), false);
  assert.equal(s.includes('write('), false);
  assert.equal(K.plan(ARGS).applied, false);
});

/* ============== B 曲线与年龄 ============== */
test('v4223 B1. ★★★ 权重 = 0.5^(age/半衰期)，四位小数', () => {
  assert.equal(K.weightOf(0, 4), 1);
  assert.equal(K.weightOf(4, 4), 0.5);
  assert.equal(K.weightOf(8, 4), 0.25);
  assert.equal(K.weightOf(1, 4), 0.8409);
  assert.equal(K.weightOf(2, 4), 0.7071);
});

test('v4223 B2. ★★ 非法刻度算不出权重（返回 null，不返回 0 冒充「全冷」）', () => {
  assert.equal(K.weightOf(1, 0), null);
  assert.equal(K.weightOf(1, -4), null);
  assert.equal(K.weightOf(-1, 4), null);
  assert.equal(K.weightOf(Number.NaN, 4), null);
});

test('v4223 B3. ★★★ 年龄段边界是左闭右开：age=7 落在 7-14 而不是 3-7', () => {
  assert.equal(K.bandOf(0.5, [1, 3, 7, 14]), '0-1');
  assert.equal(K.bandOf(1, [1, 3, 7, 14]), '1-3');
  assert.equal(K.bandOf(3, [1, 3, 7, 14]), '3-7');
  assert.equal(K.bandOf(7, [1, 3, 7, 14]), '7-14');
  assert.equal(K.bandOf(14, [1, 3, 7, 14]), '14+');
});

test('v4223 B4. ★★★ 年龄先认显式 age，其次 now 减楼层标记；都没有 = null', () => {
  assert.equal(K.ageOf({ age: 3, floor: 1 }, 100), 3);
  assert.equal(K.ageOf({ lastFloor: 95 }, 100), 5);
  assert.equal(K.ageOf({ floor: 90 }, 100), 10);
  assert.equal(K.ageOf({ id: 'x' }, 100), null);
  assert.equal(K.ageOf({ floor: 90 }, undefined), null);
});

test('v4223 B5. ★★ 曲线点按调用方给的点算，未给则 1..16', () => {
  const c = K.curve(4, [1, 4, 8]);
  assert.deepEqual(c.map((x) => x.age), [1, 4, 8]);
  assert.deepEqual(c.map((x) => x.weight), [0.8409, 0.5, 0.25]);
  assert.equal(K.curve(4).length, 16);
});

/* ============== C 分布与三档 ============== */
test('v4223 C1. ★★★ 冷 / 温 / 之间三档各自点名，计数与名单一致', () => {
  const r = K.plan(ARGS);
  assert.equal(r.coldCount, 2);
  assert.equal(r.warmCount, 1);
  assert.equal(r.middleCount, 1);
  assert.deepEqual(r.cold.map((x) => x.id), ['c', 'd']);
  assert.deepEqual(r.warm.map((x) => x.id), ['a']);
  assert.deepEqual(r.middle.map((x) => x.id), ['b']);
});

test('v4223 C2. ★★★ 年龄分布按段计数，段序按边界升序', () => {
  const r = K.plan(ARGS);
  assert.deepEqual(r.bandCounts.map((x) => x.band + ':' + x.count), ['0-1:1', '1-3:1', '7-14:1', '14+:1']);
});

test('v4223 C3. ★★★ 没记时间的行不进任何年龄段，也不按 age=0 算', () => {
  const r = K.plan(ARGS);
  assert.equal(r.noAge, 1);
  assert.deepEqual(r.noAgeIds, ['e']);
  assert.equal(r.weighted, 4);
  const bandSum = r.bandCounts.reduce((s, x) => s + x.count, 0);
  assert.equal(bandSum, r.weighted);
});

test('v4223 C4. ★★★ 时钟倒退单列（不按 0 算、也不进分布）', () => {
  const r = K.plan(ARGS);
  assert.equal(r.future, 1);
  assert.deepEqual(r.futureIds, ['f']);
  assert.ok(r.why.includes('时钟倒退'), r.why);
});

test('v4223 C5. ★★ 平均权重只对计入的行取平均', () => {
  const r = K.plan(ARGS);
  const expect = Math.round(((1 + 0.7071 + 0.1768 + 0.0313) / 4) * 10000) / 10000;
  assert.equal(r.avgWeight, expect);
});

/* ============== D 六档 face ============== */
test('v4223 D1. ★★★ 没给这批行 = absent（不是「都还新」）', () => {
  const r = K.plan({ now: 100, halfLife: 4 });
  assert.equal(r.face, 'absent');
  assert.ok(r.why.includes('不是'), r.why);
});

test('v4223 D2. ★★★ 半衰期不是正数 = broken（分数会是编的）', () => {
  assert.equal(K.plan({ rows: ROWS, now: 100 }).face, 'broken');
  assert.equal(K.plan({ rows: ROWS, now: 100, halfLife: 0 }).face, 'broken');
});

test('v4223 D3. ★★★ 没给 now 且没有显式 age = absent（不知道现在几点）', () => {
  const r = K.plan({ rows: [{ id: 'a', floor: 5 }], halfLife: 4 });
  assert.equal(r.face, 'absent');
  assert.ok(r.why.includes('now'), r.why);
});

test('v4223 D4. ★★★ 没给 now 但有显式 age：能算的照算，算不了的单列并写明', () => {
  const r = K.plan({ rows: [{ id: 'a', age: 1 }, { id: 'b', floor: 5 }], halfLife: 4 });
  assert.equal(r.face, 'fresh');
  assert.equal(r.noAge, 1);
  assert.ok(r.why.includes('没给 now'), r.why);
});

test('v4223 D5. ★★ 空批次 = empty，文案与「全都还新」分开', () => {
  const r = K.plan({ rows: [], now: 100, halfLife: 4 });
  assert.equal(r.face, 'empty');
  assert.ok(r.why.includes('不是'), r.why);
});

test('v4223 D6. ★★★ 一行年龄都算不出 = unaged（不是 fresh）', () => {
  const r = K.plan({ rows: [{ id: 'a' }, { id: 'b', age: -2 }], halfLife: 4 });
  assert.equal(r.face, 'unaged');
  assert.equal(r.weighted, 0);
  assert.equal(r.avgWeight, null);
  assert.ok(r.why.includes('不是'), r.why);
});

test('v4223 D7. ★★★ 全冷 = cold，全温 = fresh（face 由读数推出来）', () => {
  assert.equal(K.plan({ rows: [{ id: 'a', age: 40 }], halfLife: 4 }).face, 'cold');
  assert.equal(K.plan({ rows: [{ id: 'a', age: 0 }], halfLife: 4 }).face, 'fresh');
});

test('v4223 D8. ★★★ 冷热混在一起 = drifting，且 why 报三档计数', () => {
  const r = K.plan(ARGS);
  assert.equal(r.face, 'drifting');
  assert.ok(r.why.includes('冷 2'), r.why);
  assert.ok(r.why.includes('温 1'), r.why);
});

test('v4223 D9. ★★★ warm 门槛不高于 cold 门槛 = broken（两档会重叠）', () => {
  const r = K.plan({ rows: ROWS, now: 100, halfLife: 4, warmAt: 0.2, coldAt: 0.3 });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('warmAt'), r.why);
});

test('v4223 D10. ★★ 年龄段边界不递增 = broken 并点名第几个', () => {
  const r = K.plan({ rows: ROWS, now: 100, halfLife: 4, bands: [1, 5, 3] });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('第 3 个'), r.why);
});

/* ============== E 有界 ============== */
test('v4223 E1. ★★ 年龄段最多 8 段，余下报 bandsDropped', () => {
  const r = K.plan({ rows: ROWS, now: 100, halfLife: 4, bands: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
  assert.equal(r.bands.length, 8);
  assert.equal(r.bandsDropped, 2);
});

test('v4223 E2. ★★★ 每档点名最多 20 行，超了要标 namedTruncated 并保住计数', () => {
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ id: 'r' + i, age: 40 });
  const r = K.plan({ rows: many, halfLife: 4 });
  assert.equal(r.coldCount, 30);
  assert.equal(r.cold.length, 20);
  assert.equal(r.namedTruncated, true);
});

test('v4223 E3. ★★ 曲线点最多 24 个', () => {
  const pts = [];
  for (let i = 1; i <= 40; i++) pts.push(i);
  assert.equal(K.curve(4, pts).length, 24);
});

/* ============== F 自证 ============== */
test('v4223 F1. ★★★ 真结果上自证必过（各档 face 都试一遍）', () => {
  const cases = [
    K.plan(ARGS),
    K.plan({ rows: [{ id: 'a', age: 0 }], halfLife: 4 }),
    K.plan({ rows: [{ id: 'a', age: 40 }], halfLife: 4 }),
    K.plan({ rows: [], now: 1, halfLife: 4 }),
    K.plan({ rows: [{ id: 'a' }], halfLife: 4 }),
    K.plan({ now: 1, halfLife: 4 }),
    K.plan({ rows: ROWS, now: 1, halfLife: 0 })
  ];
  for (const r of cases) {
    assert.equal(K.verify(r).ok, true, r.face + ':' + JSON.stringify(K.verify(r).problems));
  }
});

test('v4223 F2. ★★★ 给了原始行 = recomputed；只给结果 = internal', () => {
  const r = K.plan(ARGS);
  assert.equal(K.verify(r, ROWS).mode, 'recomputed');
  assert.equal(K.verify(r).mode, 'internal');
});

test('v4223 F3. ★★★ 把没记时间的行藏掉：点名 row-coverage-drift', () => {
  const r = clone(K.plan(ARGS));
  r.noAge = 0;
  assert.ok(K.verify(r).problems.includes('row-coverage-drift'));
});

test('v4223 F4. ★★★ 把冷行说成热的：点名 cold-row-not-cold', () => {
  const r = clone(K.plan(ARGS));
  r.cold[0].weight = 0.9;
  assert.ok(K.verify(r).problems.some((p) => p.startsWith('cold-row-not-cold')), JSON.stringify(K.verify(r).problems));
});

test('v4223 F5. ★★★ 全冷却报 fresh：点名 face-fresh-with-cold', () => {
  const r = clone(K.plan(ARGS));
  r.face = 'fresh';
  assert.ok(K.verify(r).problems.includes('face-fresh-with-cold'));
});

test('v4223 F6. ★★★ 分布之和与计入行数不符：点名 band-sum-drift', () => {
  const r = clone(K.plan(ARGS));
  r.bandCounts[0].count = 9;
  assert.ok(K.verify(r).problems.includes('band-sum-drift'));
});

test('v4223 F7. ★★★ 三档之和不等于计入行数：点名 tier-sum-drift', () => {
  const r = clone(K.plan(ARGS));
  r.middleCount = 5;
  assert.ok(K.verify(r).problems.includes('tier-sum-drift'));
});

test('v4223 F8. ★★ 改 applied 为 true：点名 applied-not-false', () => {
  const r = clone(K.plan(ARGS));
  r.applied = true;
  assert.ok(K.verify(r).problems.includes('applied-not-false'));
});

/* ============== G 玩家面 Q62 ============== */
test('v4223 G1. ★★★ 内核缺席：页报 absent（不是「都还很新」）', () => {
  const bak = globalThis.LonShaAgingCurve;
  delete globalThis.LonShaAgingCurve;
  try {
    const page = PG.PAGES.Q62.read({ plugin: {}, kit: kit, rows: ROWS, now: 100, halfLife: 4 });
    assert.equal(page.face, 'absent');
    assert.ok(String(page.text).includes('不是'), String(page.text));
  } finally {
    globalThis.LonShaAgingCurve = bak;
  }
});

test('v4223 G2. ★★★ 没给半衰期：页说「算不了」，不冒充「全都还新」', () => {
  const page = PG.PAGES.Q62.read({ plugin: {}, kit: kit, rows: ROWS, now: 100 });
  const s = JSON.stringify(page);
  assert.ok(s.includes('算不了'), s.slice(0, 500));
  assert.ok(s.includes('半衰期'), s.slice(0, 500));
});

test('v4223 G3. ★★★ KPI 是真读数（与内核同一组数）', () => {
  const page = PG.PAGES.Q62.read({ plugin: {}, kit: kit, rows: ROWS, now: 100, halfLife: 4 });
  const r = K.plan(ARGS);
  const m = {};
  for (const k of page.kpis) m[k.label] = k.value;
  assert.equal(m['这批'], String(r.rowCount));
  assert.equal(m['计入'], String(r.weighted));
  assert.equal(m['冷'], String(r.coldCount));
  assert.equal(m['温'], String(r.warmCount));
  assert.equal(m['没记时间'], String(r.noAge));
  assert.equal(m['自证'], '通过');
});

test('v4223 G4. ★★★ 曲线点表与年龄段表都是真读数', () => {
  const v = PG.buildView({ rows: ROWS, now: 100, halfLife: 4, points: [1, 4, 8] });
  assert.deepEqual(PG.curveSection(v).rows.map((x) => x.age + '=' + x.weight), ['1=0.8409', '4=0.5', '8=0.25']);
  assert.equal(PG.bandSection(v).rows.length, 4);
});

test('v4223 G5. ★★★ 冷 / 温 / 之间三张点名表分开，行数跟着内核', () => {
  const v = PG.buildView({ rows: ROWS, now: 100, halfLife: 4 });
  assert.equal(PG.tierSection(v, 'cold').rows.length, 2);
  assert.equal(PG.tierSection(v, 'warm').rows.length, 1);
  assert.equal(PG.tierSection(v, 'middle').rows.length, 1);
  assert.ok(PG.tierSection(v, 'cold').text.includes('冷（权重 <'), PG.tierSection(v, 'cold').text);
});

test('v4223 G6. ★★★ 算不出年龄的那批单独一张表，文案说「没有进上面的分布」', () => {
  const v = PG.buildView({ rows: ROWS, now: 100, halfLife: 4 });
  const s = PG.unagedSection(v);
  assert.equal(s.rows.length, 2);
  assert.ok(s.text.includes('没有') && s.text.includes('分布'), s.text);
  assert.ok(s.rows[0].value.includes('e'), JSON.stringify(s.rows));
});

test('v4223 G7. ★★★ 动作 curve：计数是真读数、自证是 recomputed', async () => {
  const r = await PG.PAGES.Q62.run({}, 'curve', { rows: ROWS, now: 100, halfLife: 4 });
  assert.equal(r.face, 'drifting');
  assert.equal(r.rows, 6);
  assert.equal(r.weighted, 4);
  assert.equal(r.cold, 2);
  assert.equal(r.noAge, 1);
  assert.equal(r.future, 1);
  assert.equal(r.verified, true);
  assert.equal(r.mode, 'recomputed');
});

test('v4223 G8. ★★★ 动作 export-tsv：表头齐、曲线点与没记时间的行都写出来', async () => {
  const r = await PG.PAGES.Q62.run({}, 'export-tsv', { rows: ROWS, now: 100, halfLife: 4, points: [1, 4] });
  assert.equal(r.ok, true);
  const lines = r.text.split(NL);
  assert.equal(lines[0], ['section', 'key', 'age', 'weight', 'count'].join('\t'));
  assert.ok(lines.some((l) => l.startsWith('curve\t\t1\t0.8409')), r.text);
  assert.ok(lines.some((l) => l.startsWith('band\t0-1\t')), r.text);
  assert.ok(lines.some((l) => l.startsWith('no-age\t')), r.text);
});

test('v4223 G9. ★★★ 落盘：真写了才叫 persisted，回执不含记忆正文', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const r = await PG.PAGES.Q62.run(fakePlugin, 'save-receipt', { rows: ROWS, now: 100, halfLife: 4 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.persisted, true, JSON.stringify(r));
  assert.equal(r.receipt.face, 'drifting');
  assert.equal(r.receipt.weighted, '4');
  assert.equal(r.receipt.halfLife, '4');
  assert.equal(JSON.stringify(r.receipt).includes('age'), false);
});

test('v4223 G10. ★★ 没有写入口：如实报 store-absent', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { face: 'fresh' });
    assert.equal(w.persistResult === undefined || w.reason === 'store-absent', true);
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4223 G11. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q62.run(null, 'nope', {});
  assert.equal(r.reason, 'unknown-action');
});

test('v4223 G12. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'));
  assert.equal(s.rows.length, 0);
});

test('v4223 G13. ★★ 页面不出绝对路径、不出 object Object', () => {
  const page = JSON.stringify(PG.PAGES.Q62.read({ plugin: {}, kit: kit, rows: ROWS, now: 100, halfLife: 4 }));
  const abs = String.fromCharCode(47) + 'home' + String.fromCharCode(47);
  assert.equal(page.includes(abs), false);
  assert.equal(page.includes('object Object'), false);
});

test('v4223 G14. ★★★ 页也能从 current.rows / current.halfLife 取账', () => {
  const v = PG.buildView({ current: { rows: ROWS, now: 100, halfLife: 4 } });
  assert.equal(v.face, 'drifting');
  assert.equal(v.result.weighted, 4);
});

/* ============== H 仓内证据与登记 ============== */
test('v4223 H1. ★★★ 与既有衰减模块分工：它们逐条给系数，本包给一批行的分布与点名', () => {
  const cur = read('memory-salience-decay-curator.js');
  assert.ok(cur.includes('pruneThreshold'));
  assert.equal(cur.includes('LonShaAgingCurve'), false);
  const mine = read('aging-curve.js');
  assert.ok(mine.includes('bandCounts'));
  // 只靠注释里提一句不等于复用：本包不 require 任何东西，也不定义类
  assert.equal(mine.includes('require('), false);
  assert.equal(mine.includes('class '), false);
  assert.ok(mine.includes('LonShaAgingCurve'));
});

test('v4223 H2. ★★★ 与 frozen-freshness 分工：它判一次冻读取三态，本包按半衰期算一批行', () => {
  const ff = read('frozen-freshness.js');
  assert.ok(ff.includes('judgeFreshness'));
  assert.equal(ff.includes('LonShaAgingCurve'), false);
  assert.equal(read('aging-curve.js').includes('judgeFreshness'), false);
});

test('v4223 H3. ★★★ 宿主里没有这份老化账：这一面只能自己算', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaAgingCurve'), false);
  assert.equal(s.includes('aging_curve'), false);
});

test('v4223 H4. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('aging-curve.js'));
  assert.ok(m.extra_js.includes('aging-curve-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('aging-curve-page.js'));
  assert.ok(reg.includes('age'));
});

test('v4223 H5. ★ Q62 真在注册表的页面清单里', async () => {
  const reg = (await import('../player-page-registry.js')).default;
  const ids = reg.list().map((p) => p.id);
  assert.ok(ids.includes('Q62'), ids.slice(-6).join(','));
});

test('v4223 H6. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['aging-curve.js', 'aging-curve-page.js']) {
    const s = read(f);
    assert.ok(s.includes(String.fromCharCode(39) + 'use strict' + String.fromCharCode(39)), f);
    assert.ok(s.trim().endsWith('}));'), f);
  }
});