// tests/v4179_l29_ba5_import_adjudication.test.mjs - L29-BA5 导入裁决（六件成对）
// 1) 五档判定 add/conflict/identical/unrecognized/tombstoned；
// 2) 冲突预览逐行；
// 3) 逐行动作 decisionsApplied；
// 4) 批量策略一次套全部冲突；
// 5) 执行回执 report；
// 6) 整批撤销点与 undo 恢复；
// 页面四态、judgeModel、失败自证、注册表接线。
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
    ['memory-migrate-pack.js', 'LonShaMigratePack'],
    ['import-adjudication-page.js', 'LonShaImportAdjudicationPage']
]);

function load(files) {
    const win = makeWin(files || FULL);
    return { win, kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore, page: win.LonShaImportAdjudicationPage, M: win.LonShaMigratePack };
}

function fixture(M) {
    const pack = M.packMemory({ source: { memories: { '阿明': { core: [
        { id: 'cm_1', text: '新文本', floor: 1 },
        { id: 'cm_2', text: '新增', floor: 2 }
    ] } } } });
    const local = { memories: { '阿明': { core: [{ id: 'cm_1', text: '旧文本', floor: 1 }], recent: [] } }, tombstones: {} };
    return { pack, local };
}

function plugin(extra) {
    const p = Object.assign({}, extra || {});
    p.storage = { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    return p;
}

function plugWith(extra) {
    const p = plugin(extra);
    return p;
}

test('BA5-1 导出面与页面登记', () => {
    const { page } = load();
    assert.equal(typeof page.buildView, 'function');
    assert.ok(page.PAGES && page.PAGES.Q5 && page.PAGES.Q5.id === 'Q5');
});

test('BA5-2 无裁决源判 absent', () => {
    const { page } = load();
    const v = page.buildView(plugin({}));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'source-absent');
});

test('BA5-3 内核缺席判 absent', () => {
    const { page } = load(BASE.concat([['import-adjudication-page.js', 'LonShaImportAdjudicationPage']]));
    const v = page.buildView(plugin({ engine: { importAdjudication: { pack: {}, local: {} } } }));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'migrate-kernel-absent');
});

test('BA5-4 五档判定与冲突预览', () => {
    const { page, M } = load();
    const f = fixture(M);
    const v = page.buildView(plugin({ engine: { importAdjudication: { pack: f.pack, local: f.local } } }));
    assert.equal(v.face, 'ok');
    const add = v.sections.verdicts.rows.find((r) => r.verdict === 'add');
    const conflict = v.sections.verdicts.rows.find((r) => r.verdict === 'conflict');
    assert.equal(add.count, 1);
    assert.equal(conflict.count, 1);
    assert.equal(v.sections.conflicts.rows[0].id, 'cm_1');
});

test('BA5-5 批量策略 keep-local：逐行动作与回执', async () => {
    const { page, store, M } = load();
    const f = fixture(M);
    const p = plugWith({ engine: { importAdjudication: { pack: f.pack, local: f.local } } });
    const res = await page.PAGES.Q5.run(p, 'apply-policy', 'keep-local');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    const saved = store.read(p, 'Q5');
    assert.equal(saved.receipt.policy, 'keep-local');
    assert.equal(saved.receipt.decisionsApplied.length, 1);
    assert.equal(saved.receipt.decisionsApplied[0].decision, 'keep-local');
    assert.equal(saved.receipt.report.keptLocal, 1);
    assert.ok(saved.undo && saved.undo.local, '真写入后必须留撤销点');
});

test('BA5-6 批量策略 use-pack：替换计数与 receipt', async () => {
    const { page, store, M } = load();
    const f = fixture(M);
    const p = plugWith({ engine: { importAdjudication: { pack: f.pack, local: f.local } } });
    const res = await page.PAGES.Q5.run(p, 'apply-policy', 'use-pack');
    assert.equal(res.ok, true);
    const saved = store.read(p, 'Q5');
    assert.equal(saved.receipt.report.replaced, 1);
    assert.equal(saved.receipt.report.written, 2);
});

test('BA5-7 整批撤销：undo 恢复上一份本地状态并清空撤销点', async () => {
    const { page, store, M } = load();
    const f = fixture(M);
    const p = plugWith({ engine: { importAdjudication: { pack: f.pack, local: f.local } } });
    await page.PAGES.Q5.run(p, 'apply-policy', 'use-pack');
    const undoRes = await page.PAGES.Q5.run(p, 'undo');
    assert.equal(undoRes.ok, true);
    assert.equal(undoRes.persisted, true);
    const restored = store.read(p, 'Q5').restored;
    assert.deepEqual(restored.local, f.local);
    const second = await page.PAGES.Q5.run(p, 'undo');
    assert.equal(second.ok, false);
    assert.equal(second.reason, 'no-undo-point');
});

test('BA5-8 非法策略点名拒绝', async () => {
    const { page, M } = load();
    const f = fixture(M);
    const p = plugWith({ engine: { importAdjudication: { pack: f.pack, local: f.local } } });
    const res = await page.PAGES.Q5.run(p, 'apply-policy', 'nuke');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'bad-policy');
});

test('BA5-9 页面四态与 judgeModel', () => {
    const { page, kit, M } = load();
    assert.equal(page.PAGES.Q5.read({ kit, plugin: null }).face, 'absent');
    assert.equal(page.PAGES.Q5.read({ kit, plugin: plugin({}) }).face, 'absent');
    const f = fixture(M);
    const model = page.PAGES.Q5.read({ kit, plugin: plugWith({ engine: { importAdjudication: { pack: f.pack, local: f.local } } }) });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    assert.equal(model.actions.length, 2);
});

test('BA5-10 写失败自证 save=false', async () => {
    const { page, M } = load();
    const f = fixture(M);
    const p = plugWith({ engine: { importAdjudication: { pack: f.pack, local: f.local } } });
    p.storage = { save() { return false; } };
    const res = await page.PAGES.Q5.run(p, 'apply-policy', 'keep-local');
    assert.equal(res.ok, false);
    assert.equal(res.persisted, false);
    assert.equal(res.reason, 'save-returned-false');
});

test('BA5-11 注册表接线：Q5 来源 ia', () => {
    const win = makeWin(FULL.concat([['player-page-registry.js', 'LonShaPlayerPageRegistry']]));
    const reg = win.LonShaPlayerPageRegistry;
    assert.ok(reg.list().map((p) => p.id).includes('Q5'));
    assert.equal(reg.get('Q5').source, 'ia');
    assert.equal(reg.SOURCES.ia.file, 'import-adjudication-page.js');
});