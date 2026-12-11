// tests/v4202_l29_ea10_budget_slider.test.mjs - L29-EA10 预算滑杆（六件成对）
// 1) 滑杆；2) 预览；3) 保存与恢复；4) 分层；5) 超限告警；6) 导出。
// 纪律：预览走内核不自算；越界要红；没东西可装判空；渲染不落盘。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
const ABS_SECRET = ABS_HOME + '/secret.md';
const ABS_SECRET_NS = ABS_HOME + '/secret';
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
function load(opts) {
    const o = opts || {};
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit']
    ];
    if (o.store !== false) files.push(['player-faces-store.js', 'LonShaPlayerFacesStore']);
    if (o.orch !== false) files.push(['memory-budget-orchestrator.js', 'LonShaMemoryBudgetOrchestrator']);
    if (o.receipt !== false) files.push(['transparent-budget-allocation-receipt.js', 'LonShaBudgetAllocationReceipt']);
    files.push(['budget-slider-page.js', 'LonShaBudgetSliderPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        orch: win.LonShaMemoryBudgetOrchestrator,
        receipt: win.LonShaBudgetAllocationReceipt,
        page: win.LonShaBudgetSliderPage
    };
}
/* 四条候选：必需层一条 200 字符，可选层三条各 200 字符（分数 9/5/1）。 */
function materials() {
    return [
        { id: 'm1', content: 'a'.repeat(200), tier: 'mandatory', priority: 5 },
        { id: 'm2', content: 'b'.repeat(200), tier: 'optional', score: 9 },
        { id: 'm3', content: 'c'.repeat(200), tier: 'optional', score: 5 },
        { id: 'm4', content: 'd'.repeat(200), tier: 'optional', score: 1 }
    ];
}
function source(over) {
    return Object.assign({
        budget: 1200, minBudget: 400, maxBudget: 2000, step: 100, defaultBudget: 1000,
        materials: materials()
    }, over || {});
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { budget: o.src || source() });
    if (o.state) p._playerFacesState = o.state;
    return p;
}
function savedState(value, at) {
    return { v: 1, pages: { Q28: { budget: { value: value, at: at || 1700000000000 } } } };
}
test('EA10-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea10$/);
    assert.equal(page.PAGES.Q28.id, 'Q28');
    assert.equal(page.PAGES.Q28.plan, 'L29-EA10');
    assert.equal(page.PAGES.Q28.title, '预算滑杆');
    assert.equal(page.PAGES.Q28.engine.global, 'LonShaBudgetSliderPage');
    assert.equal(page.PAGES.Q28.engine.part, 'buildView');
    assert.equal(page.PAGES.Q28.engine.file, 'budget-slider-page.js');
});
test('EA10-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q28.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['滑杆', '预览', '保存与恢复', '分层', '超限告警', '导出'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-budget', 'restore-default']);
    assert.equal(model.kpis[0].value, 1200);
    assert.equal(model.kpis[2].value, 4);
});
test('EA10-3 滑杆刻度按步长取样并标出当前档', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.slider;
    assert.equal(s.face, 'ok');
    assert.equal(s.verdict, 'ready');
    assert.equal(s.ticks, 9);
    assert.equal(s.rows.length, 9);
    assert.equal(s.rows[0].tick, '400');
    assert.equal(s.rows[0].note, '下限');
    assert.equal(s.rows[4].tick, '1200');
    assert.equal(s.rows[4].here, '当前');
    assert.equal(s.rows[8].tick, '2000');
    assert.equal(s.rows[8].note, '上限');
    assert.match(s.text, /步长 100/);
});
test('EA10-4 当前值越界列红，不假装滑杆数字是生效值', () => {
    const { page, kit } = load();
    const over = plugin({ src: source({ budget: 2500 }) });
    const view = page.buildView(over);
    const s = view.sections.slider;
    assert.equal(s.verdict, 'range-defect');
    assert.deepEqual(s.blockers, ['budget-out-of-range']);
    assert.match(s.text, /不是生效值/);
    assert.ok(view.summary.blockers.indexOf('budget-out-of-range') !== -1);
    assert.equal(view.face, 'error');
    const model = page.PAGES.Q28.read({ kit, plugin: over });
    assert.equal(model.face, 'error');
    assert.match(model.text, /待修：/);
    const unset = page.buildView(plugin({ src: source({ budget: undefined }) })).sections.slider;
    assert.deepEqual(unset.blockers, ['budget-unset']);
    assert.match(unset.text, /不按最小值冒充/);
});
test('EA10-5 上下限缺失或倒挂判 no-range', () => {
    const { page } = load();
    const inverted = page.buildView(plugin({ src: source({ minBudget: 2000, maxBudget: 400 }) })).sections.slider;
    assert.equal(inverted.verdict, 'no-range');
    assert.deepEqual(inverted.blockers, ['range-unmeasurable']);
    assert.match(inverted.text, /没有可拖区间/);
    const missing = page.buildView(plugin({ src: source({ minBudget: undefined }) })).sections.slider;
    assert.equal(missing.verdict, 'no-range');
    assert.match(missing.text, /不猜一个数值糊弄/);
});
test('EA10-6 预览按内核编排报收下、牺牲与用量', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.preview;
    assert.equal(s.verdict, 'previewed');
    assert.equal(s.limit, 1200);
    assert.equal(s.used, 800);
    assert.equal(s.admitted, 4);
    assert.equal(s.sacrificed, 0);
    assert.equal(s.rows[1].value, '4 条');
    assert.equal(s.rows[3].value, '800 字符');
    assert.match(s.text, /收下 4 条、牺牲 0 条/);
});
test('EA10-7 收紧预算时牺牲项逐条带原因与余量', () => {
    const { page } = load();
    const s = page.buildView(plugin({ src: source({ budget: 500 }) })).sections.preview;
    assert.equal(s.limit, 500);
    assert.equal(s.used, 400);
    assert.equal(s.admitted, 2);
    assert.equal(s.sacrificed, 2);
    assert.deepEqual(s.sacrificedRows.map((r) => r.id), ['m3', 'm4']);
    assert.equal(s.sacrificedRows[0].reason, 'budget-exhausted');
    assert.equal(s.sacrificedRows[0].required, 200);
    assert.equal(s.sacrificedRows[0].remaining, 100);
});
test('EA10-8 候选为零判空，不说「全部装得下」', () => {
    const { page, kit } = load();
    const p = plugin({ src: source({ materials: [] }) });
    const view = page.buildView(p);
    assert.equal(view.face, 'empty');
    assert.equal(view.reason, 'no-material');
    assert.equal(view.sections.preview.face, 'empty');
    assert.match(view.sections.preview.text, /不是「全部装得下」/);
    const model = page.PAGES.Q28.read({ kit, plugin: p });
    assert.equal(model.face, 'empty');
});
test('EA10-9 编排内核缺席时整页缺席，不自算一遍', () => {
    const { page, kit } = load({ orch: false });
    const view = page.buildView(plugin());
    assert.equal(view.face, 'absent');
    assert.equal(view.reason, 'kernel-absent');
    assert.match(view.text, /预览就是猜/);
    const model = page.PAGES.Q28.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'absent');
    assert.match(model.text, /预览就是猜/);
});
test('EA10-10 保存态三态：从未保存 / 已同步 / 拖动未保存', () => {
    const { page } = load();
    const never = page.buildView(plugin()).sections.saves;
    assert.equal(never.verdict, 'never-saved');
    assert.equal(never.rows[0].value, '(从未保存)');
    assert.match(never.text, /关掉页面就没了/);
    const sync = page.buildView(plugin({ state: savedState(1200) })).sections.saves;
    assert.equal(sync.verdict, 'in-sync');
    assert.equal(sync.rows[0].value, '1200');
    assert.match(sync.text, /与当前一致/);
    const dirty = page.buildView(plugin({ state: savedState(1000) })).sections.saves;
    assert.equal(dirty.verdict, 'unsaved-change');
    assert.equal(dirty.rows[1].value, '1200');
    assert.match(dirty.rows[1].note, /还没落盘/);
    assert.match(dirty.text, /关掉页面会回到 1000/);
});
test('EA10-11 分层四池各报配额与用量', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.tiers;
    assert.equal(s.verdict, 'allocated');
    assert.equal(s.rows.length, 4);
    assert.deepEqual(s.rows.map((r) => r.pool), ['核心锚点', '语境关联', '氛围残差', '世界观背景']);
    assert.equal(s.rows[0].cap, '1024');
    assert.equal(s.rows[0].used, '100');
    assert.equal(s.rows[1].cap, '800');
    assert.equal(s.rows[1].used, '300');
    assert.equal(s.rows[1].rate, '38%');
    assert.equal(s.rows[0].state, '在配额内');
    assert.equal(s.poolsOver, 0);
    assert.equal(s.totalUsed, 400);
});
test('EA10-12 核心池受保护可越过池配额，溢出单列并计入计数', () => {
    const { page } = load();
    const src = source({
        poolCaps: { POOL_CRITICAL: 50 },
        materials: [
            { id: 'm1', content: 'a'.repeat(200), tier: 'mandatory' },
            { id: 'm5', content: 'e'.repeat(200), tier: 'mandatory' }
        ]
    });
    const s = page.buildView(plugin({ src })).sections.tiers;
    assert.equal(s.rows[0].cap, '50');
    assert.equal(s.rows[0].used, '200');
    assert.match(s.rows[0].state, /溢出/);
    assert.equal(s.poolsOver, 1);
    assert.match(s.text, /1 个池超出配额/);
});
test('EA10-13 分层回执内核缺席只退该段，页面不整页判死', () => {
    const { page } = load({ receipt: false });
    const view = page.buildView(plugin());
    assert.equal(view.sections.tiers.face, 'absent');
    assert.equal(view.sections.tiers.verdict, 'kernel-absent');
    assert.match(view.sections.tiers.text, /四池配额不可核算/);
    assert.equal(view.face, 'ok');
    assert.equal(view.summary.poolsOver, 0);
});
test('EA10-14 预算超滑杆上限判 over-limit 并报超出字符数', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: source({ budget: 2500 }) }));
    const a = view.sections.alert;
    assert.equal(a.verdict, 'over-limit');
    assert.ok(a.blockers.indexOf('budget-over-max') !== -1);
    assert.equal(a.rows[0].value, '2000');
    assert.match(a.rows[0].note, /当前 2500 超出 500/);
    assert.match(a.text, /超限告警/);
    assert.equal(a.face, 'error');
});
test('EA10-15 必需层自身超预算单独列红', () => {
    const { page } = load();
    const src = source({ budget: 500, materials: [{ id: 'm1', content: 'a'.repeat(800), tier: 'mandatory' }] });
    const view = page.buildView(plugin({ src }));
    const a = view.sections.alert;
    assert.equal(view.sections.preview.used, 800);
    assert.equal(view.sections.preview.limit, 500);
    assert.ok(a.blockers.indexOf('mandatory-over-budget') !== -1);
    assert.match(a.rows[1].note, /锁定项也保不住/);
    assert.equal(view.face, 'error');
});
test('EA10-16 导出逐条落池、牺牲项与材料原文', () => {
    const { page } = load();
    const ex = page.buildView(plugin({ src: source({ budget: 500 }) })).sections.export;
    assert.equal(ex.verdict, 'exported');
    assert.match(ex.text, /预算滑杆：/);
    assert.match(ex.text, /池 核心锚点：/);
    assert.match(ex.text, /牺牲 m3：budget-exhausted，需要 200 字符，余 100 字符/);
    assert.match(ex.text, /材料 0：m1/);
    assert.ok(ex.rows.length > 10);
});
test('EA10-17 导出泄漏内部路径时判 export-leaks-path 并列红', () => {
    const { page } = load();
    const src = source({ materials: [{ id: 'm1', content: ABS_SECRET, tier: 'mandatory' }] });
    const view = page.buildView(plugin({ src }));
    assert.equal(view.sections.export.verdict, 'export-leaks-path');
    assert.deepEqual(view.sections.export.blockers, ['export-leaks-path']);
    assert.equal(view.face, 'error');
    assert.ok(view.summary.blockers.indexOf('export-leaks-path') !== -1);
});
test('EA10-18 save-budget 落盘，blocked 时拒绝', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q28.run(p, 'save-budget');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.budget, 1200);
    const saved = store.read(p, 'Q28');
    assert.equal(saved.budget.value, 1200);
    assert.equal(saved.budget.min, 400);
    assert.equal(saved.budget.max, 2000);
    assert.equal(typeof saved.budget.at, 'number');
    const bad = await page.PAGES.Q28.run(plugin({ src: source({ budget: 2500 }) }), 'save-budget');
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'blocked');
    assert.ok(bad.blockers.indexOf('budget-over-max') !== -1);
});
test('EA10-19 restore-default 落盘默认值，缺默认值时拒绝', async () => {
    const { page, store } = load();
    const p = plugin({ state: savedState(1500) });
    const r = await page.PAGES.Q28.run(p, 'restore-default');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.budget, 1000);
    const saved = store.read(p, 'Q28');
    assert.equal(saved.budget.value, 1000);
    assert.equal(saved.budget.restored, true);
    const none = await page.PAGES.Q28.run(plugin({ src: source({ defaultBudget: undefined }) }), 'restore-default');
    assert.equal(none.ok, false);
    assert.equal(none.reason, 'no-default');
});
test('EA10-20 四类拒绝与三处接线、渲染只读', async () => {
    const noStore = load({ store: false });
    const rs = await noStore.page.PAGES.Q28.run(plugin(), 'save-budget');
    assert.equal(rs.reason, 'store-absent');
    const full = load();
    const rp = await full.page.PAGES.Q28.run(null, 'save-budget');
    assert.equal(rp.reason, 'plugin-absent');
    const rsrc = await full.page.PAGES.Q28.run(plugin({ noSource: true }), 'save-budget');
    assert.equal(rsrc.reason, 'source-absent');
    const bad = await full.page.PAGES.Q28.run(plugin(), 'save-nope');
    assert.equal(bad.reason, 'unknown-action');
    const noOrch = load({ orch: false });
    const rk = await noOrch.page.PAGES.Q28.run(plugin(), 'save-budget');
    assert.equal(rk.reason, 'view-not-ok');
    assert.deepEqual(rk.blockers, ['kernel-absent']);
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.indexOf('budget-slider-page.js') !== -1);
    const registry = read('player-page-registry.js');
    assert.match(registry, /bs: \{\s*\n\s*global: 'LonShaBudgetSliderPage', file: 'budget-slider-page\.js'/);
    assert.match(registry, /'cf', 'it', 'bs'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
    let saves = 0;
    const p = plugin({ storage: { save() { saves += 1; return true; } } });
    const model = full.page.PAGES.Q28.read({ kit: full.kit, plugin: p });
    assert.equal(model.face, 'ok');
    assert.equal(saves, 0);
    assert.equal((p._playerFacesState.pages || {}).Q28, undefined);
});