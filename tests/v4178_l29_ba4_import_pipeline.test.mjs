// tests/v4178_l29_ba4_import_pipeline.test.mjs - L29-BA4 导入管线（六件成对）
// 1) 世界书导入走 memory-portability.fromWorldbook；
// 2) 外部包导入走 fromForeignPack；
// 3) 格式校验走 verify(payload, checksum)，不匹配点名拒绝；
// 4) 版本兼容走 memory-migrate-pack.verifyPack，坏包点名原因；
// 5) 映射预演走 reconcile，五档计数与待裁决数；
// 6) 点名拒绝把 malformed/empty/mismatch/rejected/conflict 分列；
// 页面四态、judgeModel、save-preview 落盘与失败自证。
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
const KERNELS = [
    ['memory-portability.js', 'LonShaMemoryPortability'],
    ['memory-migrate-pack.js', 'LonShaMigratePack']
];
const FULL = BASE.concat(KERNELS, [['import-pipeline-page.js', 'LonShaImportPipelinePage']]);

function load(files) {
    const win = makeWin(files || FULL);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        page: win.LonShaImportPipelinePage,
        P: win.LonShaMemoryPortability,
        M: win.LonShaMigratePack
    };
}

function validPack(M) {
    return M.packMemory({ source: { memories: { '阿明': { core: [{ id: 'cm_1', text: '店长', floor: 1 }] } } } });
}

function sources(P, M, over) {
    const payload = { a: 1 };
    const s = {
        worldbook: { entries: [{ uid: 'w1', key: ['阿明'], content: '阿明是店长' }] },
        foreignPack: { memories: [{ id: 'm1', text: '外部一条', character: '小夏' }] },
        existing: [{ id: 'm1', text: '旧文本', subject: '小夏', type: 'memory', time: '0' }],
        payload: payload,
        checksum: P.checksumOf(payload),
        pack: validPack(M)
    };
    return Object.assign(s, over || {});
}

function plugin(extra) {
    const p = Object.assign({}, extra || {});
    p.storage = { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    return p;
}

test('BA4-1 导出面与页面登记', () => {
    const { page } = load();
    assert.equal(typeof page.buildView, 'function');
    assert.ok(page.PAGES && page.PAGES.Q4 && page.PAGES.Q4.id === 'Q4');
});

test('BA4-2 无导入源判 absent，不冒充 empty', () => {
    const { page } = load();
    const v = page.buildView(plugin({}));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'sources-absent');
});

test('BA4-3 可移植内核缺席判 absent', () => {
    const { page } = load(BASE.concat([['import-pipeline-page.js', 'LonShaImportPipelinePage']]));
    const v = page.buildView(plugin({ engine: { importSources: { worldbook: { entries: [] } } } }));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'portability-kernel-absent');
});

test('BA4-4 世界书与外部包导入条目', () => {
    const { page, P, M } = load();
    const v = page.buildView(plugin({ engine: { importSources: sources(P, M) } }));
    assert.equal(v.face, 'ok');
    assert.equal(v.sections.worldbook.items, 1);
    assert.equal(v.sections.worldbook.rows[0].subject, '阿明');
    assert.equal(v.sections.foreignPack.items, 1);
    assert.equal(v.sections.foreignPack.rows[0].subject, '小夏');
});

test('BA4-5 格式校验：匹配通过，不匹配点名拒绝', () => {
    const { page, P, M } = load();
    const ok = page.buildView(plugin({ engine: { importSources: sources(P, M) } }));
    assert.equal(ok.sections.checksum.face, 'ok');
    assert.equal(ok.summary.checksumOk, true);
    const bad = page.buildView(plugin({ engine: { importSources: sources(P, M, { checksum: 'fnv1a:deadbeef' }) } }));
    assert.equal(bad.sections.checksum.face, 'mismatch');
    assert.ok(bad.sections.rejection.rows.some((r) => r.reason === 'checksum-mismatch'));
});

test('BA4-6 版本兼容：好包兼容，坏包点名 bad-format', () => {
    const { page, P, M } = load();
    const ok = page.buildView(plugin({ engine: { importSources: sources(P, M) } }));
    assert.equal(ok.sections.version.face, 'ok');
    assert.equal(ok.summary.versionOk, true);
    const bad = page.buildView(plugin({ engine: { importSources: sources(P, M, { pack: { format: 'x' } }) } }));
    assert.equal(bad.sections.version.face, 'rejected');
    assert.equal(bad.sections.version.reason, 'bad-format');
    assert.ok(bad.sections.rejection.rows.some((r) => r.source === 'pack' && r.reason === 'bad-format'));
});

test('BA4-7 映射预演五档计数与待裁决', () => {
    const { page, P, M } = load();
    const v = page.buildView(plugin({ engine: { importSources: sources(P, M) } }));
    const c = v.sections.mapping.counts;
    assert.equal(c.insert, 1);
    assert.equal(c.conflict, 1);
    assert.equal(v.sections.mapping.needsHuman, 1);
    assert.ok(v.sections.rejection.rows.some((r) => r.reason === 'conflict:m1'));
});

test('BA4-8 坏世界书点名 worldbook-not-object', () => {
    const { page, P, M } = load();
    const v = page.buildView(plugin({ engine: { importSources: sources(P, M, { worldbook: 'not-object' }) } }));
    assert.equal(v.sections.worldbook.face, 'error');
    assert.ok(v.sections.rejection.rows.some((r) => r.source === 'worldbook' && r.reason === 'worldbook-not-object'));
});

test('BA4-9 页面四态与 judgeModel', () => {
    const { page, kit, P, M } = load();
    assert.equal(page.PAGES.Q4.read({ kit, plugin: null }).face, 'absent');
    assert.equal(page.PAGES.Q4.read({ kit, plugin: plugin({}) }).face, 'absent');
    const model = page.PAGES.Q4.read({ kit, plugin: plugin({ engine: { importSources: sources(P, M) } }) });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    assert.equal(model.actions.length, 1);
});

test('BA4-10 save-preview 落盘与失败自证', async () => {
    const { page, store, P, M } = load();
    const p = plugin({ engine: { importSources: sources(P, M) } });
    const res = await page.PAGES.Q4.run(p, 'save-preview');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    assert.equal(store.read(p, 'Q4').preview.summary.insert, 1);
    const bad = plugin({ engine: { importSources: sources(P, M) } });
    bad.storage = { save() { return false; } };
    const failed = await page.PAGES.Q4.run(bad, 'save-preview');
    assert.equal(failed.ok, false);
    assert.equal(failed.persisted, false);
    assert.equal(failed.reason, 'save-returned-false');
});

test('BA4-11 注册表接线：Q4 进清单且来源 imp', () => {
    const win = makeWin(FULL.concat([['player-page-registry.js', 'LonShaPlayerPageRegistry']]));
    const reg = win.LonShaPlayerPageRegistry;
    assert.ok(reg.list().map((p) => p.id).includes('Q4'));
    assert.equal(reg.get('Q4').source, 'imp');
    assert.equal(reg.SOURCES.imp.file, 'import-pipeline-page.js');
});