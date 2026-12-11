// tests/v4180_l29_ba6_export_migration.test.mjs - L29-BA6 导出与迁移（六件成对）
// 1) checksum：同内容同哈希、改一条即变；
// 2) 分卷：按 maxItems 切分且每卷独立 checksum；
// 3) 恢复预检：checksum 判定 + verifyPack 版本判定双闸，任一失败即 rejected；
// 4) 空槽演练：exportPack([]) 必须给 empty 且仍带 checksum；
// 5) 回滚点：write 动作真落盘，可读回；
// 6) 清单：count / version / checksum 三列。
// 另测页面四态、失败自证、注册表接线。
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
    ['memory-portability.js', 'LonShaMemoryPortability'],
    ['memory-migrate-pack.js', 'LonShaMigratePack'],
    ['export-migration-page.js', 'LonShaExportMigrationPage']
]);

function load(files) {
    const win = makeWin(files || FULL);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        page: win.LonShaExportMigrationPage,
        P: win.LonShaMemoryPortability,
        M: win.LonShaMigratePack
    };
}
function items(n) {
    const out = [];
    for (let i = 1; i <= n; i++) out.push({ id: 'm_' + i, subject: '阿明', text: '第 ' + i + ' 条', layer: 'core' });
    return out;
}
function plugin(source, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.exportSource = source;
    return p;
}

test('BA6-1 页面挂载与导出面', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(typeof page.buildView, 'function');
    assert.equal(page.PAGES.Q6.id, 'Q6');
    assert.equal(page.PAGES.Q6.plan, 'L29-BA6');
    assert.equal(page.PAGES.Q6.engine.global, 'LonShaExportMigrationPage');
});

test('BA6-2 无导出源判 absent 而非 empty', () => {
    const { page } = load();
    const v = page.buildView(null);
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'source-absent');
    assert.match(v.text, /不是「没有可导出条目」/);
});

test('BA6-3 缺 portability 内核判 absent', () => {
    const { page } = load(BASE.concat([['export-migration-page.js', 'LonShaExportMigrationPage']]));
    const v = page.buildView(plugin({ items: items(2) }));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'portability-kernel-absent');
});

test('BA6-4 checksum 同内容同哈希，改一条即变', () => {
    const { page } = load();
    const a = page.buildView(plugin({ items: items(3) }));
    const b = page.buildView(plugin({ items: items(3) }));
    assert.equal(a.face, 'ok');
    assert.equal(a.sections.checksum.face, 'ok');
    assert.match(a.sections.checksum.checksum, /^fnv1a:/);
    assert.equal(a.sections.checksum.checksum, b.sections.checksum.checksum);
    const c = page.buildView(plugin({ items: [{ id: 'm_1', subject: '阿明', text: '换掉', layer: 'core' }] }));
    assert.notEqual(a.sections.checksum.checksum, c.sections.checksum.checksum);
});

test('BA6-5 分卷按 maxItems 切分且每卷独立 checksum', () => {
    const { page } = load();
    const v = page.buildView(plugin({ items: items(11), maxItems: 5 }));
    const rows = v.sections.volumes.rows;
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map(r => r.count), [5, 5, 1]);
    const sums = rows.map(r => r.checksum);
    sums.forEach(s => assert.match(s, /^fnv1a:/));
    assert.equal(new Set(sums).size, 3, '三卷内容不同，checksum 必须互不相同');
    assert.equal(v.summary.volumes, 3);
});

test('BA6-6 maxItems 非法值时退化为单卷且不除零', () => {
    const { page } = load();
    const v = page.buildView(plugin({ items: items(3), maxItems: 0 }));
    assert.equal(v.sections.volumes.rows.length, 1);
    assert.equal(v.sections.volumes.rows[0].count, 3);
});

test('BA6-7 恢复预检通过：checksum 与 verifyPack 双闸都过', () => {
    const { page, P, M } = load();
    const src = items(3);
    const pack = P.exportPack(src, { version: 1 });
    const real = M.packMemory({ source: { memories: { '阿明': { core: src.map((x, i) => ({ id: x.id, text: x.text, floor: i + 1 })) } } } });
    const v = page.buildView(plugin({ items: src, restore: { payload: pack.payload, checksum: pack.checksum, pack: real } }));
    assert.equal(v.sections.restore.face, 'ok');
    assert.equal(v.sections.restore.checksumOk, true);
    assert.equal(v.sections.restore.versionOk, true);
    assert.equal(v.summary.restoreOk, true);
});

test('BA6-8 恢复预检拒绝：payload 被改则 checksum 不过', () => {
    const { page, P } = load();
    const src = items(2);
    const pack = P.exportPack(src, { version: 1 });
    const tampered = JSON.parse(JSON.stringify(pack.payload));
    tampered.items[0].text = '被改过的文本';
    const v = page.buildView(plugin({ items: src, restore: { payload: tampered, checksum: pack.checksum } }));
    assert.equal(v.sections.restore.checksumOk, false);
    assert.equal(v.sections.restore.face, 'rejected');
    assert.equal(v.summary.restoreOk, false);
    assert.match(v.sections.restore.text, /拒绝恢复/);
});

test('BA6-9 恢复预检拒绝：包格式不符由 verifyPack 点名', () => {
    const { page, P } = load();
    const src = items(2);
    const pack = P.exportPack(src, { version: 1 });
    const v = page.buildView(plugin({ items: src, restore: { payload: pack.payload, checksum: pack.checksum, pack: { format: 'not-a-pack' } } }));
    assert.equal(v.sections.restore.versionOk, false);
    assert.match(v.sections.restore.versionReason, /format/);
    assert.equal(v.sections.restore.face, 'rejected');
});

test('BA6-10 未提供恢复数据判 absent，不冒充已验证', () => {
    const { page } = load();
    const v = page.buildView(plugin({ items: items(2) }));
    assert.equal(v.sections.restore.face, 'absent');
    assert.equal(v.summary.restoreOk, null);
    assert.match(v.sections.restore.text, /不冒充已验证/);
});

test('BA6-11 空槽演练：空列表仍给 empty + checksum', () => {
    const { page } = load();
    const v = page.buildView(plugin({ items: [] }));
    assert.equal(v.sections.drill.face, 'ok');
    assert.equal(v.sections.drill.emptyFace, 'empty');
    assert.match(v.sections.drill.checksum, /^fnv1a:/);
    assert.equal(v.sections.manifest.face, 'empty');
    assert.equal(v.summary.items, 0);
});

test('BA6-12 回滚点写动作真落盘并可读回', async () => {
    const { page } = load();
    const p = plugin({ items: items(4) });
    const before = page.buildView(p);
    assert.equal(before.sections.rollback.face, 'empty');
    const r = await page.PAGES.Q6.run(p, 'save-rollback');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    const after = page.buildView(p);
    assert.equal(after.sections.rollback.face, 'ok');
    const sum = after.sections.rollback.rows.find(x => x.metric === 'checksum').value;
    assert.equal(sum, before.sections.checksum.checksum);
    assert.equal(after.summary.rollback, true);
});

test('BA6-13 空槽演练写动作落盘可读回', async () => {
    const { page, store } = load();
    const p = plugin({ items: items(0) });
    const r = await page.PAGES.Q6.run(p, 'drill-empty');
    assert.equal(r.ok, true);
    const rec = store.read(p, 'Q6');
    assert.ok(rec && rec.drill);
    assert.equal(rec.drill.face, 'empty');
    assert.match(rec.drill.checksum, /^fnv1a:/);
});

test('BA6-14 失败自证：storage 存不住就不许报 persisted', async () => {
    const { page } = load();
    const p = plugin({ items: items(2) }, { storage: { save() { return false; } } });
    const r = await page.PAGES.Q6.run(p, 'save-rollback');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
});

test('BA6-15 未知动作与缺件点名', async () => {
    const { page } = load();
    const p = plugin({ items: items(1) });
    const r1 = await page.PAGES.Q6.run(p, 'nope');
    assert.equal(r1.reason, 'unknown-action');
    const r2 = await page.PAGES.Q6.run(p, '');
    assert.equal(r2.reason, 'unknown-action');
    const r3 = await page.PAGES.Q6.run(null, 'save-rollback');
    assert.equal(r3.reason, 'plugin-absent');
    const r4 = await page.PAGES.Q6.run(plugin(null), 'save-rollback');
    assert.equal(r4.reason, 'source-absent');
});

test('BA6-16 页面四态经 kit 判定一致', () => {
    const { page, kit } = load();
    assert.equal(page.PAGES.Q6.read({ kit, plugin: null }).face, 'absent');
    assert.equal(page.PAGES.Q6.read({ kit, plugin: plugin(null) }).face, 'absent');
    const model = page.PAGES.Q6.read({ kit, plugin: plugin({ items: items(2), maxItems: 2 }) });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), [], '完整模型不得被 judgeModel 挑出问题');
    assert.ok(model.sections.length >= 6, '六件必须在板块里逐块可见');
    const emptyModel = page.PAGES.Q6.read({ kit, plugin: plugin({ items: [] }) });
    assert.equal(emptyModel.face, 'ok');
    assert.deepEqual(kit.judgeModel(emptyModel), []);
    assert.equal(kit.blank('absent', '导出', 'x').face, 'absent');
});

test('BA6-17 注册表接线：SOURCES.em 与 list() 含 Q6', () => {
    const src = read('player-page-registry.js');
    assert.match(src, /global: 'LonShaExportMigrationPage', file: 'export-migration-page\.js'/);
    assert.match(src, /'ia', 'em'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.includes('export-migration-page.js'), 'manifest.extra_js 必须装载本页');
    const idx = man.extra_js.indexOf('export-migration-page.js');
    /* [老化钉子] 原来钉「新页必须追加在末尾」——后面每个包都会把它顶掉，于是永久红。
     * 改成钉「在清单里」，顺序交给 manifest 自己的装载语义。 */
    assert.ok(idx >= 0, 'export-migration-page.js must stay in extra_js');
});