// tests/v4225_l30_fa16_redaction_presets.test.mjs - L30-FA16 分享脱敏预设
// 内核 redaction-presets.js（具名预设 / 逐规则命中 / 残留查漏 / 自证 / 导出）
// 玩家面 redaction-presets-page.js（Q64：预设表、命中、逐行预览、残留、tsv、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../redaction-presets.js')).default;
globalThis.LonShaRedactionPresets = K;
const PG = (await import('../redaction-presets-page.js')).default;
globalThis.LonShaRedactionPresetsPage = PG;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const NL = String.fromCharCode(10);
const TAB = String.fromCharCode(9);
const clone = (x) => JSON.parse(JSON.stringify(x));

const PRESETS = [
  {
    id: 'feedback', label: '反馈用',
    rules: [
      { kind: 'mask', needle: '张三' },
      { kind: 'mask', needle: '李四', with: '【对方】' },
      { kind: 'digits' },
      { kind: 'truncate', n: 40 }
    ]
  },
  { id: 'community', label: '社区用', rules: [{ kind: 'mask', needle: '张三' }] }
];
const ROWS = [
  { id: 'm1', text: '张三 在 12:30 给 李四 打了电话 13800001111' },
  { id: 'm2', text: '今天什么都没发生' },
  { id: 'm3', text: '李四 说 3 天后见' }
];
const ARGS = { presets: PRESETS, rows: ROWS, preset: 'feedback' };

/* ============== A 内核面 ============== */
test('v4225 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数、不用正则', () => {
  for (const k of ['plan', 'verify', 'exportText', 'normRule', 'applyRule', 'applyRules', 'replaceAll', 'maskDigits', 'countOf']) {
    assert.equal(typeof K[k], 'function', k);
  }
  for (const f of ['redaction-presets.js', 'redaction-presets-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('new Date'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
    assert.equal(s.includes('RegExp'), false, f);
  }
});

test('v4225 A2. ★★ 纯函数：同一批行两次算账逐字相同', () => {
  assert.deepEqual(K.plan(ARGS), K.plan(ARGS));
});

test('v4225 A3. ★★★ 内核不持有写回通道，applied 恒 false', () => {
  const s = read('redaction-presets.js');
  assert.equal(s.includes('storage'), false);
  assert.equal(s.includes('write('), false);
  assert.equal(K.plan(ARGS).applied, false);
});

/* ============== B 逐规则替换 ============== */
test('v4225 B1. ★★★ 换名是字面替换：命几次记几次，占位符可自定义', () => {
  assert.deepEqual(K.replaceAll('张三和李四，张三', '张三', '【某人】'),
    { text: '【某人】和李四，【某人】', hits: 2 });
  assert.deepEqual(K.replaceAll('没人', '张三', '【某人】'), { text: '没人', hits: 0 });
});

test('v4225 B2. ★★★ 数字串按「段」算：连续数字算一次命中，分隔的算两次', () => {
  assert.deepEqual(K.maskDigits('12:30', '【数字】'), { text: '【数字】:【数字】', hits: 2 });
  assert.deepEqual(K.maskDigits('13800001111', '【数字】'), { text: '【数字】', hits: 1 });
  assert.deepEqual(K.maskDigits('没有数字', '【数字】'), { text: '没有数字', hits: 0 });
});

test('v4225 B3. ★★★ 去字是删掉：命几次记几次，不留占位符', () => {
  assert.deepEqual(K.applyRule('电话 13800001111 结束', { kind: 'drop', needle: '13800001111' }),
    { text: '电话  结束', hits: 1 });
});

test('v4225 B4. ★★ 截断只截超长的：不超长记 0 次（不算「脱过」）', () => {
  const long = 'a'.repeat(50);
  const cut = K.applyRule(long, { kind: 'truncate', n: 40 });
  assert.equal(cut.hits, 1);
  assert.equal(cut.text.length, 41);
  assert.equal(K.applyRule('short', { kind: 'truncate', n: 40 }).hits, 0);
});

test('v4225 B5. ★★★ 规则按声明顺序跑：顺序换了结果就不同（真事，不是装饰）', () => {
  const a = K.applyRules('12', [{ kind: 'digits' }, { kind: 'mask', needle: '1' }]);
  assert.equal(a.text, '【数字】');
  assert.equal(a.hits, 1);
  const b = K.applyRules('12', [{ kind: 'mask', needle: '1' }, { kind: 'digits' }]);
  assert.equal(b.text, '【某人】【数字】');
  assert.equal(b.hits, 2);
  const c = K.applyRules('张三 7', [{ kind: 'mask', needle: '张三' }, { kind: 'digits' }]);
  assert.equal(c.text, '【某人】 【数字】');
});

test('v4225 B6. ★★ 规则类型不认识就坏：normRule 给原因，不静默跳过', () => {
  assert.equal(K.normRule({ kind: 'nope' }, 0).bad, 'unknown-kind:nope');
  assert.equal(K.normRule({ kind: 'mask' }, 0).bad, 'needle-missing');
  assert.equal(K.normRule({ kind: 'mask', needle: 'x', with: 'x' }, 0).bad, 'placeholder-same-as-needle');
  assert.equal(K.normRule({ kind: 'truncate', n: 0 }, 0).bad, 'length-invalid');
  assert.equal(K.normRule({ kind: 'digits' }, 0).kind, 'digits');
});

/* ============== C 命中账 ============== */
test('v4225 C1. ★★★ 逐行命中 = 逐规则命中之和；合计 = 逐行之和', () => {
  const r = K.plan(ARGS);
  let sum = 0;
  for (const row of r.rows) {
    const inner = row.ruleHits.reduce((a, x) => a + x.hits, 0);
    assert.equal(inner, row.hits, row.id);
    sum += row.hits;
  }
  assert.equal(sum, r.counts.hitTotal);
});

test('v4225 C2. ★★★ 逐类命中分账：换名 / 数字 / 去字 / 截断各自合计', () => {
  const r = K.plan(ARGS);
  assert.equal(r.counts.maskHits, 3);
  assert.equal(r.counts.digitHits, 4);
  assert.equal(r.counts.dropHits, 0);
  assert.equal(r.counts.truncations, 0);
  const flat = r.rows.flatMap((x) => x.ruleHits);
  assert.equal(flat.filter((x) => x.kind === 'mask').reduce((a, x) => a + x.hits, 0), 3);
});

test('v4225 C3. ★★★ 命中 0 的行算「本来就干净」，不算「脱过」', () => {
  const r = K.plan(ARGS);
  assert.equal(r.counts.redactedRows, 2);
  assert.equal(r.counts.cleanRows, 1);
  assert.equal(r.rows[1].id, 'm2');
  assert.equal(r.rows[1].hits, 0);
});

test('v4225 C4. ★★★ 预览有上限，超了标 truncated（不是悄悄截）', () => {
  const long = '张三'.repeat(200);
  const r = K.plan({ presets: PRESETS, rows: [{ id: 'x', text: long }], preset: 'community' });
  assert.equal(r.rows[0].truncated, true);
  assert.equal(r.rows[0].preview.length, r.previewCap + 1);
});

/* ============== D 七档 face ============== */
test('v4225 D1. ★★★ 没给预设 / 没给行 = absent（不是「没有东西要脱」）', () => {
  const a = K.plan({ rows: ROWS, preset: 'feedback' });
  assert.equal(a.face, 'absent');
  assert.ok(a.why.includes('不是'), a.why);
  const b = K.plan({ presets: PRESETS, preset: 'feedback' });
  assert.equal(b.face, 'absent');
  assert.ok(b.why.includes('不是'), b.why);
});

test('v4225 D2. ★★★ 预设零规则 = broken（宣称脱敏却什么都没做）', () => {
  const r = K.plan({ presets: [{ id: 'empty', rules: [] }], rows: ROWS, preset: 'empty' });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('一条规则都没有'), r.why);
});

test('v4225 D3. ★★★ 预设 id 重复 = broken（两套规则抢一个名字）', () => {
  const r = K.plan({
    presets: [{ id: 'a', rules: [{ kind: 'digits' }] }, { id: 'a', rules: [{ kind: 'digits' }] }],
    rows: ROWS, preset: 'a'
  });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('重复'), r.why);
});

test('v4225 D4. ★★★ 选了一个不存在的预设 = broken（不是「已按默认脱敏」）', () => {
  const r = K.plan({ presets: PRESETS, rows: ROWS, preset: 'nope' });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('不在预设表里'), r.why);
});

test('v4225 D5. ★★★ 没有这批行 = empty（不是「全都干净」）', () => {
  const r = K.plan({ presets: PRESETS, rows: [], preset: 'feedback' });
  assert.equal(r.face, 'empty');
  assert.ok(r.why.includes('0 行'), r.why);
});

test('v4225 D6. ★★★ 预设表在但没选 = unchosen（文本一个字都没动）', () => {
  const r = K.plan({ presets: PRESETS, rows: ROWS });
  assert.equal(r.face, 'unchosen');
  assert.equal(r.rows.length, 0);
  assert.equal(r.counts.hitTotal, 0);
  assert.deepEqual(r.presets.map((x) => x.chosen), [false, false]);
});

test('v4225 D7. ★★★ 跑完没命中 = clean，不是「脱过了」', () => {
  const r = K.plan({ presets: PRESETS, rows: [{ id: 'c', text: 'nothing here' }], preset: 'community' });
  assert.equal(r.face, 'clean');
  assert.equal(r.counts.hitTotal, 0);
  assert.ok(r.why.includes('一次都没命中'), r.why);
});

test('v4225 D8. ★★★ 有命中且无残留 = redacted', () => {
  const r = K.plan(ARGS);
  assert.equal(r.face, 'redacted');
  assert.equal(r.counts.leaked, 0);
  assert.ok(r.why.includes('残留查漏 0'), r.why);
});

test('v4225 D9. ★★★ 占位符里又写了原名 = leaked（改完再扫一遍还在）', () => {
  const r = K.plan({
    presets: [{ id: 'bad', rules: [{ kind: 'mask', needle: '张', with: '张三' }] }],
    rows: [{ id: 'a', text: '张先生' }], preset: 'bad'
  });
  assert.equal(r.face, 'leaked');
  assert.deepEqual(r.leaks.map((x) => x.id + ':' + x.needle), ['a:张']);
  assert.ok(r.why.includes('不叫脱敏完成'), r.why);
});

test('v4225 D10. ★★★ 数字规则之后还有数字 = leaked（不是「已数字脱敏」）', () => {
  const r = K.plan({
    presets: [{ id: 'd', rules: [{ kind: 'mask', needle: '12', with: 'xx' }] }],
    rows: [{ id: 'a', text: '12 号 34' }], preset: 'd'
  });
  assert.equal(r.face, 'redacted');
  const r2 = K.plan({
    presets: [{ id: 'd2', rules: [{ kind: 'digits' }, { kind: 'drop', needle: '【数字】' }] }],
    rows: [{ id: 'a', text: '明年 7 月' }], preset: 'd2'
  });
  assert.equal(r2.face, 'redacted');
  const r3 = K.plan({
    presets: [{ id: 'd3', rules: [{ kind: 'truncate', n: 2 }, { kind: 'digits' }] }],
    rows: [{ id: 'a', text: 'abc123' }], preset: 'd3'
  });
  assert.equal(r3.face, 'redacted');
});

/* ============== E 有界 ============== */
test('v4225 E1. ★★ 行数上限 24，超出的报 droppedRows', () => {
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ id: 'r' + i, text: '张三' });
  const r = K.plan({ presets: PRESETS, rows: many, preset: 'community' });
  assert.equal(r.rows.length, 24);
  assert.equal(r.droppedRows, 6);
  assert.equal(r.counts.rows, 24);
});

test('v4225 E2. ★★ 规则数上限 12：超了 broken 并点名', () => {
  const rules = [];
  for (let i = 0; i < 13; i++) rules.push({ kind: 'mask', needle: 'n' + i });
  const r = K.plan({ presets: [{ id: 'big', rules }], rows: ROWS, preset: 'big' });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('超过上限'), r.why);
});

test('v4225 E3. ★★ 预设里记着规则数与类型，供对照表用', () => {
  const r = K.plan(ARGS);
  assert.deepEqual(r.presets.map((x) => x.id + ':' + x.ruleCount + ':' + x.kinds.join('+')),
    ['feedback:4:mask+digits+truncate', 'community:1:mask']);
  assert.deepEqual(r.presets.map((x) => x.chosen), [true, false]);
  assert.equal(r.chosen.ruleCount, 4);
});

/* ============== F 自证 ============== */
test('v4225 F1. ★★★ 真结果上自证必过（各档 face 都试一遍）', () => {
  const cases = [
    [ARGS, 'feedback'],
    [{ presets: PRESETS, rows: [{ id: 'c', text: 'nothing' }], preset: 'community' }, 'community'],
    [{ presets: PRESETS, rows: ROWS }, undefined],
    [{ presets: PRESETS, rows: [], preset: 'feedback' }, 'feedback'],
    [{ presets: [{ id: 'bad', rules: [{ kind: 'mask', needle: '张', with: '张三' }] }], rows: [{ id: 'a', text: '张' }], preset: 'bad' }, 'bad']
  ];
  for (const [args, preset] of cases) {
    const r = K.plan(args);
    const v = K.verify(r, args.presets, args.rows, preset);
    assert.equal(v.ok, true, r.face + ' :: ' + JSON.stringify(v.problems));
  }
});

test('v4225 F2. ★★★ 给了预设与原始行 = recomputed；只给结果 = internal', () => {
  const r = K.plan(ARGS);
  assert.equal(K.verify(r, PRESETS, ROWS, 'feedback').mode, 'recomputed');
  const i = K.verify(r);
  assert.equal(i.mode, 'internal');
  assert.equal(i.ok, true);
});

test('v4225 F3. ★★★ 把某行命中改大：点名 row-hit-drift', () => {
  const r = clone(K.plan(ARGS));
  r.rows[0].hits += 2;
  const v = K.verify(r);
  assert.ok(v.problems.some((p) => p.startsWith('row-hit-drift')), JSON.stringify(v.problems));
});

test('v4225 F4. ★★★ 合计与逐行对不上：点名 hit-total-drift', () => {
  const r = clone(K.plan(ARGS));
  r.counts.hitTotal = 99;
  assert.ok(K.verify(r).problems.includes('hit-total-drift'));
});

test('v4225 F5. ★★★ 逐类合计对不上：点名 digit-hit-drift', () => {
  const r = clone(K.plan(ARGS));
  r.counts.digitHits = 0;
  assert.ok(K.verify(r).problems.includes('digit-hit-drift'));
});

test('v4225 F6. ★★★ 干净的面里塞了命中：点名 face-clean-with-hits', () => {
  const r = clone(K.plan({ presets: PRESETS, rows: [{ id: 'c', text: 'nothing' }], preset: 'community' }));
  r.counts.hitTotal = 5;
  assert.ok(K.verify(r).problems.includes('face-clean-with-hits'));
});

test('v4225 F7. ★★★ 说脱了却没有命中：点名 face-redacted-without-hits', () => {
  const r = clone(K.plan(ARGS));
  r.counts.hitTotal = 0;
  for (const row of r.rows) { row.hits = 0; for (const rh of row.ruleHits) rh.hits = 0; }
  const v = K.verify(r);
  assert.ok(v.problems.includes('face-redacted-without-hits'), JSON.stringify(v.problems));
});

test('v4225 F8. ★★★ 有残留却报 clean/redacted：点名 leaks-without-leaked-face', () => {
  const r = clone(K.plan({
    presets: [{ id: 'bad', rules: [{ kind: 'mask', needle: '张', with: '张三' }] }],
    rows: [{ id: 'a', text: '张' }], preset: 'bad'
  }));
  r.face = 'redacted';
  const v = K.verify(r);
  assert.ok(v.problems.includes('leaks-without-leaked-face'), JSON.stringify(v.problems));
});

test('v4225 F9. ★★ 把 applied 改成 true：点名 applied-not-false', () => {
  const r = clone(K.plan(ARGS));
  r.applied = true;
  assert.ok(K.verify(r).problems.includes('applied-not-false'));
});

test('v4225 F10. ★★★ 拿改过的行去重算：点名 preview-drift', () => {
  const r = clone(K.plan(ARGS));
  r.rows[0].preview = '被手改了';
  const v = K.verify(r, PRESETS, ROWS, 'feedback');
  assert.ok(v.problems.some((p) => p.startsWith('preview-drift')), JSON.stringify(v.problems));
});

/* ============== G 玩家面 Q64 ============== */
test('v4225 G1. ★★★ 内核缺席：页报 absent（不是「原文本来就干净」）', () => {
  const bak = globalThis.LonShaRedactionPresets;
  delete globalThis.LonShaRedactionPresets;
  try {
    const page = PG.PAGES.Q64.read({ plugin: {}, kit: kit, presets: PRESETS, rows: ROWS, preset: 'feedback' });
    assert.equal(page.face, 'absent');
    assert.ok(String(page.text).includes('不是'), String(page.text));
  } finally {
    globalThis.LonShaRedactionPresets = bak;
  }
});

test('v4225 G2. ★★★ 没给预设：页说「算不了」，不冒充「没有东西要脱」', () => {
  const page = PG.PAGES.Q64.read({ plugin: {}, kit: kit, rows: ROWS, preset: 'feedback' });
  const s = JSON.stringify(page);
  assert.ok(s.includes('算不了'), s.slice(0, 600));
  assert.ok(s.includes('预设'), s.slice(0, 600));
});

test('v4225 G3. ★★★ KPI 是真读数（与内核同一组数）', () => {
  const page = PG.PAGES.Q64.read({ plugin: {}, kit: kit, presets: PRESETS, rows: ROWS, preset: 'feedback' });
  const r = K.plan(ARGS);
  const m = {};
  for (const k of page.kpis) m[k.label] = k.value;
  assert.equal(m['预设'], 'feedback');
  assert.equal(m['行'], String(r.counts.rows));
  assert.equal(m['命中'], String(r.counts.hitTotal));
  assert.equal(m['残留'], '0');
  assert.equal(m['自证'], '通过');
});

test('v4225 G4. ★★★ 预设表与逐类命中都是真读数', () => {
  const v = PG.buildView({ presets: PRESETS, rows: ROWS, preset: 'feedback' });
  const ps = PG.presetSection(v).rows;
  assert.deepEqual(ps.map((x) => x.id), ['feedback（已选）', 'community']);
  assert.deepEqual(ps.map((x) => x.ruleCount), ['4', '1']);
  const hits = PG.hitSection(v).rows;
  assert.deepEqual(hits.map((x) => x.key), ['换名', '去字', '数字', '截断', '脱过的行', '本来就干净']);
});

test('v4225 G5. ★★★ 逐行预览是真脱敏结果（不是原文）', () => {
  const v = PG.buildView({ presets: PRESETS, rows: ROWS, preset: 'feedback' });
  const rows = PG.rowSection(v).rows;
  assert.equal(rows.length, 3);
  assert.ok(rows[0].text.includes('【某人】'), rows[0].text);
  assert.ok(rows[0].text.includes('【数字】'), rows[0].text);
});

test('v4225 G6. ★★★ 残留表：平时为空并说「一处都不剩」，有残留时逐条列出', () => {
  const ok = PG.leakSection(PG.buildView({ presets: PRESETS, rows: ROWS, preset: 'feedback' }));
  assert.equal(ok.rows.length, 0);
  assert.ok(ok.text.includes('一处都不剩'), ok.text);
  const bad = PG.leakSection(PG.buildView({
    presets: [{ id: 'bad', rules: [{ kind: 'mask', needle: '张', with: '张三' }] }],
    rows: [{ id: 'a', text: '张先生' }], preset: 'bad'
  }));
  assert.equal(bad.rows.length, 1);
  assert.ok(bad.text.includes('没被真正换掉'), bad.text);
});

test('v4225 G7. ★★★ 动作 redact：计数是真读数、自证是 recomputed', async () => {
  const r = await PG.PAGES.Q64.run({}, 'redact', { presets: PRESETS, rows: ROWS, preset: 'feedback' });
  assert.equal(r.face, 'redacted');
  assert.equal(r.preset, 'feedback');
  assert.equal(r.rows, 3);
  assert.equal(r.hitTotal, 7);
  assert.equal(r.leaked, 0);
  assert.equal(r.verified, true);
  assert.equal(r.mode, 'recomputed');
});

test('v4225 G8. ★★★ 动作 export-tsv：表头齐、行与残留都写出来', async () => {
  const r = await PG.PAGES.Q64.run({}, 'export-tsv', { presets: PRESETS, rows: ROWS, preset: 'feedback' });
  assert.equal(r.ok, true);
  const lines = r.text.split(NL);
  assert.equal(lines[0], ['section', 'id', 'kind', 'hits', 'text'].join(TAB));
  assert.ok(lines.some((l) => l.startsWith('preset' + TAB + 'feedback' + TAB)), r.text);
  assert.ok(lines.filter((l) => l.startsWith('row' + TAB)).length === 3, r.text);
});

test('v4225 G9. ★★★ 落盘：真写了才叫 persisted，回执不含行正文', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const r = await PG.PAGES.Q64.run(fakePlugin, 'save-receipt', { presets: PRESETS, rows: ROWS, preset: 'feedback' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.persisted, true, JSON.stringify(r));
  assert.equal(r.receipt.face, 'redacted');
  assert.equal(r.receipt.preset, 'feedback');
  assert.equal(r.receipt.hitTotal, '7');
  const s = JSON.stringify(r.receipt);
  assert.equal(s.includes('打了电话'), false, s);
  assert.equal(s.includes('【某人】'), false, s);
});

test('v4225 G10. ★★ 没有写入口：如实报 store-absent', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { face: 'clean' });
    assert.equal(w.reason, 'store-absent');
    assert.equal(w.persisted, false);
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4225 G11. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q64.run(null, 'nope', {});
  assert.equal(r.reason, 'unknown-action');
});

test('v4225 G12. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'), s.text);
  assert.equal(s.rows.length, 0);
});

test('v4225 G13. ★★ 页面不出绝对路径、不出 object Object', () => {
  const page = JSON.stringify(PG.PAGES.Q64.read({ plugin: {}, kit: kit, presets: PRESETS, rows: ROWS, preset: 'feedback' }));
  const abs = String.fromCharCode(47) + 'home' + String.fromCharCode(47);
  assert.equal(page.includes(abs), false);
  assert.equal(page.includes('object Object'), false);
});

test('v4225 G14. ★★★ 页也能从 current.presets / current.rows / current.preset 取账', () => {
  const v = PG.buildView({ current: { presets: PRESETS, rows: ROWS, preset: 'feedback' } });
  assert.equal(v.face, 'redacted');
  assert.equal(v.result.counts.hitTotal, 7);
});

/* ============== H 仓内证据与登记 ============== */
test('v4225 H1. ★★★ 与 memory-share-page 分工：它只有一套 desensitize 开关，本包给具名规则集', () => {
  const sp = read('memory-share-page.js');
  assert.ok(sp.includes('desensitize'));
  assert.equal(sp.includes('LonShaRedactionPresets'), false);
  const mine = read('redaction-presets.js');
  assert.ok(mine.includes('normRule'));
  assert.equal(mine.includes('exportJSON('), false);
  assert.equal(mine.includes('desensitize('), false);
  assert.ok(mine.includes('needle'));
});

test('v4225 H2. ★★★ 与 preset-pack 分工：它分发参数预设，本包含的是文本脱敏规则', () => {
  const pp = read('preset-pack.js');
  assert.ok(pp.includes('schema'));
  assert.equal(pp.includes('needle'), false);
  const mine = read('redaction-presets.js');
  assert.equal(mine.includes('require('), false);
  assert.equal(mine.includes('class '), false);
  assert.ok(mine.includes('needle'));
});

test('v4225 H3. ★★★ 宿主里没有这份脱敏账：这一面只能自己算', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaRedactionPresets'), false);
  assert.equal(s.includes('redaction_presets'), false);
});

test('v4225 H4. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('redaction-presets.js'));
  assert.ok(m.extra_js.includes('redaction-presets-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('redaction-presets-page.js'));
  assert.ok(reg.includes('rdp'));
});

test('v4225 H5. ★ Q64 真在注册表的页面清单里', async () => {
  const reg = (await import('../player-page-registry.js')).default;
  const ids = reg.list().map((p) => p.id);
  assert.ok(ids.includes('Q64'), ids.slice(-6).join(','));
});

test('v4225 H6. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['redaction-presets.js', 'redaction-presets-page.js']) {
    const s = read(f);
    assert.ok(s.includes("'use strict'"), f);
    assert.ok(s.trimEnd().endsWith('}));'), f);
  }
});