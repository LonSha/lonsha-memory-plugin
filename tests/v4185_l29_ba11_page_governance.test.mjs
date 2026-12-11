// tests/v4185_l29_ba11_page_governance.test.mjs - L29-BA11 玩家页治理（六件成对）
// 1) 四态：每面必须有真样本，缺样本记 unprobed；
// 2) 缺席归因：缺席文案必须说得清；
// 3) 空文案；4) 错误态点名；
// 5) 页面注册表：SOURCES 与 list() 互相覆盖；
// 6) 入口一致性：manifest 页面文件与 SOURCES.file 对齐。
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
/** 从页面文件里读出它自报的全局名（root.LonShaXxx = factory() / globalThis.LonShaXxx）。 */
function globalNameOf(file) {
    const txt = read(file);
    const m = txt.match(/(?:root|globalThis)\.(LonSha\w+)\s*=/);
    assert.ok(m, file + ' 必须自报全局名');
    return m[1];
}
const MAN = JSON.parse(read('manifest.json'));
const PAGE_FILES = MAN.extra_js.filter((f) => /-page\.js$/.test(f));
const BASE = [
    ['player-page-kit.js', 'LonShaPlayerPageKit'],
    ['player-faces-store.js', 'LonShaPlayerFacesStore']
];
function loadCore(withProbePages) {
    const files = BASE.concat([['player-page-registry.js', 'LonShaPlayerPageRegistry']]);
    if (withProbePages) {
        files.push(['export-migration-page.js', 'LonShaExportMigrationPage']);
        files.push(['archive-isolation-page.js', 'LonShaArchiveIsolationPage']);
    }
    files.push(['page-governance-page.js', 'LonShaPageGovernancePage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        R: win.LonShaPlayerPageRegistry,
        page: win.LonShaPageGovernancePage
    };
}
/** 注册表自报的 (global, file) 对——用来按宿主口径把 SOURCES 的文件全装齐。 */
function registryEntries() {
    const txt = read('player-page-registry.js');
    return [...txt.matchAll(/global: '(\w+)', file: '([^']+)'/g)].map((m) => ({ global: m[1], file: m[2] }));
}
function gname(file, fallback) {
    try { return globalNameOf(file); } catch (e) { return fallback; }
}
function loadAllPages() {
    const files = BASE.slice();
    const seen = new Set(files.map((f) => f[0]));
    const add = (file, global) => {
        if (seen.has(file)) return;
        seen.add(file);
        files.push([file, gname(file, global)]);
    };
    add('player-page-registry.js', 'LonShaPlayerPageRegistry');
    registryEntries().forEach((e) => add(e.file, e.global));
    PAGE_FILES.forEach((f) => add(f, gname(f)));
    add('page-governance-page.js', 'LonShaPageGovernancePage');
    const win = makeWin(files);
    return { win, kit: win.LonShaPlayerPageKit, R: win.LonShaPlayerPageRegistry, page: win.LonShaPageGovernancePage };
}
function plugin(src, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.engine = { pageGovernance: src };
    return p;
}

test('BA11-1 页面挂载与治理面', () => {
    const { page } = loadCore();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q11.plan, 'L29-BA11');
    assert.equal(page.PAGES.Q11.engine.global, 'LonShaPageGovernancePage');
});

test('BA11-2 无源与缺注册表都判 absent', () => {
    const { page } = loadCore();
    assert.equal(page.buildView(null).reason, 'source-absent');
    const noReg = makeWin(BASE.concat([['page-governance-page.js', 'LonShaPageGovernancePage']]));
    const v = noReg.LonShaPageGovernancePage.buildView(plugin({ probes: [] }));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'registry-kernel-absent');
});

test('BA11-3 缺席样本真走注册表并带归因', () => {
    const { page } = loadCore(true);
    const v = page.buildView(plugin({ probes: [{ id: 'Q6', face: 'absent', plugin: null }] }));
    const row = v.sections.pages.rows[0];
    assert.equal(row.expect, 'absent');
    assert.equal(row.actual, 'absent');
    assert.equal(row.ok, '一致');
    assert.equal(v.sections.absence.face, 'ok');
    assert.equal(v.sections.absence.rows[0].ok, '有归因');
});

test('BA11-4 抛错插件必须落到 error 面并被点名', () => {
    const { page } = loadCore(true);
    const thrower = { get engine() { throw new Error('boom'); } };
    const v = page.buildView(plugin({ probes: [{ id: 'Q6', face: 'error', plugin: thrower }] }));
    const row = v.sections.pages.rows[0];
    assert.equal(row.actual, 'error');
    assert.equal(row.ok, '一致');
    assert.equal(v.sections.errorFace.face, 'ok');
    assert.match(v.sections.errorFace.rows[0].text, /boom/);
});

test('BA11-5 缺样本的面记未探测，不算通过', () => {
    const { page } = loadCore(true);
    const v = page.buildView(plugin({ probes: [{ id: 'Q6', face: 'absent', plugin: null }] }));
    const emptyRow = v.sections.fourStates.rows.filter((r) => r.face === 'empty')[0];
    assert.equal(emptyRow.state, '未探测');
    assert.equal(emptyRow.samples, 0);
    assert.deepEqual(v.summary.unprobed, ['empty', 'error']);
    assert.equal(v.sections.fourStates.face, 'partial');
    assert.match(v.sections.fourStates.text, /这些面没有样本/);
});

test('BA11-6 空态文案比对：有文案才通过', () => {
    const { page, R } = loadCore(true);
    const v = page.buildView(plugin({ probes: [{ id: 'Q6', face: 'empty', plugin: null }] }));
    /* Q6 在无源时是 absent，不是 empty：期望面与实际面不一致必须被抓住 */
    const row = v.sections.pages.rows[0];
    assert.notEqual(row.ok, '一致');
    assert.equal(v.sections.emptyCopy.rows[0].ok, '有文案');
    assert.equal(typeof R.model, 'function');
});

test('BA11-7 无样本时四态/缺席/空态/错误全部判 absent 而不是 ok', () => {
    const { page } = loadCore();
    const v = page.buildView(plugin({ probes: [] }));
    assert.equal(v.sections.fourStates.face, 'absent');
    assert.equal(v.sections.absence.face, 'absent');
    assert.equal(v.sections.emptyCopy.face, 'absent');
    assert.equal(v.sections.errorFace.face, 'absent');
    assert.match(v.sections.fourStates.text, /不是「四态齐全」/);
});

test('BA11-8 注册表：加载全部页面后 SOURCES 全部产页', () => {
    const { page, R } = loadAllPages();
    const keys = Object.keys(R.SOURCES).filter((k) => k !== 'kit');
    assert.ok(keys.length >= 18, '至少 18 个页面来源');
    const v = page.buildView(plugin({ probes: [] }));
    const rows = v.sections.registry.rows;
    assert.equal(rows.filter((r) => r.metric === '来源没产页')[0].value, '无');
    assert.equal(v.sections.registry.face, 'ok');
    assert.ok(v.summary.pages >= 18, '每来源至少一页');
});

test('BA11-9 注册表：部分加载时必须点名未产页的来源', () => {
    const { page } = loadCore(true);
    const v = page.buildView(plugin({ probes: [] }));
    const val = v.sections.registry.rows.filter((r) => r.metric === '来源没产页')[0].value;
    assert.notEqual(val, '无');
    assert.equal(v.sections.registry.face, 'error');
});

test('BA11-10 期望页缺失与多余页分别点名', () => {
    const { page } = loadAllPages();
    const v = page.buildView(plugin({ probes: [], expectIds: ['Q6', 'Q99'] }));
    const rows = v.sections.registry.rows;
    assert.match(rows.filter((r) => r.metric === '期望缺页')[0].value, /Q99/);
    assert.notEqual(rows.filter((r) => r.metric === '多余页')[0].value, '无');
    assert.equal(v.sections.registry.face, 'error');
});

/** 从 optional-engine-registry.js 里读出另一条装载链登记的文件清单（不手抄）。 */
function altChainsFromRepo() {
    const txt = read('optional-engine-registry.js');
    const files = [...txt.matchAll(/\['[\w.]+',\s*'([^']+\.js)'\]/g)].map((m) => m[1]);
    assert.ok(files.length > 0, '手里必须有旁链清单');
    return [{ name: 'optional-engine-registry', files }];
}
const ALT = altChainsFromRepo();
test('BA11-11 入口一致性：全量 manifest 与注册表对齐（旁链单列）', () => {
    const { page, R } = loadAllPages();
    const v = page.buildView(plugin({ probes: [], manifestFiles: MAN.extra_js, altChains: ALT }));
    const rows = v.sections.entry.rows;
    assert.equal(rows.filter((r) => r.metric === '入口有登记无')[0].value, '无');
    assert.equal(rows.filter((r) => r.metric === '登记有入口无')[0].value, '无');
    assert.match(rows.filter((r) => r.metric === '旁链已登记')[0].value, /memory-checkup-page\.js\(optional-engine-registry\)/);
    assert.equal(v.sections.entry.face, 'partial');
    assert.match(v.sections.entry.text, /单表未收口，记半包/);
    assert.deepEqual(v.summary.sidePages, ['memory-checkup-page.js']);
    assert.equal(v.summary.blockers.length, 0);
    assert.equal(Object.keys(R.SOURCES).filter((k) => k !== 'kit').length + 0 >= 18, true);
});
test('BA11-11b 不交旁链清单时，来历不明的页面必须列红', () => {
    const { page } = loadAllPages();
    const v = page.buildView(plugin({ probes: [], manifestFiles: MAN.extra_js }));
    assert.match(v.sections.entry.rows.filter((r) => r.metric === '入口有登记无')[0].value, /memory-checkup-page\.js/);
    assert.equal(v.sections.entry.face, 'error');
    assert.equal(v.sections.entry.rows.filter((r) => r.metric === '旁链已登记')[0].value, '无');
    assert.ok(v.summary.blockers.indexOf('memory-checkup-page.js') >= 0);
});

test('BA11-12 入口少一个文件必须点名', () => {
    const { page } = loadAllPages();
    const files = MAN.extra_js.filter((f) => f !== 'export-migration-page.js');
    const v = page.buildView(plugin({ probes: [], manifestFiles: files }));
    const row = v.sections.entry.rows.filter((r) => r.metric === '登记有入口无')[0];
    assert.match(row.value, /export-migration-page\.js/);
    assert.equal(v.sections.entry.face, 'error');
});

test('BA11-13 没给 manifest 时入口一致性判 absent', () => {
    const { page } = loadAllPages();
    const v = page.buildView(plugin({ probes: [] }));
    assert.equal(v.sections.entry.face, 'absent');
    assert.match(v.sections.entry.text, /不冒充一致/);
});

test('BA11-14 治理读数落盘', async () => {
    const { page, store } = loadCore(true);
    const p = plugin({ probes: [{ id: 'Q6', face: 'absent', plugin: null }] });
    const r = await page.PAGES.Q11.run(p, 'save-report');
    assert.equal(r.ok, true);
    const rec = store.read(p, 'Q11');
    assert.equal(rec.report.probes, 1);
    assert.equal(rec.report.probesOk, 1);
    assert.deepEqual(rec.report.unprobed, ['empty', 'error']);
});

test('BA11-15 阻塞项落盘且仍标未修', async () => {
    const { page, store } = loadCore(true);
    const p = plugin({ probes: [{ id: 'Q6', face: 'empty', plugin: null }] });
    const r = await page.PAGES.Q11.run(p, 'save-blockers');
    assert.equal(r.ok, true);
    assert.equal(r.stillOpen, true);
    const rec = store.read(p, 'Q11');
    assert.equal(rec.blockers.stillOpen, true);
    assert.ok(rec.blockers.count >= 1);
});

test('BA11-16 无阻塞项时点名拒绝', async () => {
    const { page } = loadAllPages();
    const r = await page.PAGES.Q11.run(plugin({ probes: [], manifestFiles: MAN.extra_js, altChains: ALT }), 'save-blockers');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'no-blockers');
});

test('BA11-17 失败自证与未知动作', async () => {
    const { page } = loadCore(true);
    const p = plugin({ probes: [] }, { storage: { save() { return false; } } });
    const r = await page.PAGES.Q11.run(p, 'save-report');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal((await page.PAGES.Q11.run(plugin({ probes: [] }), 'nope')).reason, 'unknown-action');
});

test('BA11-18 四态与注册表接线', () => {
    const { page, kit } = loadAllPages();
    assert.equal(page.PAGES.Q11.read({ kit, plugin: null }).face, 'absent');
    assert.deepEqual(kit.judgeModel(page.PAGES.Q11.read({ kit, plugin: plugin({ probes: [], manifestFiles: MAN.extra_js }) })), []);
    assert.deepEqual(kit.judgeModel(page.PAGES.Q11.read({ kit, plugin: plugin({ probes: [] }) })), []);
    const src = read('player-page-registry.js');
    assert.match(src, /global: 'LonShaPageGovernancePage', file: 'page-governance-page\.js'/);
    assert.match(src, /'a11y', 'gov'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
    assert.ok(MAN.extra_js.indexOf('page-governance-page.js') >= 0, 'page-governance-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});