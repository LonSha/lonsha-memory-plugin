// tests/v4202_l30_ca11_module_registry.test.mjs - L30-CA11 模块加载归因（玩家面）
// 1) 六态分布；2) 逐模块归因（broken 带 error / stub 点名缺方法）；
// 3) 一行读数原样透传；4) orderCheck 三态分开；5) 空依赖表 = 无人守；6) 落盘。
// 纪律：六态判定与顺序判定全部走 module-registry.js，页面不另写一份。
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
        if (!win[globalName] && mod.exports && mod.exports[globalName]) win[globalName] = mod.exports[globalName];
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}
function load(withReg = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withReg) files.push(['module-registry.js', 'LonShaModuleRegistry']);
    files.push(['module-registry-page.js', 'LonShaModuleRegistryPage']);
    return makeWin(files);
}
const view = (win, env) => win.LonShaModuleRegistryPage.buildView(env);
const extraJs = () => JSON.parse(read('manifest.json')).extra_js;

/* ---------------- A 六态分布 ---------------- */
test('A1: 六态分开数——「未体检」不进缺席数', () => {
    const win = load();
    const v = view(win, {
        plugin: {},
        entries: [
            { attempted: true, file: 'a.js', value: { x() {} } },
            { attempted: true, file: 'b.js', value: null },
            { attempted: false, file: 'c.js' },
            { attempted: false, file: 'd.js' }
        ]
    });
    assert.equal(v.face, 'ok');
    const c = v.sections.readings.counts;
    assert.equal(c.ok, 1);
    assert.equal(c.absent, 1);
    assert.equal(c['not-attempted'], 2);
    assert.equal(v.sections.readings.attempted, '2');
    assert.equal(v.sections.readings.notAttempted, '2');
    assert.match(v.sections.readings.text, /尚未尝试 2 个/);
});
test('A2: broken 带 error 原文（不压成「取不到」）', () => {
    const win = load();
    const v = view(win, { plugin: {}, entries: [{ attempted: true, file: 'bad.js', error: new Error('SyntaxError: boom') }] });
    const row = v.sections.readings.rows[0];
    assert.equal(row.kind, 'broken');
    assert.match(row.why, /SyntaxError: boom/);
    assert.ok(v.warnings.some((w) => /加载抛异常/.test(w)));
});
test('A3: stub 点名缺哪些方法', () => {
    const win = load();
    const v = view(win, { plugin: {}, entries: [{ attempted: true, file: 'half.js', value: { a() {} }, needMethods: ['a', 'b'] }] });
    const row = v.sections.readings.rows[0];
    assert.equal(row.kind, 'stub');
    assert.match(row.why, /缺：b/);
});
test('A4: 登记表缺席 -> absent + 不报「0 个模块有问题」', () => {
    const win = load(false);
    const v = view(win, { plugin: {}, entries: [{ attempted: true, file: 'a.js', value: {} }] });
    assert.equal(v.face, 'absent');
    assert.equal(v.sections.readings.why, 'module-absent');
    assert.match(v.sections.readings.text, /不\*\*报「0 个模块有问题」/);
});
test('A5: 没交 entries -> empty + 「不是全部可用」', () => {
    const win = load();
    const v = view(win, { plugin: {}, entries: [] });
    assert.equal(v.sections.readings.state, 'empty');
    assert.equal(v.face, 'empty');
    assert.match(v.sections.readings.text, /不是「全部可用」/);
});

/* ---------------- B 一行读数 ---------------- */
test('B1: line() 原样透传，并点名缺席', () => {
    const win = load();
    const entries = [
        { attempted: true, file: 'a.js', value: {} },
        { attempted: true, file: 'b.js', value: null }
    ];
    const v = view(win, { plugin: {}, entries });
    assert.equal(v.sections.line.state, 'ok');
    assert.match(v.sections.line.raw, /模块加载 1\/2/);
    assert.match(v.sections.line.raw, /b\.js\(absent\)/);
    assert.match(v.sections.line.text, /原样，未改写/);
});
test('B2: 没有读数时不自编一句（内核会说「尚无读数」）', () => {
    const win = load();
    const v = view(win, { plugin: {}, entries: [] });
    assert.equal(v.sections.line.state, 'empty');
    assert.match(v.sections.line.text, /本页不替它编一句/);
});

/* ---------------- C 顺序校验 ---------------- */
test('C1: 真 manifest 清单 + 真依赖表 -> 顺序正确对数 > 0', () => {
    const win = load();
    const list = extraJs();
    const deps = { 'commitment-ledger.js': ['ledger-entity.js'], 'seed-ledger.js': ['ledger-entity.js'], 'secret-ledger.js': ['ledger-entity.js'] };
    const v = view(win, { plugin: {}, entries: [{ attempted: true, file: 'x.js', value: {} }], list, deps });
    assert.equal(v.sections.order.state, 'ok');
    assert.equal(v.sections.order.after, '0');
    assert.equal(v.sections.order.missing, '0');
    assert.ok(Number(v.sections.order.before) >= 3);
    assert.equal(v.sections.order.declared, '3');
});
test('C2: 倒挂点名（依赖被挪到使用方之后）', () => {
    const win = load();
    const list = ['commitment-ledger.js', 'ledger-entity.js'];
    const v = view(win, { plugin: {}, entries: [{ attempted: true, file: 'x.js', value: {} }], list, deps: { 'commitment-ledger.js': ['ledger-entity.js'] } });
    assert.equal(v.sections.order.state, 'error');
    assert.equal(v.sections.order.after, '1');
    const row = v.sections.order.rows.find((r) => /倒挂/.test(r.verdict));
    assert.match(row.detail, /整体不执行/);
    assert.equal(v.face, 'error');
});
test('C3: 缺依赖与未知使用方与倒挂分开计数', () => {
    const win = load();
    const v = view(win, {
        plugin: {}, entries: [{ attempted: true, file: 'x.js', value: {} }],
        list: ['b.js', 'a.js'],
        deps: { 'a.js': ['ghost.js'], 'nope.js': ['a.js'] }
    });
    assert.equal(v.sections.order.missing, '1');
    assert.equal(v.sections.order.unknown, '1');
    assert.equal(v.sections.order.after, '0');
    const verdicts = v.sections.order.rows.map((r) => r.verdict);
    assert.ok(verdicts.some((x) => /缺依赖/.test(x)));
    assert.ok(verdicts.some((x) => /未知使用方/.test(x)));
});
test('C4: 空依赖表 -> empty + 「顺序无人守」（不是「顺序正确」）', () => {
    const win = load();
    const v = view(win, { plugin: {}, entries: [{ attempted: true, file: 'x.js', value: {} }], list: extraJs(), deps: {} });
    assert.equal(v.sections.order.state, 'empty');
    assert.equal(v.sections.order.wentOk, true, '内核此时确实返回 ok —— 所以更要分开说');
    assert.match(v.sections.order.text, /无人守/);
    assert.match(v.sections.order.text, /不是「验证过」，是「没声明」/);
    assert.ok(v.warnings.some((w) => /依赖表为空/.test(w)));
    assert.equal(v.face, 'ok', '空依赖表不算 error，但要被点名');
});
test('C5: 没交清单 / 没交依赖表 -> 各自 absent，都不当成「没问题」', () => {
    const win = load();
    const a = view(win, { plugin: {}, entries: [{ attempted: true, file: 'x.js', value: {} }], list: [], deps: {} });
    assert.equal(a.sections.order.why, 'list-not-supplied');
    assert.match(a.sections.order.text, /不是「顺序没问题」/);
    const b = view(win, { plugin: {}, entries: [{ attempted: true, file: 'x.js', value: {} }], list: ['a.js'] });
    assert.equal(b.sections.order.why, 'deps-not-supplied');
    assert.match(b.sections.order.text, /依赖没声明 ≠ 依赖都满足/);
});

/* ---------------- D 动作与落盘 ---------------- */
test('D1: save-snapshot 落盘 Q47（含未体检与倒挂数）', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const list = extraJs();
    const r = await win.LonShaModuleRegistryPage.PAGES.Q47.run({}, 'save-snapshot', {
        plugin: {}, entries: [{ attempted: true, file: 'a.js', value: {} }, { attempted: false, file: 'b.js' }],
        list, deps: { 'commitment-ledger.js': ['ledger-entity.js'] }
    });
    assert.equal(r.ok, true);
    assert.equal(writes[0].i, 'Q47');
    assert.equal(writes[0].payload.snapshot.total, '2');
    assert.equal(writes[0].payload.snapshot.notAttempted, '1');
    assert.equal(writes[0].payload.snapshot.after, '0');
});
test('D2: save-export 落盘导出文本', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const r = await win.LonShaModuleRegistryPage.PAGES.Q47.run({}, 'save-export', { plugin: {}, entries: [{ attempted: true, file: 'a.js', value: {} }] });
    assert.equal(r.ok, true);
    assert.ok(writes[0].payload.export.bytes > 0);
});
test('D3: 没有 store -> store-absent', async () => {
    const win = load();
    delete win.LonShaPlayerFacesStore;
    const r = await win.LonShaModuleRegistryPage.PAGES.Q47.run({}, 'save-snapshot', { plugin: {}, entries: [{ attempted: true, file: 'a.js', value: {} }] });
    assert.equal(r.reason, 'store-absent');
});
test('D4: 顺序倒挂时动作被 blocked（不拿坏清单落盘）', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const r = await win.LonShaModuleRegistryPage.PAGES.Q47.run({}, 'save-snapshot', {
        plugin: {}, entries: [{ attempted: true, file: 'x.js', value: {} }],
        list: ['commitment-ledger.js', 'ledger-entity.js'],
        deps: { 'commitment-ledger.js': ['ledger-entity.js'] }
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'blocked');
    assert.equal(writes.length, 0);
});
test('D5: 未知动作 -> unknown-action', async () => {
    const win = load();
    const r = await win.LonShaModuleRegistryPage.PAGES.Q47.run({}, 'nope', { plugin: {}, entries: [{ attempted: true, file: 'a.js', value: {} }] });
    assert.equal(r.reason, 'unknown-action');
});
test('D6: 页面登记 Q47 / L30-CA11，模型过骨架校验', () => {
    const win = load();
    const page = win.LonShaModuleRegistryPage.PAGES.Q47;
    assert.equal(page.id, 'Q47');
    assert.equal(page.title, '模块加载归因');
    assert.equal(page.plan, 'L30-CA11');
    const m = page.read({
        kit: win.LonShaPlayerPageKit, plugin: {},
        entries: [{ attempted: true, file: 'a.js', value: {} }],
        list: extraJs(), deps: { 'commitment-ledger.js': ['ledger-entity.js'] }
    });
    assert.equal(m.face, 'ok');
    assert.deepEqual(win.LonShaPlayerPageKit.judgeModel(m), []);
    assert.deepEqual(m.actions.map((a) => a.id), ['save-snapshot', 'save-export']);
});

/* ---------------- E 负控制 ---------------- */
test('E1: 页面不自己判定六态（不出现 KINDS 的实现）', () => {
    const src = read('module-registry-page.js');
    assert.doesNotMatch(src, /x\.attempted\s*!==\s*true\s*\)\s*return\s*\{\s*kind/);
    assert.match(src, /mr\.probe\(/);
    assert.match(src, /mr\.orderCheck\(/);
});
test('E2: 页面不写 localStorage', () => {
    const src = read('module-registry-page.js');
    assert.doesNotMatch(src, /localStorage\s*[.[]/);
});