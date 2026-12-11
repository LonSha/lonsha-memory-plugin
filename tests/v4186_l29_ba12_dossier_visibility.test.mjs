// tests/v4186_l29_ba12_dossier_visibility.test.mjs - L29-BA12 深度档案可见性（六件成对）
// 1) 列规格（真读数 + 下界 + 计划差额）；2) 搜索（命中/空态/非法范围/大小写/过滤）；
// 3) 空列标记（填充率 + 只填身份列的行点名）；4) 编辑入口（补丁预演/身份列不可改名/丢弃/截断）；
// 5) 导出（条数/无内部路径/泄漏检出）；6) 窄屏布局（内核三档 + 缺宽度不猜）。
// 另测 absent 三形态、落盘、失败自证、四态接线。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';
const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}
const KERNEL = [
    ['dossier-schema.js', 'LonShaDossierSchema'],
    ['dossier-store.js', 'LonShaDossierStore'],
    ['player-ui-a11y.js', 'LonShaPlayerUiA11y'],
    ['player-page-kit.js', 'LonShaPlayerPageKit'],
    ['player-faces-store.js', 'LonShaPlayerFacesStore']
];
function load(withA11y) {
    const files = KERNEL.filter((f) => withA11y !== false || f[0] !== 'player-ui-a11y.js');
    files.push(['dossier-visibility-page.js', 'LonShaDossierVisibilityPage']);
    const win = makeWin(files);
    return { win, C: win.LonShaDossierSchema, T: win.LonShaDossierStore, kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore, page: win.LonShaDossierVisibilityPage };
}
function plugin(src, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.engine = { dossier: src };
    return p;
}
/** 建一份有真内容的档案：阿绣（填 3 列）+ 只填名字的「路人」+ 一个地点。 */
function seed(C, T) {
    const st = T.createState();
    T.upsert(st, 'character', { name: '阿绣', gender_age: '女/23', identity: '城南药铺学徒', appearance: '左眉有疤，青布衫', aliases: '绣娘' }, { floor: 3 });
    T.upsert(st, 'character', { name: '路人甲' }, { floor: 4 });
    T.upsert(st, 'location', { name: '药铺', ambience: '城南临河，门板掉了半块' }, { floor: 3 });
    return st;
}
function view(C, T, extra) {
    const st = seed(C, T);
    return load().page.buildView(plugin(Object.assign({ schema: C, store: T, state: st }, extra || {})));
}

test('BA12-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q12.plan, 'L29-BA12');
    assert.equal(page.PAGES.Q12.engine.global, 'LonShaDossierVisibilityPage');
    assert.equal(page.PAGES.Q12.engine.file, 'dossier-visibility-page.js');
});

test('BA12-2 无源/无内核/无状态三种缺席各点名', () => {
    const { page, C, T } = load();
    assert.equal(page.buildView(null).reason, 'source-absent');
    const bare = makeWin([
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore'],
        ['dossier-visibility-page.js', 'LonShaDossierVisibilityPage']
    ]);
    assert.equal(bare.LonShaDossierVisibilityPage.buildView(plugin({ state: { rows: {}, aliases: {}, history: [], stats: {} } })).reason, 'kernel-absent');
    assert.equal(page.buildView(plugin({ schema: C, store: T })).reason, 'state-absent');
    assert.match(page.buildView(plugin({ schema: C, store: T })).text, /0 条与「没加载」不能同形/);
});

test('BA12-3 列规格读真数：80 列 / 6 类 / 计划差 +23', () => {
    const v = view(load().C, load().T);
    assert.equal(v.sections.spec.face, 'ok');
    assert.equal(v.summary.kinds, 6);
    assert.equal(v.summary.columns, 80);
    assert.equal(v.summary.planned, 57);
    assert.equal(v.summary.gap, 23);
    assert.equal(v.sections.spec.rows.length, 6);
    assert.equal(v.sections.spec.rows.filter((r) => r.state !== '有列').length, 0);
    assert.match(v.sections.spec.note, /计划口径写 57 列，实际 80 列/);
});

test('BA12-4 某类一列都没有必须判 error 并点名', () => {
    const { page, C } = load();
    const stub = {
        KINDS: C.KINDS, MIN_KINDS: C.MIN_KINDS, MIN_COLUMNS: C.MIN_COLUMNS,
        census: () => ({ version: 2, kinds: 6, columns: 80, perKind: {} }),
        columns: (k) => (k === 'item' ? [] : C.columns(k)),
        idField: (k) => C.idField(k),
        kindOf: (k) => C.kindOf(k),
        validate: C.validate, normalize: C.normalize
    };
    const v = page.buildView(plugin({ schema: stub, store: load().T, state: load().T.createState() }));
    assert.equal(v.sections.spec.face, 'error');
    assert.match(v.sections.spec.text, /这些类一列都没有：物品/);
});

test('BA12-5 列数低于下界必须判 error', () => {
    const { page, C, T } = load();
    const stub = {
        KINDS: C.KINDS, MIN_KINDS: C.MIN_KINDS, MIN_COLUMNS: 80,
        census: () => ({ version: 2, kinds: 6, columns: 79, perKind: {} }),
        columns: (k) => C.columns(k), idField: (k) => C.idField(k), kindOf: (k) => C.kindOf(k),
        validate: C.validate, normalize: C.normalize
    };
    const v = page.buildView(plugin({ schema: stub, store: T, state: T.createState() }));
    assert.equal(v.sections.spec.face, 'error');
    assert.match(v.sections.spec.text, /列数低于下界：80 > 79/);
});

test('BA12-6 搜索命中给出类/条目/命中列/片段', () => {
    const v = view(load().C, load().T, { query: { q: '左眉' } });
    assert.equal(v.sections.search.face, 'ok');
    assert.equal(v.sections.search.hits.length, 1);
    const h = v.sections.search.hits[0];
    assert.equal(h.kind, '人物');
    assert.equal(h.id, '阿绣');
    assert.equal(h.columns, '外貌衣着');
    assert.match(h.text, /左眉有疤/);
    assert.equal(v.summary.hits, 1);
});

test('BA12-7 搜索没给关键词判 absent，不许冒充搜过', () => {
    const v = view(load().C, load().T, { query: { q: '  ' } });
    assert.equal(v.sections.search.face, 'absent');
    assert.match(v.sections.search.text, /不冒充「搜过了」/);
    assert.equal(v.summary.hits, 0);
});

test('BA12-8 搜索范围不是六类之一必须点名', () => {
    const v = view(load().C, load().T, { query: { q: '阿绣', kind: 'people' } });
    assert.equal(v.sections.search.face, 'error');
    assert.match(v.sections.search.text, /搜索范围不是六类之一：people/);
});

test('BA12-9 零命中是空态且说得清「不是没搜」', () => {
    const v = view(load().C, load().T, { query: { q: '不存在的东西' } });
    assert.equal(v.sections.search.face, 'empty');
    assert.match(v.sections.search.text, /一条都没命中（扫了 3 条）：档案里确实没有，不是没搜/);
});

test('BA12-10 搜索大小写不敏感且能按类过滤', () => {
    const { C, T } = load();
    const st = T.createState();
    T.upsert(st, 'character', { name: 'Iris', speech_style: 'Call me IRIS' }, { floor: 1 });
    T.upsert(st, 'location', { name: 'iris tower', ambience: '塔顶有钟' }, { floor: 2 });
    const hitAll = load().page.buildView(plugin({ schema: C, store: T, state: st, query: { q: 'iris' } }));
    assert.equal(hitAll.sections.search.hits.length, 2);
    const hitOne = load().page.buildView(plugin({ schema: C, store: T, state: st, query: { q: 'iris', kind: 'location' } }));
    assert.equal(hitOne.sections.search.hits.length, 1);
    assert.equal(hitOne.sections.search.hits[0].kind, '地点');
});

test('BA12-11 只填身份列的行必须点名（空列标记）', () => {
    const v = view(load().C, load().T);
    assert.equal(v.sections.empties.face, 'partial');
    assert.deepEqual(v.sections.empties.hollow, ['人物:路人甲']);
    assert.equal(v.sections.empties.face, 'partial');
    assert.match(v.sections.empties.text, /除身份列外一个字都没填/);
    assert.ok(v.summary.blockers.indexOf('hollow:1') >= 0);
});

test('BA12-12 填充率按真读数算，空档案判 empty', () => {
    const { C, T } = load();
    const one = T.createState();
    T.upsert(one, 'character', { name: '阿绣', gender_age: '女/23' }, { floor: 1 });
    const v1 = load().page.buildView(plugin({ schema: C, store: T, state: one }));
    const row = v1.sections.empties.rows.filter((r) => r.kind === '人物')[0];
    assert.equal(row.rows, 1);
    assert.equal(row.emptyCells, row.columns - 1);
    assert.equal(row.fillRate, Math.round(100 / row.columns));
    const empty = load().page.buildView(plugin({ schema: C, store: T, state: T.createState() }));
    assert.equal(empty.sections.empties.face, 'empty');
    assert.match(empty.sections.empties.text, /档案里一行都没有/);
    assert.equal(empty.sections.export.face, 'empty');
});

test('BA12-13 编辑入口：改一列给出 before/after 与变更项', () => {
    const v = view(load().C, load().T, { edit: { kind: 'character', id: '阿绣', patch: { identity: '药铺掌柜' } } });
    assert.equal(v.sections.edit.face, 'ok');
    assert.deepEqual(v.sections.edit.plan.changed, ['identity']);
    const row = v.sections.edit.rows[0];
    assert.equal(row.before, '城南药铺学徒');
    assert.equal(row.after, '药铺掌柜');
    assert.equal(row.state, '变更');
});

test('BA12-14 身份列不可改名（走别名归并，不走改名）', () => {
    const v = view(load().C, load().T, { edit: { kind: 'character', id: '阿绣', patch: { name: '绣娘' } } });
    assert.equal(v.sections.edit.face, 'error');
    assert.match(v.sections.edit.text, /身份列不可改名/);
    assert.equal(v.sections.edit.plan.reason, 'id-rename-rejected');
});

test('BA12-15 编辑入口：未知列被丢弃并点名', () => {
    const v = view(load().C, load().T, { edit: { kind: 'character', id: '阿绣', patch: { 乱入列: 'x' } } });
    assert.equal(v.sections.edit.plan.dropped.length, 1);
    assert.match(v.sections.edit.text, /这些列不在规格里，已被丢弃：乱入列/);
    assert.equal(v.sections.edit.face, 'empty');
});

test('BA12-16 编辑入口：超长列按上限截断', () => {
    const { C } = load();
    const long = 'a'.repeat(500);
    const v = view(C, load().T, { edit: { kind: 'character', id: '阿绣', patch: { appearance: long } } });
    assert.equal(v.sections.edit.plan.clipped.length, 1);
    assert.match(v.sections.edit.text, /超长列按上限截断/);
    assert.equal(v.sections.edit.rows[0].after.length, 120);
});

test('BA12-17 编辑入口：行不存在与非法类各点名', () => {
    const v1 = view(load().C, load().T, { edit: { kind: 'character', id: '没有这个人', patch: { identity: 'x' } } });
    assert.equal(v1.sections.edit.face, 'error');
    assert.match(v1.sections.edit.text, /要改的这一行在档案里不存在/);
    const v2 = view(load().C, load().T, { edit: { kind: 'ghost', id: '阿绣', patch: { identity: 'x' } } });
    assert.match(v2.sections.edit.text, /编辑入口指向的类不存在/);
    const v3 = view(load().C, load().T, {});
    assert.equal(v3.sections.edit.face, 'absent');
    assert.match(v3.sections.edit.text, /不冒充「能改这一处」/);
});

test('BA12-18 导出条数等于行数且无内部路径', () => {
    const v = view(load().C, load().T);
    const ex = v.sections.export.export;
    assert.equal(v.sections.export.face, 'ok');
    assert.equal(ex.entries, 3);
    assert.equal(ex.rendered + ex.blank, 3);
    assert.equal(ex.leak, false);
    assert.equal(ex.text.indexOf('[object'), -1);
    assert.equal(ex.text.indexOf('engine.'), -1);
    assert.match(ex.text, /阿绣/);
    assert.match(ex.text, /规格 v2/);
});

test('BA12-19 导出出现内部路径必须判 error', () => {
    const { page, C, T } = load();
    const st = T.createState();
    T.upsert(st, 'character', { name: '甲', ability: 'engine.recall 的内部名' }, { floor: 1 });
    const v = page.buildView(plugin({ schema: C, store: T, state: st }));
    assert.equal(v.sections.export.export.leak, true);
    assert.equal(v.sections.export.face, 'error');
    assert.match(v.sections.export.text, /这不给玩家看/);
});

test('BA12-20 窄屏读内核三档：375 判窄屏卡片 + 44px', () => {
    const v = view(load().C, load().T, { width: 375 });
    assert.equal(v.sections.layout.face, 'ok');
    assert.equal(v.summary.tier, 'narrow');
    assert.equal(v.summary.tableMode, 'cards');
    assert.equal(v.summary.minTapPx, 44);
    assert.equal(v.sections.layout.layout.byKernel, true);
    const wide = view(load().C, load().T, { width: 1200 });
    assert.equal(wide.summary.tier, 'wide');
    assert.ok(wide.sections.layout.rows[0].headCount >= 1);
    assert.match(wide.sections.layout.rows[0].head, /姓名/);
    assert.equal(wide.sections.layout.rows[0].headCount, 3);
});

test('BA12-21 不给宽度不猜版面；没 a11y 内核时判 partial 并说明', () => {
    const v = view(load().C, load().T, {});
    assert.equal(v.sections.layout.face, 'absent');
    assert.match(v.sections.layout.text, /没拿到视口宽度/);
    const noKernel = load(false);
    const st = seed(noKernel.C, noKernel.T);
    const v2 = noKernel.page.buildView(plugin({ schema: noKernel.C, store: noKernel.T, state: st, width: 375 }));
    assert.equal(v2.sections.layout.face, 'partial');
    assert.match(v2.sections.layout.text, /不是内核口径/);
});

test('BA12-22 落盘可见性读数', async () => {
    const { page, C, T, store } = load();
    const p = plugin({ schema: C, store: T, state: seed(C, T), width: 375, query: { q: '左眉' } });
    const r = await page.PAGES.Q12.run(p, 'save-report');
    assert.equal(r.ok, true);
    const rec = store.read(p, 'Q12');
    assert.equal(rec.report.columns, 80);
    assert.equal(rec.report.gap, 23);
    assert.equal(rec.report.rows, 3);
    assert.equal(rec.report.hollow, 1);
    assert.equal(rec.report.tier, 'narrow');
    assert.equal(rec.report.hits, 1);
});

test('BA12-23 落盘导出摘要带条数与首段文本', async () => {
    const { page, C, T, store } = load();
    const p = plugin({ schema: C, store: T, state: seed(C, T) });
    const r = await page.PAGES.Q12.run(p, 'save-export');
    assert.equal(r.ok, true);
    assert.equal(r.entries, 3);
    assert.equal(r.leak, false);
    const rec = store.read(p, 'Q12');
    assert.equal(rec.exportDigest.entries, 3);
    assert.match(rec.exportDigest.head, /深度档案导出/);
});

test('BA12-24 失败自证与未知动作', async () => {
    const { page, C, T } = load();
    const bad = plugin({ schema: C, store: T, state: seed(C, T) }, { storage: { save() { return false; } } });
    const r = await page.PAGES.Q12.run(bad, 'save-report');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal((await page.PAGES.Q12.run(plugin({ schema: C, store: T, state: seed(C, T) }), 'nope')).reason, 'unknown-action');
    assert.equal((await page.PAGES.Q12.run(plugin({}), 'save-report')).reason, 'view-not-ok');
});

test('BA12-25 页面模型走 kit.page 且判据无问题 + 接线', () => {
    const { page, C, T, kit } = load();
    const model = page.PAGES.Q12.read({ kit, plugin: plugin({ schema: C, store: T, state: seed(C, T), width: 375, query: { q: '左眉' } }) });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    const m = page.PAGES.Q12.read({ kit, plugin: null });
    assert.equal(m.face, 'absent');
    const reg = read('player-page-registry.js');
    assert.match(reg, /global: 'LonShaDossierVisibilityPage', file: 'dossier-visibility-page\.js'/);
    assert.match(reg, /'gov', 'dos'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('dossier-visibility-page.js') >= 0, 'dossier-visibility-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});
