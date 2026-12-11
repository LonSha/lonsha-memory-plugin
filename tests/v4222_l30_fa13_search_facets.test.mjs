// tests/v4222_l30_fa13_search_facets.test.mjs - L30-FA13 搜索分面
// 内核 search-facets.js（取值桶 / 缺失桶 / 多值按行计一次 / 收窄留痕 / 自证 / 导出）
// 玩家面 search-facets-page.js（Q61：分面表、收窄每一步、导出 tsv、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../search-facets.js')).default;
globalThis.LonShaSearchFacets = K;
const PG = (await import('../search-facets-page.js')).default;
globalThis.LonShaSearchFacetsPage = PG;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const NL = String.fromCharCode(10);
const SEP = String.fromCharCode(1);
const clone = (x) => JSON.parse(JSON.stringify(x));
const id = (kind, value) => kind + SEP + (value === undefined ? '' : String(value));

const ROWS = [
  { id: 'a', tier: 'mandatory', tags: ['\u96e8', '\u591c'] },
  { id: 'b', tier: 'optional', tags: ['\u96e8'] },
  { id: 'c', tier: 'optional' },
  { id: 'd', tier: null, tags: [] },
  { id: 'e', tags: ['\u591c', '\u591c'] },
  { id: 'f', tier: '', tags: ['\u96e8', '\u591c', '\u96e8'] }
];
const FIELDS = ['tier', 'tags'];

const countOf = (r, field, bucket) => {
  const f = r.facets.filter((x) => x.field === field)[0];
  const v = f.values.filter((x) => x.id === bucket)[0];
  return v ? v.count : 0;
};

/* ============== A 内核面 ============== */
test('v4222 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数', () => {
  for (const k of ['plan', 'verify', 'stateLine', 'exportText', 'facetOf', 'narrowOf', 'idsOf', 'bucketId']) {
    assert.equal(typeof K[k], 'function', k);
  }
  for (const f of ['search-facets.js', 'search-facets-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
  }
});

test('v4222 A2. ★★ 纯函数：同一批行两次分面逐字相同', () => {
  assert.deepEqual(K.plan({ rows: ROWS, fields: FIELDS }), K.plan({ rows: ROWS, fields: FIELDS }));
});

test('v4222 A3. ★★★ 内核不持有写回通道，applied 恒 false', () => {
  const s = read('search-facets.js');
  assert.equal(s.includes('storage'), false);
  assert.equal(s.includes('write('), false);
  assert.equal(K.plan({ rows: ROWS, fields: FIELDS }).applied, false);
});

test('v4222 A4. ★★ 内核不用正则', () => {
  const s = read('search-facets.js');
  assert.equal(s.includes('RegExp'), false);
  assert.equal(s.includes('new Reg'), false);
});

/* ============== B 取值桶与三态 ============== */
test('v4222 B1. ★★★ 每种取值各成一桶，按条数降序（同数按 id 升序）', () => {
  const r = K.plan({ rows: ROWS, fields: ['tier'] });
  const vals = r.facets[0].values;
  assert.deepEqual(vals.map((v) => v.value + '|' + v.count), ['optional|2', '|1', '|1', 'mandatory|1']);
  assert.deepEqual(vals.map((v) => v.kind), ['string', 'null', 'string', 'string']);
});

test('v4222 B2. ★★★ null / 空串 / 0 / 缺字段 是四个不同的桶', () => {
  const rows = [{ id: 'a', v: null }, { id: 'b', v: '' }, { id: 'c', v: 0 }, { id: 'd' }];
  const r = K.plan({ rows, fields: ['v'] });
  const ids = r.facets[0].values.map((v) => v.id);
  assert.ok(ids.includes(id('null')), ids.join(' / '));
  assert.ok(ids.includes(id('string', '')), ids.join(' / '));
  assert.ok(ids.includes(id('number', 0)), ids.join(' / '));
  assert.equal(r.facets[0].missing, 1);
  assert.equal(r.facets[0].countedRows, 3);
});

test('v4222 B3. ★★★ 缺这个字段的行单独计数，不混进取值桶', () => {
  const r = K.plan({ rows: ROWS, fields: ['tier'] });
  const f = r.facets[0];
  assert.equal(f.missing, 1);
  assert.equal(f.countedRows, 5);
  assert.equal(f.missing + f.emptyArray + f.countedRows, r.rowCount);
});

test('v4222 B4. ★★★ 空数组与缺字段不同形（一个没给值，一个是给了空集）', () => {
  const rows = [{ id: 'a', t: [] }, { id: 'b' }];
  const f = K.plan({ rows, fields: ['t'] }).facets[0];
  assert.equal(f.emptyArray, 1);
  assert.equal(f.missing, 1);
  assert.equal(f.countedRows, 0);
});

test('v4222 B5. ★★ bucketId 对四种空态给出四个不同 id', () => {
  const ids = [K.bucketId(undefined), K.bucketId(null), K.bucketId(''), K.bucketId(0)];
  assert.equal(new Set(ids).size, 4, ids.join(' / '));
});

/* ============== C 多值 ============== */
test('v4222 C1. ★★★ 多值按行计一次：重复元素折叠，重复次数另报', () => {
  const f = K.plan({ rows: ROWS, fields: ['tags'] }).facets[0];
  assert.equal(f.multiRows, 2);
  assert.equal(f.dupInRow, 2);
  assert.equal(countOf(K.plan({ rows: ROWS, fields: ['tags'] }), 'tags', id('string', '\u96e8')), 3);
});

test('v4222 C2. ★★★ 多值字段桶和可以大于行数（页面必须说明，不许当成算错）', () => {
  const r = K.plan({ rows: ROWS, fields: ['tags'] });
  const f = r.facets[0];
  const sum = f.values.reduce((s, v) => s + v.count, 0);
  assert.ok(sum > f.countedRows, sum + ' <= ' + f.countedRows);
  assert.equal(K.verify(r, ROWS, ['tags']).ok, true);
});

test('v4222 C3. ★★ 单值字段桶和必须等于被计行数', () => {
  const r = K.plan({ rows: ROWS, fields: ['tier'] });
  const f = r.facets[0];
  const sum = f.values.reduce((s, v) => s + v.count, 0);
  assert.equal(sum, f.countedRows);
});

/* ============== D 收窄 ============== */
test('v4222 D1. ★★★ 选一个取值就收窄，并记 before/after', () => {
  const r = K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'optional') }] });
  assert.equal(r.face, 'narrowed');
  assert.equal(r.narrowed.matched, 2);
  assert.deepEqual(r.narrowed.trace, [{ field: 'tier', ids: [id('string', 'optional')], before: 6, after: 2 }]);
  assert.deepEqual(r.narrowed.ids, ['b', 'c']);
});

test('v4222 D2. ★★★ 多步收窄是逐条件与，后一步不比前一步多', () => {
  const r = K.plan({
    rows: ROWS, fields: FIELDS,
    select: [{ field: 'tier', id: id('string', 'optional') }, { field: 'tags', id: id('string', '\u96e8') }]
  });
  assert.equal(r.narrowed.matched, 1);
  assert.deepEqual(r.narrowed.trace.map((t) => t.before + '>' + t.after), ['6>2', '2>1']);
  assert.deepEqual(r.narrowed.ids, ['b']);
});

test('v4222 D3. ★★★ 收窄到 0 条：文案说「一条也不匹配」，不说「这批没有行」', () => {
  const r = K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'zzz') }] });
  assert.equal(r.face, 'narrowed');
  assert.equal(r.narrowed.matched, 0);
  assert.ok(r.why.includes('一条也不匹配'), r.why);
  assert.ok(r.why.includes('这批 6 行'), r.why);
});

test('v4222 D4. ★★ 缺字段的行不会被任何选择命中（不该被当成匹配）', () => {
  const r = K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('null') }] });
  assert.deepEqual(r.narrowed.ids, ['d']);
  const r2 = K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'mandatory') }] });
  assert.deepEqual(r2.narrowed.ids, ['a']);
  assert.equal(r2.narrowed.matched, 1);
});

test('v4222 D5. ★★ 没选任何取值 = open（全在），不是 narrowed', () => {
  const r = K.plan({ rows: ROWS, fields: FIELDS });
  assert.equal(r.face, 'open');
  assert.equal(r.narrowed.dropped, 0);
  assert.equal(r.narrowed.matched, 6);
});

/* ============== E 五档 face ============== */
test('v4222 E1. ★★★ 没给这批行 = absent（不是「一个取值都没有」）', () => {
  const r = K.plan({ fields: FIELDS });
  assert.equal(r.face, 'absent');
  assert.ok(r.why.includes('不是'), r.why);
});

test('v4222 E2. ★★★ 空批次 = empty，且文案与「全都不匹配」分开', () => {
  const r = K.plan({ rows: [], fields: FIELDS });
  assert.equal(r.face, 'empty');
  assert.ok(r.why.includes('不是'), r.why);
});

test('v4222 E3. ★★★ 没声明字段 = broken（先说要按什么分）', () => {
  const r = K.plan({ rows: ROWS });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('没声明'), r.why);
});

test('v4222 E4. ★★★ 同一字段声明两次 = broken 并点名', () => {
  const r = K.plan({ rows: ROWS, fields: ['tier', 'tier'] });
  assert.equal(r.face, 'broken');
  assert.ok(r.why.includes('tier'), r.why);
});

test('v4222 E5. ★★★ 选择面用了没声明的字段 = broken（不替玩家猜）', () => {
  const r = K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tags', id: 'x' }] });
  assert.equal(r.face, 'broken');
  assert.ok(r.selectBad.some((b) => b.includes('select-undeclared-field:tags')), JSON.stringify(r.selectBad));
});

test('v4222 E6. ★★ 选了字段却没给取值 = broken 并点名', () => {
  const r = K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier' }] });
  assert.equal(r.face, 'broken');
  assert.ok(r.selectBad.some((b) => b.includes('select-without-id')), JSON.stringify(r.selectBad));
});

/* ============== F 有界 ============== */
test('v4222 F1. ★★★ 每字段取值桶有上限，余下报 moreValues', () => {
  const many = [];
  for (let i = 0; i < 40; i++) many.push({ id: 'r' + i, t: 't' + i });
  const f = K.plan({ rows: many, fields: ['t'], maxValues: 5 }).facets[0];
  assert.equal(f.valueCount, 40);
  assert.equal(f.values.length, 5);
  assert.equal(f.moreValues, 35);
});

test('v4222 F2. ★★★ 截断的结果自证仍要过', () => {
  const many = [];
  for (let i = 0; i < 40; i++) many.push({ id: 'r' + i, t: 't' + i });
  const r = K.plan({ rows: many, fields: ['t'], maxValues: 5 });
  assert.deepEqual(K.verify(r, many, ['t']).problems, []);
});

test('v4222 F3. ★★ 命中 id 样本有上限，超了要标 idsTruncated', () => {
  const many = [];
  for (let i = 0; i < 260; i++) many.push({ id: 'r' + i, t: 'x' });
  const r = K.plan({ rows: many, fields: ['t'], select: [{ field: 't', id: id('string', 'x') }] });
  assert.equal(r.narrowed.matched, 260);
  assert.equal(r.narrowed.ids.length, 200);
  assert.equal(r.narrowed.idsTruncated, true);
});

/* ============== G 自证 ============== */
test('v4222 G1. ★★★ 真结果上自证必过（各档 face 都试一遍）', () => {
  const cases = [
    K.plan({ rows: ROWS, fields: FIELDS }),
    K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'optional') }] }),
    K.plan({ rows: [], fields: FIELDS }),
    K.plan({ rows: ROWS, fields: ['tier', 'tier'] }),
    K.plan({ fields: FIELDS })
  ];
  for (const r of cases) {
    assert.equal(K.verify(r).ok, true, r.face + ':' + JSON.stringify(K.verify(r).problems));
  }
});

test('v4222 G2. ★★★ 给了原始行 = recomputed；只给结果 = internal（并明说验不了内容）', () => {
  const r = K.plan({ rows: ROWS, fields: FIELDS });
  assert.equal(K.verify(r, ROWS, FIELDS).mode, 'recomputed');
  assert.equal(K.verify(r).mode, 'internal');
});

test('v4222 G3. ★★★ 把缺字段数改成 0：点名 facet-coverage-drift', () => {
  const r = clone(K.plan({ rows: ROWS, fields: ['tier'] }));
  r.facets[0].missing = 0;
  assert.ok(K.verify(r).problems.some((p) => p.startsWith('facet-coverage-drift')), JSON.stringify(K.verify(r).problems));
});

test('v4222 G4. ★★★ 把命中数改大：点名 matched-drift 与 narrowed-conservation-drift', () => {
  const r = clone(K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'optional') }] }));
  r.narrowed.matched = 5;
  const p = K.verify(r).problems;
  assert.ok(p.includes('matched-drift'), JSON.stringify(p));
  assert.ok(p.includes('narrowed-conservation-drift'), JSON.stringify(p));
});

test('v4222 G5. ★★★ 把 open 说成有选择：点名 face-open-with-selection', () => {
  const r = clone(K.plan({ rows: ROWS, fields: FIELDS }));
  r.select = [{ field: 'tier', ids: [id('string', 'optional')] }];
  assert.ok(K.verify(r).problems.includes('face-open-with-selection'), JSON.stringify(K.verify(r).problems));
});

test('v4222 G6. ★★★ 收窄步骤里 after 涨了：点名 step-grew', () => {
  const r = clone(K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'optional') }] }));
  r.narrowed.trace[0].after = 9;
  assert.ok(K.verify(r).problems.some((p) => p.startsWith('step-grew')), JSON.stringify(K.verify(r).problems));
});

test('v4222 G7. ★★★ 有选择却没留痕：点名 selection-without-trace', () => {
  const r = clone(K.plan({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'optional') }] }));
  r.narrowed.trace = [];
  assert.ok(K.verify(r).problems.includes('selection-without-trace'), JSON.stringify(K.verify(r).problems));
});

test('v4222 G8. ★★★ 改 applied 为 true：点名 applied-not-false', () => {
  const r = clone(K.plan({ rows: ROWS, fields: FIELDS }));
  r.applied = true;
  assert.ok(K.verify(r).problems.includes('applied-not-false'));
});

test('v4222 G9. ★★★ 单值字段桶和被改小：点名 facet-sum-drift', () => {
  const r = clone(K.plan({ rows: ROWS, fields: ['tier'] }));
  r.facets[0].values[0].count = 1;
  assert.ok(K.verify(r).problems.some((p) => p.startsWith('facet-sum-drift')), JSON.stringify(K.verify(r).problems));
});

test('v4222 G10. ★★ 取值桶超过上限：点名 facet-cap-drift', () => {
  const many = [];
  for (let i = 0; i < 20; i++) many.push({ id: 'r' + i, t: 't' + i });
  const r = clone(K.plan({ rows: many, fields: ['t'], maxValues: 5 }));
  r.facets[0].values = r.facets[0].values.concat([{ id: id('string', 'zz'), kind: 'string', value: 'zz', count: 1 }]);
  assert.ok(K.verify(r).problems.some((p) => p.startsWith('facet-cap-drift')), JSON.stringify(K.verify(r).problems));
});

/* ============== H 玩家面 Q61 ============== */
test('v4222 H1. ★★★ 内核缺席：页报 absent（不是「一个取值都没有」）', () => {
  const bak = globalThis.LonShaSearchFacets;
  delete globalThis.LonShaSearchFacets;
  try {
    const page = PG.PAGES.Q61.read({ plugin: {}, kit: kit, rows: ROWS, fields: FIELDS });
    assert.equal(page.face, 'absent');
    assert.ok(String(page.text).includes('不是'), String(page.text));
  } finally {
    globalThis.LonShaSearchFacets = bak;
  }
});

test('v4222 H2. ★★★ 没给这批行：页说「分不了面」，不冒充「没有取值」', () => {
  const page = PG.PAGES.Q61.read({ plugin: {}, kit: kit, fields: FIELDS });
  const s = JSON.stringify(page);
  assert.ok(s.includes('分不了面'), s.slice(0, 500));
  assert.ok(s.includes('没给'), s.slice(0, 500));
});

test('v4222 H3. ★★★ KPI 是真读数（与内核同一组数）', () => {
  const page = PG.PAGES.Q61.read({ plugin: {}, kit: kit, rows: ROWS, fields: FIELDS });
  const r = K.plan({ rows: ROWS, fields: FIELDS });
  const m = {};
  for (const k of page.kpis) m[k.label] = k.value;
  assert.equal(m['这批'], String(r.rowCount));
  assert.equal(m['字段'], String(r.fields.length));
  assert.equal(m['取值'], String(r.totalValues));
  assert.equal(m['命中'], String(r.narrowed.matched));
  assert.equal(m['收窄步数'], '0');
  assert.equal(m['自证'], '通过');
});

test('v4222 H4. ★★★ 分面表每个取值一行，空取值写成「（空）」而不是空白', () => {
  const v = PG.buildView({ rows: ROWS, fields: ['tier'] });
  const rows = PG.facetSection(v).rows;
  assert.equal(rows.length, 4);
  assert.ok(rows.some((x) => x.value === '（空）'), rows.map((x) => x.value).join(','));
});

test('v4222 H5. ★★★ 分面读数写清缺失 / 空数组 / 多值 / 行内重复', () => {
  const v = PG.buildView({ rows: ROWS, fields: FIELDS });
  const t = PG.facetSection(v).text;
  assert.ok(t.includes('缺这个字段'), t);
  assert.ok(t.includes('空数组'), t);
  assert.ok(t.includes('多值'), t);
  assert.ok(t.includes('行内重复'), t);
});

test('v4222 H6. ★★★ 收窄表逐步留痕；收窄到 0 条时文案说「一条也不匹配」', () => {
  const v = PG.buildView({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'optional') }] });
  const s = PG.narrowSection(v);
  assert.equal(s.rows.length, 1);
  assert.equal(s.rows[0].before, '6');
  assert.equal(s.rows[0].after, '2');
  const z = PG.narrowSection(PG.buildView({ rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'zzz') }] }));
  assert.ok(z.text.includes('一条也不匹配'), z.text);
});

test('v4222 H7. ★★★ 动作 facets：计数是真读数、自证是 recomputed', async () => {
  const r = await PG.PAGES.Q61.run({}, 'facets', { rows: ROWS, fields: FIELDS });
  assert.equal(r.face, 'open');
  assert.equal(r.rows, 6);
  assert.equal(r.fields, 2);
  assert.equal(r.matched, 6);
  assert.equal(r.verified, true);
  assert.equal(r.mode, 'recomputed');
});

test('v4222 H8. ★★★ 动作 narrow：命中数跟着选择走', async () => {
  const r = await PG.PAGES.Q61.run({}, 'narrow', { rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'optional') }] });
  assert.equal(r.reason, 'narrowed');
  assert.equal(r.matched, 2);
  assert.equal(r.steps, 1);
});

test('v4222 H9. ★★★ 动作 clear：清掉选择回全量（不是清空数据）', async () => {
  const r = await PG.PAGES.Q61.run({}, 'clear', { rows: ROWS, fields: ['tier'], select: [{ field: 'tier', id: id('string', 'optional') }] });
  assert.equal(r.reason, 'cleared');
  assert.equal(r.face, 'open');
  assert.equal(r.rows, 6);
});

test('v4222 H10. ★★★ 动作 export-tsv：表头齐、缺字段桶也写出来', async () => {
  const r = await PG.PAGES.Q61.run({}, 'export-tsv', { rows: ROWS, fields: ['tier'] });
  assert.equal(r.ok, true);
  const lines = r.text.split(NL);
  assert.equal(lines[0], ['field', 'bucket', 'kind', 'value', 'count'].join('\t'));
  assert.ok(lines.some((l) => l.startsWith('tier\tmissing\tmissing\t'), r.text));
  assert.ok(lines.some((l) => l.includes('optional')), r.text);
});

test('v4222 H11. ★★★ 落盘：真写了才叫 persisted，回执不含记忆正文', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const r = await PG.PAGES.Q61.run(fakePlugin, 'save-receipt', { rows: ROWS, fields: FIELDS });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.persisted, true, JSON.stringify(r));
  assert.equal(r.receipt.face, 'open');
  assert.equal(r.receipt.rows, '6');
  assert.equal(r.receipt.fields, '2');
  assert.equal(JSON.stringify(r.receipt).includes('mandatory'), false);
});

test('v4222 H12. ★★ 没有写入口：如实报 store-absent', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { face: 'open' });
    assert.equal(w.reason, 'store-absent');
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4222 H13. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q61.run(null, 'nope', {});
  assert.equal(r.reason, 'unknown-action');
});

test('v4222 H14. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'));
  assert.equal(s.rows.length, 0);
});

test('v4222 H15. ★★ 页面不出绝对路径、不出 object Object', () => {
  const page = JSON.stringify(PG.PAGES.Q61.read({ plugin: {}, kit: kit, rows: ROWS, fields: FIELDS }));
  const abs = String.fromCharCode(47) + 'home' + String.fromCharCode(47);
  assert.equal(page.includes(abs), false);
  assert.equal(page.includes('object Object'), false);
});

test('v4222 H16. ★★★ 页也能从 current.rows / current.fields 取这批', () => {
  const v = PG.buildView({ current: { rows: ROWS, fields: FIELDS } });
  assert.equal(v.face, 'open');
  assert.equal(v.result.rowCount, 6);
});

/* ============== I 仓内证据与登记 ============== */
test('v4222 I1. ★★★ 与 evidence-query 分工：它筛出哪些条命中，本包算每个取值各多少条', () => {
  const eq = read('evidence-query.js');
  assert.ok(eq.length > 0);
  assert.equal(eq.includes('LonShaSearchFacets'), false);
  const mine = read('search-facets.js');
  assert.ok(mine.includes('valueCount'));
  assert.equal(mine.includes('LonShaEvidenceQuery'), false);
  assert.equal(mine.includes('require('), false);
});

test('v4222 I2. ★★★ 宿主里没有这份分面：这一面只能自己算', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaSearchFacets'), false);
  assert.equal(s.includes('search_facets'), false);
});

test('v4222 I3. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('search-facets.js'));
  assert.ok(m.extra_js.includes('search-facets-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('search-facets-page.js'));
  assert.ok(reg.includes('sfa'));
});

test('v4222 I4. ★ Q61 真在注册表的页面清单里', async () => {
  const reg = (await import('../player-page-registry.js')).default;
  const ids = reg.list().map((p) => p.id);
  assert.ok(ids.includes('Q61'), ids.slice(-6).join(','));
});

test('v4222 I5. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['search-facets.js', 'search-facets-page.js']) {
    const s = read(f);
    assert.ok(s.includes(String.fromCharCode(39) + 'use strict' + String.fromCharCode(39)), f);
    assert.ok(s.trim().endsWith('}));'), f);
  }
});