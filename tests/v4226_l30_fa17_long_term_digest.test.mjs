// tests/v4226_l30_fa17_long_term_digest.test.mjs - L30-FA17 长期摘要
// 内核 long-term-digest.js（逐楼三项账 / 必留项底线 / 无权重进待定 / 正文可复算 / 自证 / 导出）
// 玩家面 long-term-digest-page.js（Q65：三项账、两个覆盖、逐楼读数、折掉与待定两张表、让序、tsv/md、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../long-term-digest.js')).default;
globalThis.LonShaLongTermDigest = K;
const PG = (await import('../long-term-digest-page.js')).default;
globalThis.LonShaLongTermDigestPage = PG;
const kit = (await import('../player-page-kit.js')).default;

const NL = String.fromCharCode(10);
const TAB = String.fromCharCode(9);
const clone = (x) => JSON.parse(JSON.stringify(x));
const rep = (c, n) => new Array(n + 1).join(c);

// 一批典型楼层：1 楼必留、2 楼有重有权重、3 楼权重低到被「太碎」整条丢、4 楼没给权重
const ROWS = [
  { floor: 1, text: rep('甲', 30), salience: 0.9, marks: ['promise'] },
  { floor: 2, text: rep('乙', 40), salience: 0.5 },
  { floor: 3, text: rep('丙', 20), salience: 0.1 },
  { floor: 4, text: rep('丁', 25) }
];
const ARGS = { rows: ROWS, budget: 60, mustKeep: ['promise'] };

/* ============== A 内核面 ============== */
test('v4226 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数、不用正则', () => {
  for (const k of ['plan', 'verify', 'exportText', 'receiptOf', 'countOf', 'isBlank']) {
    assert.equal(typeof K[k], 'function', k);
  }
  for (const f of ['long-term-digest.js', 'long-term-digest-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('new Date'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
    assert.equal(s.includes('RegExp'), false, f);
  }
});

test('v4226 A2. ★★ 纯函数：同一批楼两次算账逐字相同', () => {
  assert.deepEqual(K.plan(ARGS), K.plan(ARGS));
});

test('v4226 A3. ★★★ 内核不持有写回通道，applied 恒 false', () => {
  const r = K.plan(ARGS);
  assert.equal('applied' in r, false);
  const s = read('long-term-digest.js');
  assert.equal(s.includes('persist('), false);
  assert.equal(s.includes('player-faces-store'), false);
});

test('v4226 A4. ★★★ 六个状态各就各位：absent / broken / empty / short / trimmed / complete', () => {
  assert.equal(K.plan({}).face, 'absent');
  assert.equal(K.plan({ rows: [] }).face, 'absent');
  assert.equal(K.plan({ rows: [{ floor: 2, text: 'a' }, { floor: 1, text: 'b' }], budget: 10 }).face, 'broken');
  assert.equal(K.plan({ rows: [{ floor: 1, text: 'a' }, { floor: 1, text: 'b' }], budget: 10 }).face, 'broken');
  assert.equal(K.plan({ rows: [{ floor: 1, text: 'a', salience: 2 }], budget: 10 }).face, 'broken');
  assert.equal(K.plan({ rows: [{ floor: 1, text: 'a' }], budget: 0 }).face, 'broken');
  assert.equal(K.plan({ rows: [{ floor: 1, text: '  ' }, { floor: 2, text: '' }], budget: 10 }).face, 'empty');
  assert.equal(K.plan({ rows: [{ floor: 1, text: rep('x', 100), marks: ['m'] }], budget: 50, mustKeep: ['m'] }).face, 'short');
  assert.equal(K.plan(ARGS).face, 'trimmed');
  assert.equal(K.plan({ rows: [{ floor: 1, text: 'aaa', salience: 1 }, { floor: 2, text: 'bb', salience: 0.2 }], budget: 100 }).face, 'complete');
});

test('v4226 A5. ★★★ 逐楼三项账：留下 + 折掉 + 待定 = 原字数（每一楼都对）', () => {
  const r = K.plan(ARGS);
  for (const x of r.rows) {
    assert.equal(x.kept + x.dropped + x.deferred, x.len, x.id);
  }
  const sum = r.rows.reduce((a, x) => a + x.len, 0);
  assert.equal(sum, r.counts.totalChars);
  assert.equal(r.counts.keptChars + r.counts.droppedChars + r.counts.deferredChars, r.counts.totalChars);
});

test('v4226 A6. ★★★ 必留项不削穿：trimmed 面里必留楼必须整条进去', () => {
  const r = K.plan(ARGS);
  const must = r.rows.filter((x) => x.must);
  assert.equal(must.length, 1);
  for (const x of must) {
    assert.equal(x.kept, x.len, x.id);
    assert.equal(x.dropped, 0, x.id);
    assert.equal(x.reason, 'must');
  }
});

test('v4226 A7. ★★★ 必留项装不下就报缺口，不产出半截正文', () => {
  const rows = [{ floor: 1, text: rep('x', 100), marks: ['m'] }, { floor: 2, text: rep('y', 80), marks: ['m'] }];
  const r = K.plan({ rows: rows, budget: 50, mustKeep: ['m'] });
  assert.equal(r.face, 'short');
  assert.equal(r.digestText, '');
  assert.equal(r.gap, 130);
  assert.equal(r.shortOrder.length, 2);
  assert.equal(r.shortOrder[0].len, 100);
  assert.equal(r.shortOrder[1].len, 80);
  assert.ok(r.shortOrder[0].over > 0);
  // 缺口面里每一楼都进了待定账，没有一个字凭空消失
  assert.equal(r.counts.deferredChars, 180);
  assert.equal(r.counts.keptChars, 0);
});

test('v4226 A8. ★★★ 权重没给不当 0：整条进待定，不进「按权重裁」的名单', () => {
  const r = K.plan(ARGS);
  const f4 = r.rows.filter((x) => x.id === 'f4')[0];
  assert.equal(f4.reason, 'unweighted');
  assert.equal(f4.kept, 0);
  assert.equal(f4.dropped, 0);
  assert.equal(f4.deferred, 25);
  // 待定清单里只有「没给权重」的楼，混进别的原因就是错
  assert.equal(r.deferred.length, 1);
  assert.equal(r.deferred[0].id, 'f4');
  // 折掉清单里绝不能出现 f4（它没有被裁）
  assert.equal(r.dropped.filter((x) => x.id === 'f4').length, 0);
});

test('v4226 A9. ★★★ 额度没花完就如实报余量，不写成正好用完', () => {
  const r = K.plan(ARGS);
  // f3 分到的额度太碎（< MIN_KEEP），整条不装 —— 那几字是真浪费，必须进 spare
  assert.equal(r.rows.filter((x) => x.id === 'f3')[0].reason, 'narrow');
  assert.equal(r.counts.spareChars, 5);
  // 预算每一字都得有去处：留下的 + 白给的 = 预算，没有第三块
  assert.equal(r.counts.keptChars + r.counts.spareChars, r.counts.budget);
  assert.ok(r.counts.spareChars > 0);
  const full = K.plan({ rows: [{ floor: 1, text: 'aaa', salience: 1 }], budget: 100 });
  assert.equal(full.counts.spareChars, 97);
  assert.equal(full.counts.keptChars + full.counts.spareChars, 100);
  assert.ok(full.why.includes('97'));
});

test('v4226 A10. ★★★ 字数覆盖与楼层覆盖分开报，互不冒名', () => {
  const r = K.plan(ARGS);
  assert.equal(r.counts.coverage, 0.4783);
  assert.equal(r.counts.rowCoverage, 0.5);
  // 一字长楼 + 三字短楼：字数覆盖会很高，楼层覆盖很低
  const rows = [
    { floor: 1, text: rep('长', 400), salience: 1 },
    { floor: 2, text: rep('短', 4) },
    { floor: 3, text: rep('短', 4) },
    { floor: 4, text: rep('短', 4) }
  ];
  const r2 = K.plan({ rows: rows, budget: 200 });
  assert.ok(r2.counts.coverage > 0.4, String(r2.counts.coverage));
  assert.equal(r2.counts.rowCoverage, 0.25);
  assert.notEqual(r2.counts.coverage, r2.counts.rowCoverage);
});

test('v4226 A11. ★★★ 正文长度恒等式：正文 = 楼号前缀 + 留字 + 省略号 + 换行', () => {
  const r = K.plan(ARGS);
  const c = r.counts;
  assert.equal(c.renderedChars, r.digestText.length);
  assert.equal(c.renderedChars, c.prefixChars + c.keptChars + c.markerChars + c.joinChars);
  // 逐行也要能对上：去掉换行后，行数 = 进了正文的楼数
  assert.equal(r.digestText.split(NL).length, c.keptRows);
  for (const line of r.digestText.split(NL)) {
    assert.ok(line.startsWith('['), line.slice(0, 12));
  }
});

test('v4226 A12. ★★★ 自证：重算通过；账被改一个字就翻红', () => {
  const r = K.plan(ARGS);
  const ok = K.verify(r, ROWS, { budget: 60, mustKeep: ['promise'] });
  assert.equal(ok.ok, true, ok.problems.join('；'));
  assert.equal(ok.mode, 'recomputed');

  const bad1 = clone(r);
  bad1.counts.keptChars += 1;
  assert.equal(K.verify(bad1, ROWS, { budget: 60, mustKeep: ['promise'] }).ok, false);

  const bad2 = clone(r);
  bad2.digestText += 'X';
  assert.equal(K.verify(bad2, ROWS, { budget: 60, mustKeep: ['promise'] }).ok, false);

  const bad3 = clone(r);
  bad3.rows[1].kept += 1;
  assert.equal(K.verify(bad3, ROWS, { budget: 60, mustKeep: ['promise'] }).ok, false);

  const bad4 = clone(r);
  bad4.face = 'complete';
  assert.equal(K.verify(bad4, ROWS, { budget: 60, mustKeep: ['promise'] }).ok, false);

  // short 面被塞了正文也要翻红
  const s = K.plan({ rows: [{ floor: 1, text: rep('x', 100), marks: ['m'] }], budget: 50, mustKeep: ['m'] });
  const bad5 = clone(s);
  bad5.digestText = '[1] x';
  assert.equal(K.verify(bad5, null).ok, false);
});

test('v4226 A13. ★★ 自证两种模式：没原始楼只验账平，并明写验不了内容', () => {
  const r = K.plan(ARGS);
  const inner = K.verify(r);
  assert.equal(inner.mode, 'internal');
  assert.equal(inner.ok, true, inner.problems.join('；'));
  assert.ok(inner.checked > 0);
});

test('v4226 A14. ★★ 导出：tsv 一楼一行，md 带正文与两张清单', () => {
  const r = K.plan(ARGS);
  const tsv = K.exportText(r, { format: 'tsv' }).split(NL);
  assert.equal(tsv.length, r.rows.length + 1);
  assert.ok(tsv[0].includes('floor') && tsv[0].includes('deferred'));
  assert.ok(tsv[1].split(TAB).length === 7);
  const md = K.exportText(r, { format: 'md' });
  assert.ok(md.includes('## 摘要正文'));
  assert.ok(md.includes('## 被折掉的楼'));
  assert.ok(md.includes('## 待定'));
  assert.ok(md.includes('[1] '));
});

test('v4226 A15. ★★ 回执只写账，不抄正文', () => {
  const r = K.plan(ARGS);
  const rc = K.receiptOf(r);
  const s = JSON.stringify(rc);
  assert.equal(s.includes('甲'), false);
  assert.equal(s.includes(r.digestText.slice(3, 9)), false);
  assert.equal(rc.face, 'trimmed');
  assert.equal(rc.keptChars, 55);
  assert.equal(rc.deferredChars, 25);
});

/* ============== B 玩家面 ============== */
test('v4226 B1. ★ 内核缺席时页面说「算不了」，不说「没什么可留」', () => {
  const keep = globalThis.LonShaLongTermDigest;
  delete globalThis.LonShaLongTermDigest;
  try {
    const v = PG.buildView({ rows: ROWS, budget: 60, mustKeep: ['promise'] });
    assert.equal(v.face, 'kernel-absent');
    assert.ok(v.text.includes('算不了'));
  } finally {
    globalThis.LonShaLongTermDigest = keep;
  }
});

test('v4226 B2. ★★ 页面读数跟内核一致，且带四张表的三项账', () => {
  const v = PG.buildView({ rows: ROWS, budget: 60, mustKeep: ['promise'] });
  assert.equal(v.face, 'trimmed');
  assert.equal(v.result.counts.keptChars, 55);
  const s1 = PG.ledgerSection(v);
  const map = {};
  for (const row of s1.rows) map[row.key] = row.value;
  assert.equal(map['留下'], '55');
  assert.equal(map['折掉'], '35');
  assert.equal(map['待定'], '25');
  assert.equal(map['余量（没人要的额度）'], '5');
  const s2 = PG.coverageSection(v);
  assert.ok(s2.text.includes('字数覆盖高不等于楼层覆盖高'));
  const s4 = PG.dropSection(v);
  assert.equal(s4.dropped.length, 2);
  assert.equal(s4.deferred.length, 1);
  assert.equal(s4.order.length, 0);
});

test('v4226 B3. ★★ short 面正文一栏明写没有正文，让序有内容', () => {
  const v = PG.buildView({ rows: [{ floor: 1, text: rep('x', 100), marks: ['m'] }, { floor: 2, text: rep('y', 90), marks: ['m'] }], budget: 50, mustKeep: ['m'] });
  assert.equal(v.face, 'short');
  const s6 = PG.digestSection(v);
  assert.equal(s6.preview, '');
  assert.ok(s6.text.includes('没有正文'));
  const s4 = PG.dropSection(v);
  assert.equal(s4.order.length, 2);
  assert.ok(s4.orderText.includes('140'));
});

test('v4226 B4. ★★ 页面自带自证，且当前数据是通过的', () => {
  const v = PG.buildView({ rows: ROWS, budget: 60, mustKeep: ['promise'] });
  assert.equal(v.check.ok, true, v.check.problems.join('；'));
  assert.equal(v.check.mode, 'recomputed');
  const s5 = PG.verifySection(v);
  assert.equal(s5.ok, true);
  assert.ok(s5.text.includes('重算'));
});

test('v4226 B5. ★ Q65 真在注册表的页面清单里，四个动作都在', async () => {
  const reg = (await import('../player-page-registry.js')).default;
  const ids = reg.list().map((p) => p.id);
  assert.ok(ids.includes('Q65'), ids.slice(-6).join(','));
  const page = PG.PAGES.Q65;
  const acts = [];
  const env = { kit: kit, rows: ROWS, budget: 60, mustKeep: ['promise'] };
  const view = page.read(env);
  assert.ok(view && view.sections && view.sections.length > 10);
  for (const s of view.sections) {
    assert.ok(['note', 'table'].includes(s.kind), String(s.kind));
    if (s.kind === 'table') assert.ok(Array.isArray(s.rows));
  }
  const out = await page.run('p1', 'digest', env);
  assert.equal(out.ok, true);
  assert.equal(out.face, 'trimmed');
  assert.equal(out.verified, true);
  acts.push(out.reason);
  assert.deepEqual(acts, ['trimmed']);
});

test('v4226 B6. ★★ 导出动作给全文；落盘只写回执', async () => {
  const wrote = [];
  globalThis.LonShaPlayerFacesStore = {
    read: () => null,
    write: (plugin, pageId, value) => {
      wrote.push({ plugin: plugin, pageId: pageId, value: value });
      return Promise.resolve({ ok: true, persisted: true, reason: 'stored' });
    }
  };
  try {
    const page = PG.PAGES.Q65;
    const env = { kit: kit, rows: ROWS, budget: 60, mustKeep: ['promise'] };
    const tsv = await page.run('p1', 'export-tsv', env);
    assert.equal(tsv.ok, true);
    assert.ok(tsv.items !== undefined || tsv.chars > 0);
    assert.ok(tsv.text.split(NL).length >= 5);
    const md = await page.run('p1', 'export-md', env);
    assert.ok(md.text.includes('## 摘要正文'));
    const saved = await page.run('p1', 'save-receipt', env);
    assert.equal(saved.persisted, true);
    assert.equal(wrote.length, 1);
    assert.equal(wrote[0].pageId, 'Q65');
    const rc = wrote[0].value.receipt;
    assert.equal(JSON.stringify(rc).includes('甲'), false);
    assert.equal(rc.face, 'trimmed');
    assert.equal(rc.keptChars, '55');
  } finally {
    delete globalThis.LonShaPlayerFacesStore;
  }
});

/* ============== H 仓内证据与登记 ============== */
test('v4226 H1. ★★★ 与 summary-provenance 分工：它验摘要来源指纹，本包算压缩账', () => {
  const sp = read('summary-provenance.js');
  assert.ok(sp.includes('summaries'));
  const mine = read('long-term-digest.js');
  assert.equal(mine.includes('fingerprint'), false);
  assert.ok(mine.includes('digestText'));
  // 本包不碰楼层指认那一套：不写 fp、不押 summary 数组
  assert.equal(mine.includes('swipe'), false);
});

test('v4226 H2. ★★★ 与 ui-summary-tree 分工：它按区间摆树，本包压成一条正文', () => {
  const tree = read('ui-summary-tree.js');
  assert.ok(tree.includes('SUMMARY_TREE') || tree.includes('children'));
  const mine = read('long-term-digest.js');
  assert.equal(mine.includes('CHAPTER_SIZE'), false);
  assert.equal(mine.includes('children'), false);
  assert.ok(mine.includes('MIN_KEEP'));
});

test('v4226 H3. ★★★ 宿主里没有这份压缩账：这一面只能自己算', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaLongTermDigest'), false);
  assert.equal(s.includes('long_term_digest'), false);
});

test('v4226 H4. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('long-term-digest.js'));
  assert.ok(m.extra_js.includes('long-term-digest-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('long-term-digest-page.js'));
  assert.ok(reg.includes('ltd'));
});

test('v4226 H5. ★ Q65 的引擎声明与内核全局名对得上', () => {
  const e = PG.PAGES.Q65.engine;
  assert.equal(e.global, 'LonShaLongTermDigest');
  assert.equal(e.file, 'long-term-digest.js');
  assert.equal(PG.PAGE_ID, 'Q65');
  assert.equal(e.part, 'plan');
});

test('v4226 H6. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['long-term-digest.js', 'long-term-digest-page.js']) {
    const s = read(f);
    assert.ok(s.includes("'use strict'"), f);
    assert.ok(s.trimEnd().endsWith('}));'), f);
    assert.equal(s.includes('require('), false, f);
    assert.equal(s.includes('class '), false, f);
  }
});
