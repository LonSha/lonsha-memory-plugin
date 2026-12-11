// tests/v4184_l29_ba10_accessibility.test.mjs - L29-BA10 无障碍（六件成对）
// 1) 窄屏三档（宽缺失判 absent）；2) 键盘路径四用例 + 覆盖漏洞；
// 3) aria 逐节点缺口；4) 焦点归还 + 焦点顺序；5) 两套主题对比度；
// 6) 点击区按档位阈值判。
// 另测 absent / 失败自证 / 四态 / 接线。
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
const BASE = [
    ['player-page-kit.js', 'LonShaPlayerPageKit'],
    ['player-faces-store.js', 'LonShaPlayerFacesStore']
];
const FULL = BASE.concat([
    ['player-ui-a11y.js', 'LonShaPlayerUiA11y'],
    ['memory-center.js', 'LonShaMemoryCenter'],
    ['accessibility-page.js', 'LonShaAccessibilityPage']
]);
function load(files) {
    const win = makeWin(files || FULL);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        page: win.LonShaAccessibilityPage,
        A: win.LonShaPlayerUiA11y,
        C: win.LonShaMemoryCenter
    };
}
function plugin(src, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.engine = { accessibilityAudit: src };
    return p;
}
function srcBase(over) {
    return Object.assign({
        width: 375,
        itemCount: 5,
        wrap: false,
        nodes: [
            { id: 'n1', kind: 'table' },
            { id: 'n2', kind: 'button' }
        ],
        targets: [{ id: 't1', px: 44 }, { id: 't2', px: 48 }],
        focusOrder: ['n1', 'n2'],
        focusReport: { desc: '记忆详情', restored: true, had: true }
    }, over || {});
}

test('BA10-1 页面挂载与无障碍面', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q10.plan, 'L29-BA10');
    assert.equal(page.PAGES.Q10.engine.global, 'LonShaAccessibilityPage');
});

test('BA10-2 无源与缺 a11y 内核判 absent', () => {
    const { page } = load();
    assert.equal(page.buildView(null).reason, 'source-absent');
    const noKernel = load(BASE.concat([['accessibility-page.js', 'LonShaAccessibilityPage']]));
    assert.equal(noKernel.page.buildView(plugin(srcBase())).reason, 'a11y-kernel-absent');
});

test('BA10-3 窄屏三档：375 判 narrow 且最小点击区 44px', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase()));
    assert.equal(v.summary.tier, 'narrow');
    assert.equal(v.summary.minTapPx, 44);
    const rows = v.sections.tiers.rows;
    assert.equal(rows.filter(r => r.metric === '档位')[0].value, 'narrow');
    assert.equal(rows.filter(r => r.metric === '表格')[0].value, 'cards');
});

test('BA10-4 宽屏与中屏档位及点击区阈值分别不同', () => {
    const { page } = load();
    const wide = page.buildView(plugin(srcBase({ width: 1200 })));
    assert.equal(wide.summary.tier, 'wide');
    assert.equal(wide.summary.minTapPx, 32);
    const mid = page.buildView(plugin(srcBase({ width: 700 })));
    assert.equal(mid.summary.tier, 'medium');
    assert.equal(mid.summary.minTapPx, 40);
});

test('BA10-5 没给宽度判 absent 且不猜档位', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ width: undefined })));
    assert.equal(v.sections.tiers.face, 'absent');
    assert.equal(v.summary.tier, 'unknown');
    assert.equal(v.summary.widthKnown, false);
    assert.match(v.text, /视口宽度未给/);
});

test('BA10-6 键盘路径四用例在不回绕口径下越界停住', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase()));
    const rows = v.sections.keyboard.rows;
    assert.equal(rows.length, 4);
    const map = {};
    rows.forEach(r => { map[r.case] = r; });
    assert.equal(map['首项左移'].got, 0);
    assert.equal(map['末项右移'].got, 4);
    assert.equal(map['Home'].got, 0);
    assert.equal(map['End'].got, 4);
    rows.forEach(r => assert.equal(r.ok, '一致'));
    assert.equal(v.sections.keyboard.face, 'ok');
});

test('BA10-7 回绕口径下越界到另一端', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ wrap: true })));
    const rows = v.sections.keyboard.rows;
    const map = {};
    rows.forEach(r => { map[r.case] = r; });
    assert.equal(map['首项左移（回绕）'].got, 4);
    assert.equal(map['末项右移（回绕）'].got, 0);
});

test('BA10-8 键盘覆盖读真实 HTML：不可达元素点名', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ html: '<div class="ls-btn" data-mc="row.del">删</div><div class="plain">纯文字</div>' })));
    assert.ok(v.sections.keyboard.coverage, '必须读到覆盖读数');
    assert.equal(v.sections.keyboard.coverage.activatable, 1);
    assert.equal(v.sections.keyboard.face, 'partial');
});

test('BA10-9 aria 缺口逐节点点名', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({
        nodes: [{ id: 'n1', kind: 'table', attrs: { role: 'table', 'aria-label': '记忆表' } }]
    })));
    assert.equal(v.sections.aria.rows.length, 1);
    assert.equal(v.sections.aria.rows[0].id, 'n1');
    assert.ok(v.sections.aria.rows[0].role, 'role 必须来自 ariaFor');
});

test('BA10-10 未知节点类型不得冒充已标注', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ nodes: [{ id: 'n9', kind: 'wat' }] })));
    assert.equal(v.sections.aria.rows[0].role, '未知');
    assert.equal(v.sections.aria.face, 'error');
});

test('BA10-11 焦点归还成功与丢失分别成判', () => {
    const { page } = load();
    const ok = page.buildView(plugin(srcBase()));
    assert.equal(ok.sections.focus.face, 'ok');
    assert.equal(ok.summary.focusOk, true);
    const lost = page.buildView(plugin(srcBase({ focusReport: { desc: '记忆详情', restored: false, had: true, inDoc: true, focusable: true, called: true } })));
    assert.equal(lost.sections.focus.face, 'error');
    assert.match(lost.sections.focus.text, /focus-refused|抢走/);
});

test('BA10-12 没有焦点报告判 absent 而非已归还', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ focusReport: undefined })));
    assert.equal(v.sections.focus.face, 'absent');
    assert.equal(v.summary.focusOk, false);
    assert.match(v.sections.focus.text, /不冒充已归还/);
});

test('BA10-13 焦点顺序成序且缺省不猜', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase()));
    assert.deepEqual(v.sections.order.rows.map(r => r.id), ['n1', 'n2']);
    const none = page.buildView(plugin(srcBase({ focusOrder: [] })));
    assert.equal(none.sections.order.face, 'empty');
    assert.match(none.sections.order.text, /不猜 Tab 序/);
});

test('BA10-14 两套主题对比度都判', () => {
    const { page, C } = load();
    const v = page.buildView(plugin(srcBase()));
    const rows = v.sections.contrast.rows;
    assert.equal(rows.length, 2, '浅色与深色各一行');
    assert.deepEqual(rows.map(r => r.scheme), ['浅色', '深色']);
    rows.forEach(r => assert.ok(r.total > 0, '主题必须有可判的令牌对'));
    assert.equal(v.sections.contrast.face, C.themeFace({}).ok ? 'ok' : 'error');
});

test('BA10-15 对比度阈值来自内核常量', () => {
    const { page, C } = load();
    const v = page.buildView(plugin(srcBase()));
    const min = v.sections.contrast.rows[0].min;
    assert.equal(min, C.CONTRAST_TEXT_MIN);
    assert.equal(C.CONTRAST_TEXT_MIN, 4.5);
    assert.equal(C.CONTRAST_UI_MIN, 3);
});

test('BA10-16 点击区按当前档阈值判：44 在内 43 偏小', () => {
    const { page } = load();
    const pass = page.buildView(plugin(srcBase({ targets: [{ id: 'a', px: 44 }] })));
    assert.equal(pass.sections.tap.face, 'ok');
    const fail = page.buildView(plugin(srcBase({ targets: [{ id: 'a', px: 43 }, { id: 'b', px: 44 }] })));
    assert.equal(fail.sections.tap.face, 'error');
    assert.equal(fail.summary.tapBad, 1);
    assert.match(fail.sections.tap.text, /小于 44px/);
});

test('BA10-17 点击区未量不许算达标', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ targets: [{ id: 'a' }, { id: 'b', px: 48 }] })));
    assert.equal(v.sections.tap.rows[0].ok, '未量');
    assert.equal(v.sections.tap.face, 'error', '未量不等于达标');
});

test('BA10-18 读数落盘与缺口落盘（缺口仍标未修）', async () => {
    const { page, store } = load();
    const p = plugin(srcBase({ targets: [{ id: 'small', px: 20 }] }));
    const a = await page.PAGES.Q10.run(p, 'save-audit');
    assert.equal(a.ok, true);
    assert.equal(a.tier, 'narrow');
    const rec = store.read(p, 'Q10');
    assert.equal(rec.audit.minTapPx, 44);
    assert.equal(rec.audit.tapBad, 1);
    const g = await page.PAGES.Q10.run(p, 'save-gaps');
    assert.equal(g.ok, true);
    assert.equal(g.stillOpen, true, '落盘的是待修清单，不是「已修好」');
    const rec2 = store.read(p, 'Q10');
    assert.equal(rec2.gaps.stillOpen, true);
    assert.ok(rec2.gaps.count >= 1);
});

test('BA10-19 无缺口时缺口落盘被点名拒绝', async () => {
    const { page } = load();
    const clean = srcBase({ targets: [{ id: 'a', px: 48 }], nodes: [], html: '' });
    const r = await page.PAGES.Q10.run(plugin(clean), 'save-gaps');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'no-gaps');
});

test('BA10-20 失败自证与未知动作', async () => {
    const { page } = load();
    const p = plugin(srcBase(), { storage: { save() { return false; } } });
    const r = await page.PAGES.Q10.run(p, 'save-audit');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal((await page.PAGES.Q10.run(plugin(srcBase()), 'nope')).reason, 'unknown-action');
});

test('BA10-21 四态与注册表接线', () => {
    const { page, kit } = load();
    assert.equal(page.PAGES.Q10.read({ kit, plugin: null }).face, 'absent');
    assert.deepEqual(kit.judgeModel(page.PAGES.Q10.read({ kit, plugin: plugin(srcBase()) })), []);
    assert.deepEqual(kit.judgeModel(page.PAGES.Q10.read({ kit, plugin: plugin(srcBase({ width: undefined, nodes: [], targets: [] })) })), []);
    const src = read('player-page-registry.js');
    assert.match(src, /global: 'LonShaAccessibilityPage', file: 'accessibility-page\.js'/);
    assert.match(src, /'fr', 'a11y'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('accessibility-page.js') >= 0, 'accessibility-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});