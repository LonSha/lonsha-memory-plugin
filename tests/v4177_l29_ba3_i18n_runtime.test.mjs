// tests/v4177_l29_ba3_i18n_runtime.test.mjs - L29-BA3 双语运行时（六件成对）
// 1) 语言切换：switch 动作，未知语言点名拒绝；
// 2) 回退链：current -> fallback 两级显式；
// 3) 缺键标记：t() 返回 [[missing:lang:key]]，不冒充文案；
// 4) 键清单：每个语言包扁平键数；
// 5) 持久化选择：存档选择优先于运行时默认，来源如实标注；
// 6) 缺口导出：export-gaps 把缺键写成清单；
// 页面四态、judgeModel、写动作落盘与失败自证。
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
    ['i18n-runtime.js', 'LonShaI18nRuntime'],
    ['i18n-runtime-page.js', 'LonShaI18nRuntimePage']
]);

function load(files) {
    const win = makeWin(files || FULL);
    return { win, kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore, page: win.LonShaI18nRuntimePage };
}

const PACKS = {
    zh: { hello: '你好', only_zh: '只有中文', empty_key: '' },
    en: { hello: 'hi', only_en: 'only english', shared_blank: '' }
};

function plugin(extra) {
    const p = Object.assign({}, extra || {});
    p.engine = Object.assign({ i18nPacks: PACKS, i18nLang: 'zh' }, p.engine || {});
    p.storage = { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    return p;
}

test('BA3-1 导出面与页面登记', () => {
    const { page } = load();
    assert.equal(typeof page.buildView, 'function');
    assert.ok(page.PAGES && page.PAGES.Q3 && page.PAGES.Q3.id === 'Q3');
});

test('BA3-2 无语言包判 absent，不冒充 empty', () => {
    const { page } = load();
    const v = page.buildView(plugin({ engine: { i18nPacks: null } }));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'packs-absent');
});

test('BA3-3 运行时内核缺席判 absent', () => {
    const { page } = load(BASE.concat([['i18n-runtime-page.js', 'LonShaI18nRuntimePage']]));
    const v = page.buildView(plugin());
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'runtime-kernel-absent');
});

test('BA3-4 状态与回退链：两级显式', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    assert.equal(v.face, 'ok');
    assert.equal(v.lang, 'zh');
    assert.equal(v.fallback, 'en');
    assert.equal(v.sections.status.rows[0].source, 'engine');
    assert.equal(v.sections.chain.rows.length, 2);
    assert.equal(v.sections.chain.rows[1].role, 'fallback');
});

test('BA3-5 缺键三分与标记带语言键名', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const keys = v.sections.missing.rows.map((r) => r.key);
    assert.ok(keys.includes('only_en'), '当前缺 only_en');
    assert.ok(keys.includes('shared_blank'), '当前缺 shared_blank');
    assert.ok(keys.includes('only_zh'), '回退缺 only_zh');
    assert.equal(v.sections.missing.probe, '[[missing:zh:__probe_missing__]]');
});

test('BA3-6 键清单：每语言扁平键数', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const zh = v.sections.inventory.rows.find((r) => r.lang === 'zh');
    const en = v.sections.inventory.rows.find((r) => r.lang === 'en');
    assert.equal(zh.keys, 3);
    assert.equal(en.keys, 3);
});

test('BA3-7 持久化选择：存档优先，来源标注 store', async () => {
    const { page, store } = load();
    const p = plugin();
    const before = page.buildView(p);
    assert.equal(before.sections.persisted.face, 'empty');
    const res = await page.PAGES.Q3.run(p, 'switch', 'en');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    assert.equal(store.read(p, 'Q3').lang, 'en');
    const after = page.buildView(p);
    assert.equal(after.lang, 'en');
    assert.equal(after.sections.status.rows[0].source, 'store');
    assert.equal(after.sections.persisted.face, 'ok');
});

test('BA3-8 未知语言切换点名拒绝且不落盘', async () => {
    const { page, store } = load();
    const p = plugin();
    const res = await page.PAGES.Q3.run(p, 'switch', 'fr');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'unknown-lang');
    assert.equal(store.read(p, 'Q3'), null);
});

test('BA3-9 缺口导出写入缺键清单', async () => {
    const { page, store } = load();
    const p = plugin();
    const res = await page.PAGES.Q3.run(p, 'export-gaps');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    const keys = store.read(p, 'Q3').gapsExport.keys;
    assert.ok(keys.includes('only_en'));
    assert.ok(keys.includes('shared_blank'));
});

test('BA3-10 页面四态与 judgeModel', () => {
    const { page, kit } = load();
    assert.equal(page.PAGES.Q3.read({ kit, plugin: null }).face, 'absent');
    assert.equal(page.PAGES.Q3.read({ kit, plugin: plugin({ engine: { i18nPacks: null } }) }).face, 'absent');
    const model = page.PAGES.Q3.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    assert.equal(model.actions.length, 2);
});

test('BA3-11 写动作失败自证 save=false', async () => {
    const { page } = load();
    const p = plugin();
    p.storage = { save() { return false; } };
    const res = await page.PAGES.Q3.run(p, 'switch', 'en');
    assert.equal(res.ok, false);
    assert.equal(res.persisted, false);
    assert.equal(res.reason, 'save-returned-false');
});

test('BA3-12 注册表接线：Q3 进清单且来源 i18n', () => {
    const win = makeWin(FULL.concat([['player-page-registry.js', 'LonShaPlayerPageRegistry']]));
    const reg = win.LonShaPlayerPageRegistry;
    assert.ok(reg.list().map((p) => p.id).includes('Q3'));
    assert.equal(reg.get('Q3').source, 'i18n');
    assert.equal(reg.SOURCES.i18n.file, 'i18n-runtime-page.js');
});