// tests/v4220_l30_fa11_chatlog_import.test.mjs - L30-FA11 聊天记录导入
// 内核 chatlog-import.js（解析 / 分段 / 去重两路 / 映射预演 / 撤销单）
// 玩家面 chatlog-import-page.js（Q59：三张表、预演不是结果、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../chatlog-import.js')).default;
globalThis.LonShaChatlogImport = K;
const PG = (await import('../chatlog-import-page.js')).default;
globalThis.LonShaChatlogImportPage = PG;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const NL = String.fromCharCode(10);
const T = ['阿离: 我到了杭州', '阿离: 雨很大', '诗人: 你在哪', '阿离: 我到了杭州', '随手记一句'].join(NL) + NL;
const clone = (x) => JSON.parse(JSON.stringify(x));

/* ============== A 内核面 ============== */
test('v4220 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数', () => {
  for (const k of ['plan', 'undo', 'verifyUndo', 'verify', 'stateLine', 'exportText']) assert.equal(typeof K[k], 'function', k);
  for (const f of ['chatlog-import.js', 'chatlog-import-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
  }
});

test('v4220 A2. ★★ 纯函数：同一份文本两次预演逐字相同', () => {
  assert.deepEqual(K.plan({ text: T }), K.plan({ text: T }));
});

test('v4220 A3. ★★ 归一文本：折叠空白与行尾 CR', () => {
  assert.equal(K.normText('  a   b  '), 'a b');
  assert.equal(K.normText('a' + String.fromCharCode(13) + 'b'), 'a b');
});

/* ============== B 解析与分段 ============== */
test('v4220 B1. ★★★ 同一人连着几行算一段（不是一行一段）', () => {
  const r = K.plan({ text: T });
  assert.equal(r.segments.length, 3);
  assert.deepEqual(r.segments.map((s) => s.speaker), ['阿离', '诗人', '阿离']);
  assert.equal(r.segments[0].lines, 2);
});

test('v4220 B2. ★★★ 全角冒号也认', () => {
  const r = K.plan({ text: '阿离' + String.fromCharCode(65306) + '我到了' + NL });
  assert.equal(r.segments.length, 1);
  assert.equal(r.segments[0].speaker, '阿离');
});

test('v4220 B3. ★★★ 网址里的冒号不当分隔符（整行归不到人）', () => {
  const s = K.splitLine('看这个 http://x');
  assert.equal(s.speaker, '');
});

test('v4220 B4. ★★★ 没归到人的行单独计数并逐行点名（不假装是台词）', () => {
  const r = K.plan({ text: T });
  assert.equal(r.counts.loose, 1);
  assert.deepEqual(r.loose.map((x) => x.line), [5]);
  assert.equal(r.face, 'partial');
});

test('v4220 B5. ★★ 空行不计入行内容，但计入行数', () => {
  const r = K.plan({ text: 'a: x' + NL + NL + 'b: y' + NL });
  assert.equal(r.counts.blank, 2);
  assert.equal(r.segments.length, 2);
});

/* ============== C 去重两路 ============== */
test('v4220 C1. ★★★ 文内重复：后面的标 duplicateOf 且不进映射表', () => {
  const r = K.plan({ text: '甲: 同一句' + NL + '乙: 同一句' + NL });
  assert.equal(r.duplicates.length, 1);
  assert.equal(r.duplicates[0].origin, 'text');
  assert.equal(r.duplicates[0].duplicateOf, 'seg1');
  assert.equal(r.mapping.length, 1);
});

test('v4220 C2. ★★★ 已在记忆里（known）：整份再导一遍不产生新段', () => {
  const r = K.plan({ text: '甲: 同一句' + NL + '乙: 同一句' + NL, known: ['同一句'] });
  assert.equal(r.face, 'deduped');
  assert.equal(r.mapping.length, 0);
  assert.equal(r.duplicates.length, 2);
  assert.equal(r.duplicates[0].origin, 'memory');
});

test('v4220 C3. ★★ known 只认归一后的整段文本，不做子串匹配', () => {
  const r = K.plan({ text: '甲: 同一句很长' + NL, known: ['同一句'] });
  assert.equal(r.mapping.length, 1);
  assert.equal(r.duplicates.length, 0);
});

/* ============== D 五档 face ============== */
test('v4220 D1. ★★★ 没文本：absent（不是「全都重复」）', () => {
  const r = K.plan({ text: '   ' });
  assert.equal(r.face, 'absent');
  assert.equal(r.why, 'no-text');
  assert.equal(K.stateLine(r).includes('不是'), true);
});

test('v4220 D2. ★★★ 有行但一句没归到人：unparsed（不是「没有新内容」）', () => {
  const r = K.plan({ text: '没有冒号的一行' + NL + '又一行' + NL });
  assert.equal(r.face, 'unparsed');
  assert.equal(r.counts.segments, 0);
  assert.equal(K.stateLine(r).includes('不导'), true);
});

test('v4220 D3. ★★ 全重复 = deduped；有新的 = ok；有没归到的 = partial', () => {
  assert.equal(K.plan({ text: '甲: x' + NL, known: ['x'] }).face, 'deduped');
  assert.equal(K.plan({ text: '甲: x' + NL }).face, 'ok');
  assert.equal(K.plan({ text: '甲: x' + NL + '野行' + NL }).face, 'partial');
});

test('v4220 D4. ★★★ 五档文案互不相同', () => {
  const lines = [
    K.stateLine(K.plan({ text: '' })),
    K.stateLine(K.plan({ text: '没冒号' + NL })),
    K.stateLine(K.plan({ text: '甲: x' + NL, known: ['x'] })),
    K.stateLine(K.plan({ text: '甲: x' + NL + '野' + NL })),
    K.stateLine(K.plan({ text: '甲: x' + NL }))
  ];
  assert.equal(new Set(lines).size, 5, JSON.stringify(lines));
});

/* ============== E 映射预演 ============== */
test('v4220 E1. ★★★ 映射行的 id 恰好是没被判重复的那些段', () => {
  const r = K.plan({ text: T });
  const segIds = r.segments.filter((s) => !s.duplicateOf).map((s) => s.id);
  assert.deepEqual(r.mapping.map((m) => m.id), segIds);
  assert.equal(K.verify(r).ok, true, JSON.stringify(K.verify(r).problems));
});

test('v4220 E2. ★★★ 映射行只带短切片，不抄整段正文（长段也一样）', () => {
  const long = '甲: ' + '很长的内容'.repeat(40);
  const r = K.plan({ text: long + NL });
  assert.ok(r.mapping[0].preview.length <= 40, String(r.mapping[0].preview.length));
});

test('v4220 E3. ★★ 预演声明自己没写：applied 恒 false', () => {
  const r = K.plan({ text: T });
  assert.equal(r.applied, false);
  const bad = clone(r);
  bad.applied = true;
  assert.ok(K.verify(bad).problems.includes('applied-not-false'));
});

/* ============== F 撤销单 ============== */
test('v4220 F1. ★★★ 撤销单恰好是映射表那批，字数也对得上', () => {
  const r = K.plan({ text: T });
  const u = K.undo(r);
  assert.deepEqual(u.restored, ['seg1', 'seg2', 'seg3']);
  assert.equal(u.restoredChars, 16);
  assert.equal(K.verifyUndo(r, u).ok, true, JSON.stringify(K.verifyUndo(r, u).problems));
});

test('v4220 F2. ★★ 一条新的都没有：撤销单空，reason 说 nothing-to-undo', () => {
  const r = K.plan({ text: '甲: x' + NL, known: ['x'] });
  const u = K.undo(r);
  assert.equal(u.reason, 'nothing-to-undo');
  assert.deepEqual(u.restored, []);
});

test('v4220 F3. ★★★ 撤销单少一条就红', () => {
  const r = K.plan({ text: T });
  const u = K.undo(r);
  const bad = clone(u);
  bad.restored = ['seg1'];
  assert.ok(K.verifyUndo(r, bad).problems.includes('undo-set-drift'));
});

test('v4220 F4. ★★★ 把重复段塞进撤销单：点名 undo-includes-duplicate', () => {
  const r = K.plan({ text: '甲: 同一句' + NL + '乙: 同一句' + NL });
  const u = K.undo(r);
  const bad = clone(u);
  bad.restored = ['seg1', 'seg2'];
  assert.ok(K.verifyUndo(r, bad).problems.includes('undo-includes-duplicate:seg2'));
});

/* ============== G 自证 ============== */
test('v4220 G1. ★★★ 真结果上自证必过', () => {
  for (const r of [K.plan({ text: T }), K.plan({ text: '甲: x' + NL }), K.plan({ text: '' })]) {
    assert.equal(K.verify(r).ok, true, JSON.stringify(K.verify(r).problems));
  }
});

test('v4220 G2. ★★★ 把重复段塞进映射表：点名 duplicate-in-mapping 与覆盖漂移', () => {
  const r = clone(K.plan({ text: '甲: 同一句' + NL + '乙: 同一句' + NL }));
  r.mapping.push({ id: 'seg2', kind: 'event', speaker: '乙', floor: 2, chars: 6, preview: '同一句' });
  const p = K.verify(r).problems;
  assert.ok(p.includes('duplicate-in-mapping:seg2'), JSON.stringify(p));
  assert.ok(p.includes('segment-coverage-drift'));
});

test('v4220 G3. ★★★ 把没归到人的行藏掉：点名 loose-count-drift', () => {
  const r = clone(K.plan({ text: T }));
  r.loose = [];
  assert.ok(K.verify(r).problems.includes('loose-count-drift'));
});

test('v4220 G4. ★★ 字数对不上：点名 chars-drift', () => {
  const r = clone(K.plan({ text: T }));
  r.counts.chars = 1;
  assert.ok(K.verify(r).problems.includes('chars-drift'));
});

test('v4220 G5. ★★★ 把 face 说成 ok（其实有没归到的）：点名 face-ok-with-loose', () => {
  const r = clone(K.plan({ text: T }));
  r.face = 'ok';
  assert.ok(K.verify(r).problems.includes('face-ok-with-loose'));
});

test('v4220 G6. ★★★ known 里没有却标成「记忆里已有」：点名 duplicate-known-missing', () => {
  const r = clone(K.plan({ text: '甲: x' + NL, known: ['x'] }));
  r.knownKeys = [];
  assert.ok(K.verify(r).problems.includes('duplicate-known-missing:seg1'), JSON.stringify(K.verify(r).problems));
});

/* ============== H 玩家面 Q59 ============== */
test('v4220 H1. ★★★ 内核缺席：页报 absent（不是「没有新内容」）', () => {
  const bak = globalThis.LonShaChatlogImport;
  delete globalThis.LonShaChatlogImport;
  try {
    const page = PG.PAGES.Q59.read({ plugin: {}, kit: kit, text: T });
    assert.equal(page.face, 'absent');
    assert.ok(String(page.text).includes('不是'), String(page.text));
  } finally {
    globalThis.LonShaChatlogImport = bak;
  }
});

test('v4220 H2. ★★★ 没文本：文案不冒充「全都重复」', () => {
  const page = PG.PAGES.Q59.read({ plugin: {}, kit: kit, text: '' });
  assert.ok(JSON.stringify(page).includes('没东西可导'), JSON.stringify(page).slice(0, 400));
});

test('v4220 H3. ★★★ KPI 是真读数（与内核同一组数）', () => {
  const page = PG.PAGES.Q59.read({ plugin: {}, kit: kit, text: T });
  const r = K.plan({ text: T });
  const m = {};
  for (const k of page.kpis) m[k.label] = k.value;
  assert.equal(m['分段'], String(r.counts.segments));
  assert.equal(m['会创建'], String(r.counts.created));
  assert.equal(m['重复'], String(r.counts.duplicates));
  assert.equal(m['没归到人'], String(r.counts.loose));
  assert.equal(m['自证'], '通过');
});

test('v4220 H4. ★★★ 三张表各自分开：分段 / 重复 / 没归到人的行', () => {
  const v = PG.buildView({ text: T });
  assert.equal(PG.segmentSection(v).rows.length, 3);
  assert.equal(PG.dupSection(v).rows.length, 0);
  assert.equal(PG.looseSection(v).rows.length, 1);
});

test('v4220 H5. ★★★ 重复段在页面上写明「重复自哪一段」，不混进映射表', () => {
  const v = PG.buildView({ text: '甲: 同一句' + NL + '乙: 同一句' + NL });
  const d = PG.dupSection(v);
  assert.equal(d.rows.length, 1);
  assert.equal(d.rows[0].origin, '重复自 seg1');
  assert.equal(PG.mappingSection(v).rows.length, 1);
});

test('v4220 H6. ★★★ 映射预演文案说「会创建」，不说「已创建」', () => {
  const s = PG.mappingSection(PG.buildView({ text: T }));
  assert.ok(s.text.includes('会创建'));
  assert.ok(s.text.includes('还没写'));
  assert.ok(!s.text.includes('已创建'));
});

test('v4220 H7. ★★★ 动作 preview：计数是真读数', async () => {
  const r = await PG.PAGES.Q59.run({}, 'preview', { text: T });
  assert.equal(r.face, 'partial');
  assert.equal(r.counts.segments, 3);
  assert.deepEqual(r.created, ['seg1', 'seg2', 'seg3']);
});

test('v4220 H8. ★★★ 动作 undo-list：列单不动手', async () => {
  const r = await PG.PAGES.Q59.run({}, 'undo-list', { text: T });
  assert.equal(r.ok, true);
  assert.equal(r.reason, 'listed');
  assert.deepEqual(r.restored, ['seg1', 'seg2', 'seg3']);
});

test('v4220 H9. ★★★ 落盘：真写了才叫 persisted', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const w = await PG.persistResult(fakePlugin, { segments: '3', created: '3' });
  assert.equal(w.persisted, true, JSON.stringify(w));
});

test('v4220 H10. ★★ 没有写入口：如实报 store-absent', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { segments: '1' });
    assert.equal(w.reason, 'store-absent');
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4220 H11. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q59.run(null, 'nope', {});
  assert.equal(r.reason, 'unknown-action');
});

test('v4220 H12. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'));
  assert.equal(s.rows.length, 0);
});

test('v4220 H13. ★★ 页面不出绝对路径、不出 object Object', () => {
  const page = JSON.stringify(PG.PAGES.Q59.read({ plugin: {}, kit: kit, text: T }));
  const abs = String.fromCharCode(47) + 'home' + String.fromCharCode(47);
  assert.equal(page.includes(abs), false);
  assert.equal(page.includes('object Object'), false);
});

/* ============== I 真仓证据与登记 ============== */
test('v4220 I1. ★★★ 与既有导入管线的分工：它们导归档，本页导聊天记录', () => {
  const pipe = read('import-pipeline-page.js');
  assert.ok(pipe.length > 0);
  assert.equal(pipe.includes('chatlog'), false);
  const mine = read('chatlog-import.js');
  assert.equal(mine.includes('storage'), false, '内核不得持有写回通道');
  assert.equal(mine.includes('write('), false);
});

test('v4220 I2. ★★★ 宿主里没有聊天记录解析：这一面只能自己算', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaChatlogImport'), false);
  assert.equal(s.includes('chatlog_import'), false);
});

test('v4220 I3. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('chatlog-import.js'));
  assert.ok(m.extra_js.includes('chatlog-import-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('chatlog-import-page.js'));
  assert.ok(reg.includes('cli'));
});

test('v4220 I4. ★ Q59 真在注册表的页面清单里', async () => {
  const reg = (await import('../player-page-registry.js')).default;
  const ids = reg.list().map((p) => p.id);
  assert.ok(ids.includes('Q59'), ids.slice(-6).join(','));
});

test('v4220 I5. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['chatlog-import.js', 'chatlog-import-page.js']) {
    const s = read(f);
    assert.ok(s.includes(String.fromCharCode(39) + 'use strict' + String.fromCharCode(39)), f);
    assert.ok(s.trim().endsWith('}));'), f);
  }
});

test('v4220 I6. ★ 内核不用正则', () => {
  const s = read('chatlog-import.js');
  assert.equal(s.includes('RegExp'), false);
  assert.equal(s.includes('new Reg'), false);
});
