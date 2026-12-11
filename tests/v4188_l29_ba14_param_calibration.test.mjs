// tests/v4188_l29_ba14_param_calibration.test.mjs - L29-BA14 参数校准（六件成对）
// 1) A/B 并排（读内核 view，含默认值与偏离计数）；2) 差异表（只列真差异）；
// 3) 影响读数差异（budgetReading）；4) 结果复演（同配置重算一致）；
// 5) 保存方案 + 一键回滚（没方案不冒充回滚）；6) 只读边界（改了即违规点名）。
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
function load(withConsole = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withConsole) files.push(['settings-console.js', 'LonShaSettingsConsole']);
    files.push(['param-calibration-page.js', 'LonShaParamCalibrationPage']);
    const win = makeWin(files);
    return { win, C: win.LonShaSettingsConsole, kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore, page: win.LonShaParamCalibrationPage };
}
function plugin(src, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.engine = { calibration: src };
    return p;
}
const A = { 'recall.topK': 9, 'inject.budget': 8 };
const B = { 'recall.topK': 5, 'inject.budget': 6 };

test('BA14-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q14.plan, 'L29-BA14');
    assert.equal(page.PAGES.Q14.engine.global, 'LonShaParamCalibrationPage');
    assert.equal(page.PAGES.Q14.engine.file, 'param-calibration-page.js');
});

test('BA14-2 无源/无 A B 两侧都判 absent', () => {
    const { page } = load();
    assert.equal(page.buildView(null).reason, 'source-absent');
    assert.match(page.buildView(null).text, /不冒充「调好了」/);
    const v = page.buildView(plugin({}));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'no-sides');
    assert.match(v.text, /A\/B 两侧都没有配置/);
});

test('BA14-3 缺设置内核时各段列红而不是装作能比', () => {
    const { page } = load(false);
    const v = page.buildView(plugin({ a: A, b: B }));
    assert.equal(v.sections.sides.face, 'error');
    assert.match(v.sections.sides.text, /没有设置内核（view 缺席）/);
    assert.equal(v.sections.impact.face, 'error');
    assert.ok(v.summary.blockers.indexOf('sides') >= 0);
});

test('BA14-4 A/B 并排：逐项给出 A/B/默认/是否相同', () => {
    const { page, C } = load();
    const v = page.buildView(plugin({ a: A, b: B }));
    assert.equal(v.sections.sides.face, 'ok');
    assert.equal(v.sections.sides.rows.length, C.REGISTRY.length);
    const topK = v.sections.sides.rows.filter((r) => r.label === '每轮召回条数')[0];
    assert.equal(topK.a, '9');
    assert.equal(topK.b, '5');
    assert.equal(topK.def, '5');
    assert.equal(topK.same, '不同');
    assert.equal(v.summary.deviatedA, 2);
    assert.equal(v.summary.deviatedB, 0);
});

test('BA14-5 差异表只列真差异（相同项不进表）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ a: A, b: B }));
    assert.equal(v.sections.diff.face, 'ok');
    assert.equal(v.sections.diff.count, 2);
    assert.deepEqual(v.sections.diff.rows.map((r) => r.id), ['recall.topK', 'inject.budget']);
    assert.match(v.sections.diff.rows[0].impactA, /候选集 9 条/);
    assert.match(v.sections.diff.rows[0].impactB, /候选集 5 条/);
});

test('BA14-6 两侧一致时差异表判 empty 且说得清', () => {
    const { page } = load();
    const v = page.buildView(plugin({ a: A, b: A }));
    assert.equal(v.sections.diff.face, 'empty');
    assert.match(v.sections.diff.text, /两侧完全一致：没有差异可列/);
    assert.equal(v.summary.diffs, 0);
});

test('BA14-7 影响读数差异：只报真变了的读数', () => {
    const { page } = load();
    const v = page.buildView(plugin({ a: A, b: B }));
    const changed = v.sections.impact.rows.filter((r) => r.same === '不同').map((r) => r.key);
    assert.deepEqual(changed.sort(), ['budget', 'injectPerTurn', 'topK']);
    assert.deepEqual(v.sections.impact.changed.sort(), ['budget', 'injectPerTurn', 'topK']);
    assert.match(v.sections.impact.text, /影响读数变了/);
    assert.match(v.sections.impact.noteA, /每轮最多注入 8 条/);
});

test('BA14-8 结果复演：同配置重算两次指纹一致', () => {
    const { page } = load();
    const v = page.buildView(plugin({ a: A, b: B }));
    assert.equal(v.sections.replay.face, 'ok');
    assert.equal(v.sections.replay.ok, true);
    assert.equal(v.summary.replayOk, true);
    assert.ok(v.sections.replay.digest.length > 10);
    assert.equal(v.sections.replay.rows.filter((r) => r.metric === '读数指纹一致')[0].value, '一致');
});

test('BA14-9 复演在不可复算的内核上必须列红', () => {
    const { page } = load();
    let n = 0;
    const shifty = {
        REGISTRY: [{ id: 'x', group: 'memory', label: '抖动', def: 1, impact: () => 'x' }],
        view(values) {
            n += 1;
            return { ok: true, rows: [{ id: 'x', group: 'memory', groupLabel: '记什么', label: '抖动', def: 1, current: n, deviated: false, impact: 'x' + n }], deviatedCount: 0 };
        },
        budgetReading() { return { topK: 1, budget: 1, routes: 1, injectPerTurn: 1, note: '' }; }
    };
    const v = page.buildView(plugin({ console: shifty, a: { x: 1 }, b: { x: 1 } }));
    assert.equal(v.sections.replay.ok, false);
    assert.equal(v.summary.replayOk, false);
    assert.match(v.sections.replay.text, /不可复演/);
    assert.ok(v.summary.blockers.indexOf('replay-mismatch') >= 0);
});

test('BA14-10 只读边界：没声明就判 absent', () => {
    const { page } = load();
    const v = page.buildView(plugin({ a: A, b: B }));
    assert.equal(v.sections.boundary.face, 'absent');
    assert.match(v.sections.boundary.text, /判不了「哪些参数不许动」/);
    assert.equal(v.summary.locks, 0);
});

test('BA14-11 只读边界：边界项被改动即违规并点名', () => {
    const { page } = load();
    const v = page.buildView(plugin({ a: { 'privacy.forgetLevel': 'mask' }, b: B, readOnly: ['privacy.forgetLevel'] }));
    assert.equal(v.sections.boundary.face, 'error');
    assert.deepEqual(v.sections.boundary.violated, ['privacy.forgetLevel']);
    assert.match(v.sections.boundary.text, /这些只读项被改动了：privacy\.forgetLevel/);
    assert.equal(v.sections.boundary.rows[0].state, '越界');
});

test('BA14-12 只读边界：边界项守住时判 ok；边界写了不存在的项也列红', () => {
    const { page } = load();
    const ok = page.buildView(plugin({ a: A, b: B, readOnly: ['privacy.forgetLevel'] }));
    assert.equal(ok.sections.boundary.face, 'ok');
    assert.equal(ok.sections.boundary.rows[0].state, '守界');
    const bad = page.buildView(plugin({ a: A, b: B, readOnly: ['nope.param'] }));
    assert.equal(bad.sections.boundary.face, 'error');
    assert.deepEqual(bad.sections.boundary.unknown, ['nope.param']);
    assert.match(bad.sections.boundary.text, /边界写错了/);
});

test('BA14-13 没方案时不冒充回滚（判 absent）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ a: A, b: B }));
    assert.equal(v.sections.plan.face, 'absent');
    assert.match(v.sections.plan.text, /不拿默认值冒充回滚/);
    assert.equal(v.summary.planCount, 0);
});

test('BA14-14 已存方案逐值对比现值', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        a: A, b: B,
        plan: { name: '省 token 档', at: 1, values: { 'recall.topK': 5, 'inject.budget': 6 } }
    }));
    assert.equal(v.sections.plan.face, 'ok');
    assert.equal(v.summary.planName, '省 token 档');
    assert.equal(v.summary.planCount, 2);
    const row = v.sections.plan.rows.filter((r) => r.id === 'recall.topK')[0];
    assert.equal(row.plan, '5');
    assert.equal(row.now, '9');
    assert.equal(row.state, '不同');
});

test('BA14-15 保存方案真落盘', async () => {
    const { page, store } = load();
    const p = plugin({ a: A, b: B, planName: '我的档' });
    const r = await page.PAGES.Q14.run(p, 'save-plan');
    assert.equal(r.ok, true);
    assert.equal(r.name, '我的档');
    assert.equal(r.count, 2);
    const rec = store.read(p, 'Q14');
    assert.equal(rec.plan.name, '我的档');
    assert.equal(rec.plan.values['recall.topK'], 9);
    const v = page.buildView(p);
    assert.equal(v.summary.planName, '我的档');
});

test('BA14-16 一键回滚：回滚到方案值并留回执', async () => {
    const { page, store } = load();
    const p = plugin({ a: A, b: B, planName: '基线档', plan: { name: '基线档', at: 1, values: { 'recall.topK': 5 } } });
    await page.PAGES.Q14.run(p, 'save-plan');
    const r = await page.PAGES.Q14.run(p, 'rollback');
    assert.equal(r.ok, true);
    assert.equal(r.name, '基线档');
    assert.equal(r.target['recall.topK'], 9);
    const rec = store.read(p, 'Q14');
    assert.equal(rec.rollback.name, '基线档');
    assert.equal(rec.rollback.target['recall.topK'], 9);
    assert.equal(rec.rollback.from['recall.topK'], 9);
});

test('BA14-17 没有方案时回滚被拒（no-plan），越界时存方案被拒', async () => {
    const { page } = load();
    const noPlan = await page.PAGES.Q14.run(plugin({ a: A, b: B }), 'rollback');
    assert.equal(noPlan.ok, false);
    assert.equal(noPlan.reason, 'no-plan');
    const locked = await page.PAGES.Q14.run(plugin({ a: { 'privacy.forgetLevel': 'mask' }, b: B, readOnly: ['privacy.forgetLevel'] }), 'save-plan');
    assert.equal(locked.ok, false);
    assert.equal(locked.reason, 'read-only-violated');
    assert.deepEqual(locked.violated, ['privacy.forgetLevel']);
});

test('BA14-18 A 侧为空时拒绝存方案（no-side-a）', async () => {
    const { page } = load();
    const r = await page.PAGES.Q14.run(plugin({ b: B }), 'save-plan');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'no-side-a');
});

test('BA14-19 失败自证与未知动作', async () => {
    const { page } = load();
    const bad = plugin({ a: A, b: B }, { storage: { save() { return false; } } });
    const r = await page.PAGES.Q14.run(bad, 'save-plan');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal((await page.PAGES.Q14.run(plugin({ a: A, b: B }), 'nope')).reason, 'unknown-action');
});

test('BA14-20 四态与注册表接线', () => {
    const { page, kit } = load();
    assert.equal(page.PAGES.Q14.read({ kit, plugin: null }).face, 'absent');
    const model = page.PAGES.Q14.read({ kit, plugin: plugin({ a: A, b: B, readOnly: ['privacy.forgetLevel'], plan: { name: 'p', at: 1, values: { 'recall.topK': 5 } } }) });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    assert.match(read('player-page-registry.js'), /global: 'LonShaParamCalibrationPage', file: 'param-calibration-page\.js'/);
    assert.match(read('player-page-registry.js'), /'perf', 'cal'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('param-calibration-page.js') >= 0, 'param-calibration-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});