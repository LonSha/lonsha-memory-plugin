// tests/v4200_l30_ca9_ui_seam.test.mjs - L30-CA9 呈现层接缝（玩家面）
// 1) 接缝状态（attached / waiting / retry-exhausted 三态必须分开）；
// 2) 四个 UI 模块在场（缺席 = 「模块未加载」，不是「空面板」）；
// 3) 四个入口实挂（从 plugin 上 typeof 读）；4) 自检（红就是红）；
// 5) 抽屉；6) 动作与落盘。
// 纪律：页面不自己挂面板；挂载一律经 seam.attach / seam.mountV4。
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
function load(withSeam = false) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withSeam) files.push(['ui-panel-seam.js', 'LonShaUiSeam']);
    files.push(['ui-seam-page.js', 'LonShaUiSeamPage']);
    return makeWin(files);
}
/* 一个可控接缝：四件事都能单独拨（attached / tries / modules / attach 结果 / 自检）。 */
function fakeSeam(opts) {
    const o = opts || {};
    return {
        status() {
            return {
                version: '1.0.0', attached: !!o.attached, note: o.note || '测试读数', tries: o.tries || 0,
                modules: o.modules || {
                    'v4-panel-ui.js': true, 'ui-summary-tree.js': true,
                    'ui-floor-panel.js': true, 'ui-data-panels.js': true
                }
            };
        },
        attach(p) {
            if (o.attachResult === false) return false;
            if (p) {
                p.openSummaryTree = () => true;
                p.openFloorPanel = () => true;
                p.openDataPanel = () => true;
                p.openUiPanel = () => true;
            }
            return true;
        },
        mountV4() { return o.mount !== false; },
        selfCheck() {
            return o.self || { ok: true, version: '1.0.0', total: 14, failed: 0, fails: [], checks: [{ name: 'x', ok: true }] };
        }
    };
}
/* 四个模块都在装载面上（页面用全局真读核对自述）。 */
function allModules(win) {
    win.LonShaV4PanelUi = { mount() {} };
    win.LonShaSummaryTree = { openSummaryTree() {} };
    win.LonShaFloorPanel = { openFloorPanel() {} };
    win.LonShaDataPanels = { open() {} };
    return win;
}
function goodPlugin() {
    return { openSummaryTree() {}, openFloorPanel() {}, openDataPanel() {}, openUiPanel() {} };
}
const view = (win, env) => win.LonShaUiSeamPage.buildView(env);

/* ---------------- A 接缝状态 ---------------- */
test('A1: 已接上 -> phase=attached，且正文写着 fail-open（不是「记忆坏了」）', () => {
    const win = allModules(load());
    const v = view(win, { plugin: goodPlugin(), seam: fakeSeam({ attached: true, tries: 1 }) });
    assert.equal(v.face, 'ok');
    assert.equal(v.sections.status.phase, 'attached');
    assert.match(v.sections.status.text, /已接上/);
    assert.match(v.text, /fail-open/);
    assert.match(v.text, /不影响记忆引擎读写/);
});
test('A2: 未接上且 tries>=3 -> retry-exhausted，明说「不会再自己试了」', () => {
    const win = allModules(load());
    const v = view(win, { plugin: goodPlugin(), seam: fakeSeam({ attached: false, tries: 3, note: 'window.LonShaMemory 尚未就位' }) });
    assert.equal(v.sections.status.phase, 'retry-exhausted');
    assert.match(v.sections.status.text, /不会再自己试了/);
    assert.ok(v.warnings.some((w) => /重试已用尽/.test(w)));
});
test('A3: 未接上但 tries<3 -> waiting，说「还会再试」（不是终局）', () => {
    const win = allModules(load());
    const v = view(win, { plugin: goodPlugin(), seam: fakeSeam({ attached: false, tries: 1 }) });
    assert.equal(v.sections.status.phase, 'waiting');
    assert.match(v.sections.status.text, /还会再试/);
    assert.doesNotMatch(v.sections.status.text, /不会再自己试了/);
});
test('A4: 接缝模块缺席 -> face=absent + module-absent（不是「接缝坏了」）', () => {
    const win = load();
    const v = view(win, { plugin: goodPlugin(), seam: null });
    assert.equal(v.face, 'absent');
    assert.equal(v.sections.status.why, 'module-absent');
    assert.match(v.sections.status.text, /不是「接缝坏了」/);
});

/* ---------------- B 四个 UI 模块在场 ---------------- */
test('B1: 四个模块自述在 + 全局在读 -> present=4 absent=0', () => {
    const win = allModules(load());
    const v = view(win, { plugin: goodPlugin(), seam: fakeSeam({ attached: true, tries: 1 }) });
    assert.equal(v.sections.modules.present, '4');
    assert.equal(v.sections.modules.absent, '0');
    assert.equal(v.sections.modules.inconsistent, '0');
});
test('B2: 一个模块缺席 -> absent=1，写明「模块未加载 / 不是空面板」', () => {
    const win = load();
    win.LonShaV4PanelUi = { mount() {} };
    // 只留 v4，其余三个既没有全局也没有自述
    const seam = fakeSeam({
        attached: true, tries: 1,
        modules: { 'v4-panel-ui.js': true, 'ui-summary-tree.js': false, 'ui-floor-panel.js': false, 'ui-data-panels.js': false }
    });
    const v = view(win, { plugin: goodPlugin(), seam });
    assert.equal(v.sections.modules.present, '1');
    assert.equal(v.sections.modules.absent, '3');
    const row = v.sections.modules.rows.find((r) => r.file === 'ui-summary-tree.js');
    assert.match(row.note, /模块未加载/);
    assert.match(row.note, /不是空面板/);
    assert.ok(v.warnings.some((w) => /模块缺席/.test(w)));
});
test('B3: 自述说在、全局读不到 -> inconsistent（接缝与装载面不一致）', () => {
    const win = load();   // 故意不挂任何 UI 模块全局
    const v = view(win, { plugin: goodPlugin(), seam: fakeSeam({ attached: true, tries: 1 }) });
    assert.equal(v.sections.modules.inconsistent, '4');
    assert.equal(v.sections.modules.present, '0');
    assert.match(v.sections.modules.rows[0].note, /不一致/);
    assert.ok(v.warnings.some((w) => /自述与装载面不一致/.test(w)));
});
test('B4: 「缺席 ≠ 空」这句判据必须写在正文里', () => {
    const win = allModules(load());
    const v = view(win, { plugin: goodPlugin(), seam: fakeSeam({ attached: true, tries: 1 }) });
    assert.match(v.sections.modules.text, /模块缺席不等于面板里没内容/);
});

/* ---------------- C 四个入口实挂 ---------------- */
test('C1: 四个入口都挂上 -> mounted=4 missing=0', () => {
    const win = allModules(load());
    const v = view(win, { plugin: goodPlugin(), seam: fakeSeam({ attached: true, tries: 1 }) });
    assert.equal(v.sections.entries.state, 'ok');
    assert.equal(v.sections.entries.mounted, '4');
    assert.equal(v.sections.entries.missing, '0');
});
test('C2: 缺一个入口 -> 报「没挂上：点它没有任何反应」', () => {
    const win = allModules(load());
    const p = goodPlugin();
    delete p.openDataPanel;
    const v = view(win, { plugin: p, seam: fakeSeam({ attached: true, tries: 1 }) });
    assert.equal(v.sections.entries.mounted, '3');
    assert.equal(v.sections.entries.missing, '1');
    const row = v.sections.entries.rows.find((r) => r.entry === 'openDataPanel');
    assert.equal(row.mounted, '否');
    assert.match(row.note, /没有任何反应/);
    assert.ok(v.warnings.some((w) => /没挂在 plugin 上/.test(w)));
});
test('C3: 没有 plugin -> entries 报 plugin-absent（「不知道」，不是「没挂」）', () => {
    const win = allModules(load());
    const v = view(win, { plugin: null, seam: fakeSeam({ attached: false, tries: 3 }) });
    assert.equal(v.sections.entries.state, 'absent');
    assert.equal(v.sections.entries.why, 'plugin-absent');
    assert.match(v.sections.entries.text, /不知道/);
    assert.doesNotMatch(v.sections.entries.text, /没挂 4/);
});

/* ---------------- D 自检 ---------------- */
test('D1: 真接缝在无宿主环境里自检 14 条全过', () => {
    const win = load(true);
    const r = win.LonShaUiSeam.selfCheck();
    assert.equal(r.ok, true, '自检失败项：' + r.fails.join(' / '));
    assert.equal(r.total, 14);
    const v = view(win, { plugin: goodPlugin(), seam: win.LonShaUiSeam });
    assert.equal(v.sections.check.failed, '0');
    assert.equal(v.face, 'ok');
});
test('D2: 宿主全局存在时自检仍然全绿（本轮修掉的假红：attach(null) 会退回全局）', () => {
    const win = load(true);
    win.LonShaMemory = { tag: 'host' };
    const r = win.LonShaUiSeam.selfCheck();
    assert.equal(r.ok, true, '真宿主里自检必须与宿主状态无关，失败项：' + r.fails.join(' / '));
    const v = view(win, { plugin: win.LonShaMemory, seam: win.LonShaUiSeam });
    assert.equal(v.sections.check.failed, '0');
    assert.equal(v.face, 'ok');
});
test('D3: 自检有失败 -> face=error，失败项进 blockers（页面不解释它）', () => {
    const win = allModules(load());
    const seam = fakeSeam({
        attached: true, tries: 1,
        self: { ok: false, total: 14, failed: 2, fails: ['无 plugin 时 attach 返回 false', '缺位理由是人话：已接上'], checks: [] }
    });
    const v = view(win, { plugin: goodPlugin(), seam });
    assert.equal(v.face, 'error');
    assert.equal(v.sections.check.failed, '2');
    assert.ok(v.blockers.some((b) => /接缝自检失败 2 条/.test(b)));
    assert.match(v.sections.check.text, /失败项/);
});
test('D4: selfCheck 抛错 -> 报 selfcheck-threw 并判 error（不静默吞掉）', () => {
    const win = allModules(load());
    const seam = fakeSeam({ attached: true, tries: 1, self: undefined });
    seam.selfCheck = () => { throw new Error('boom'); };
    const v = view(win, { plugin: goodPlugin(), seam });
    assert.equal(v.sections.check.state, 'error');
    assert.equal(v.sections.check.why, 'selfcheck-threw');
    assert.equal(v.face, 'error');
    assert.match(v.sections.check.text, /boom/);
});

/* ---------------- E 抽屉 ---------------- */
test('E1: v4 在场 + 已接上 -> 抽屉 mounted=yes', () => {
    const win = allModules(load());
    const v = view(win, { plugin: goodPlugin(), seam: fakeSeam({ attached: true, tries: 1 }) });
    assert.equal(v.sections.drawer.mounted, 'yes');
    assert.match(v.sections.drawer.text, /随 attach 一起挂上/);
});
test('E2: v4 缺席 -> mounted=module-absent，说明 openUiPanel 只会 toast', () => {
    const win = load();
    // 其余三个在，v4 故意不在
    win.LonShaSummaryTree = { openSummaryTree() {} };
    win.LonShaFloorPanel = { openFloorPanel() {} };
    win.LonShaDataPanels = { open() {} };
    const seam = fakeSeam({
        attached: true, tries: 1,
        modules: { 'v4-panel-ui.js': false, 'ui-summary-tree.js': true, 'ui-floor-panel.js': true, 'ui-data-panels.js': true }
    });
    const v = view(win, { plugin: goodPlugin(), seam });
    assert.equal(v.sections.drawer.mounted, 'module-absent');
    assert.match(v.sections.drawer.text, /只会 toast/);
});

/* ---------------- F 动作与落盘 ---------------- */
test('F1: attach-now 真调 seam.attach，并把结果落盘到 Q45', async () => {
    const win = allModules(load());
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const p = {};
    const seam = fakeSeam({ attached: false, tries: 3, note: 'window.LonShaMemory 尚未就位' });
    const r = await win.LonShaUiSeamPage.PAGES.Q45.run(p, 'attach-now', { plugin: p, seam });
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.attached, true);
    assert.equal(writes[0].i, 'Q45');
    assert.equal(writes[0].payload.attach.attached, true);
    assert.equal(typeof p.openSummaryTree, 'function', '重接必须真的把入口挂上');
});
test('F2: 没有 store -> persisted=false + store-absent（不谎称已存）', async () => {
    const win = allModules(load());
    delete win.LonShaPlayerFacesStore;   // 真正把落盘口拆掉（load 时是挂上的）
    const p = {};
    const r = await win.LonShaUiSeamPage.PAGES.Q45.run(p, 'attach-now', { plugin: p, seam: fakeSeam({ attached: false, tries: 0 }) });
    assert.equal(r.ok, true);
    assert.equal(r.persisted, false);
    assert.equal(r.reason, 'store-absent');
    assert.equal(r.attached, true);
});
test('F3: save-snapshot 落盘读数（phase / tries / 自检失败数）', async () => {
    const win = allModules(load());
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const r = await win.LonShaUiSeamPage.PAGES.Q45.run(goodPlugin(), 'save-snapshot', { plugin: goodPlugin(), seam: fakeSeam({ attached: true, tries: 1 }) });
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(writes[0].payload.snapshot.attached, true);
    assert.equal(writes[0].payload.snapshot.phase, 'attached');
    assert.equal(writes[0].payload.snapshot.checksFailed, '0');
    assert.ok(writes[0].payload.snapshot.bytes > 0);
});
test('F4: 未知动作 -> unknown-action（不假装成功）', async () => {
    const win = allModules(load());
    const r = await win.LonShaUiSeamPage.PAGES.Q45.run(goodPlugin(), 'nope', { plugin: goodPlugin(), seam: fakeSeam({}) });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'unknown-action');
});
test('F5: 页面登记 Q45 / L30-CA9，模型过骨架校验且带三个动作', () => {
    const win = allModules(load());
    const page = win.LonShaUiSeamPage.PAGES.Q45;
    assert.equal(page.id, 'Q45');
    assert.equal(page.title, '呈现层接缝');
    assert.equal(page.plan, 'L30-CA9');
    const m = page.read({ kit: win.LonShaPlayerPageKit, plugin: goodPlugin(), seam: fakeSeam({ attached: true, tries: 1 }) });
    assert.equal(m.face, 'ok');
    assert.deepEqual(win.LonShaPlayerPageKit.judgeModel(m), []);
    const ids = m.actions.map((a) => a.id);
    assert.deepEqual(ids, ['attach-now', 'remount-drawer', 'save-snapshot']);
});

/* ---------------- G 负控制 ---------------- */
test('G1: 页面不自己挂面板（负控制：挂载代码只在接缝里）', () => {
    const src = read('ui-seam-page.js');
    assert.doesNotMatch(src, /openSummaryTree\s*=\s*(makeOpener|function)/);
    assert.doesNotMatch(src, /openFloorPanel\s*=\s*(makeOpener|function)/);
    assert.doesNotMatch(src, /makeOpener|makeDataOpener/, '页面不许复制接缝的 opener 工厂');
    assert.match(src, /\.attach\(plugin\)/);
    assert.match(src, /\.mountV4\(plugin\)/);
});
test('G2: 页面不写 localStorage（落盘只走 PlayerFacesStore）', () => {
    const src = read('ui-seam-page.js');
    // 注释里提「本页不写 localStorage」是允许的；不许的是真读写。
    assert.doesNotMatch(src, /localStorage\s*[.\[]/);
    assert.match(src, /LonShaPlayerFacesStore/);
});
