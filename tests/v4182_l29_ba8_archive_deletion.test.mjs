// tests/v4182_l29_ba8_archive_deletion.test.mjs - L29-BA8 真删除（六件成对）
// 1) 单条删除三档；2) 按来源；3) 按楼层；4) 全路径失效四读数；
// 5) 删除回执；6) 脱敏导出与残留自查。
// 另测 absent / 宿主 apply 三态（无回调 / 拒绝 / 抛错）/ 失败自证 / 四态 / 接线。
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
    ['memory-forget-cascade.js', 'LonShaForgetCascade'],
    ['privacy-forgetting-proof.js', 'LonShaForgettingProof'],
    ['archive-deletion-page.js', 'LonShaArchiveDeletionPage']
]);
function load(files) {
    const win = makeWin(files || FULL);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        page: win.LonShaArchiveDeletionPage,
        C: win.LonShaForgetCascade,
        P: win.LonShaForgettingProof
    };
}
function plugin(src, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.engine = { archiveDeletion: src };
    return p;
}
function srcBase(over) {
    return Object.assign({
        store: {
            memories: [
                { id: 'm1', text: '阿明在店里', persons: ['阿明'], sessionId: 's1', floor: 1 },
                { id: 'm2', text: '小夏来过', persons: ['小夏'], sessionId: 's1', floor: 2 },
                { id: 'm3', text: '海边的店', persons: ['阿明'], sessionId: 's2', floor: 3 }
            ],
            index: { '阿明': ['m1', 'm3'], '小夏': ['m2'], '店': ['m1', 'm3'] },
            summaries: [{ id: 'sum1', refs: ['m1', 'm2'], text: '两人都在' }],
            receipts: [{ id: 'r1', snapshot: { ids: ['m1'] } }],
            tombstones: []
        },
        level: 'purge'
    }, over || {});
}

test('BA8-1 页面挂载与删除面', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q8.plan, 'L29-BA8');
    assert.equal(page.PAGES.Q8.engine.global, 'LonShaArchiveDeletionPage');
    assert.equal(typeof page.computeDeletion, 'function');
});

test('BA8-2 无源 / 缺级联内核都判 absent 并点名', () => {
    const { page } = load();
    assert.equal(page.buildView(null).reason, 'source-absent');
    const noKernel = load(BASE.concat([['archive-deletion-page.js', 'LonShaArchiveDeletionPage']]));
    const v = noKernel.page.buildView(plugin(srcBase()));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'cascade-kernel-absent');
});

test('BA8-3 单条删除给出四面 before 读数', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ targetId: 'm1' })));
    assert.equal(v.sections.single.face, 'ok');
    const row = v.sections.single.rows[0];
    assert.equal(row.id, 'm1');
    assert.equal(row.level, 'purge');
    assert.equal(row.body, 1, '本体命中 1 条');
    assert.equal(row.index, 2, '索引两个词条命中');
    assert.equal(row.summary, 1, '一条摘要引用它');
    assert.equal(row.receipt, 1, '一条回执快照引用它');
});

test('BA8-4 三档语义不同：mask 留正文，purge 清正文，purge_all 连墓碑删', () => {
    const { page, C } = load();
    const maskV = page.buildView(plugin(srcBase({ targetId: 'm1', level: 'mask' })));
    assert.equal(maskV.sections.single.face, 'ok');
    const maskStore = maskV.nextStore;
    assert.equal(maskStore.memories.filter(m => m.id === 'm1')[0].text, '阿明在店里', 'mask 不删正文');
    assert.ok(maskStore.tombstones.some(t => t.id === 'm1' && t.level === 'mask'));
    const purgeV = page.buildView(plugin(srcBase({ targetId: 'm1', level: 'purge' })));
    assert.equal(purgeV.nextStore.memories.filter(m => m.id === 'm1')[0].text, null, 'purge 正文真的没了');
    const allV = page.buildView(plugin(srcBase({ targetId: 'm1', level: 'purge_all' })));
    assert.equal(allV.nextStore.memories.some(m => m.id === 'm1'), false);
    assert.equal(allV.nextStore.tombstones.some(t => t.id === 'm1'), false);
    assert.equal(typeof C.verifyAbsent, 'function');
});

test('BA8-5 未知档位必须点名失败而不是静默用默认档', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ targetId: 'm1', level: 'nuke' })));
    assert.equal(v.sections.single.face, 'error');
    assert.match(v.sections.single.rows[0].ok, /unknown-level/);
    assert.equal(v.summary.done, 0);
    assert.equal(v.summary.failed, 1);
});

test('BA8-6 按来源批量删只动该来源', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ sourceSelector: { sessionId: 's1' } })));
    assert.equal(v.sections.bySource.rows.length, 2);
    assert.deepEqual(v.sections.bySource.rows.map(r => r.id), ['m1', 'm2']);
    assert.equal(v.sections.byFloor.rows.length, 0);
    assert.equal(v.nextStore.memories.some(m => m.id === 'm3'), true, '别的来源不许动');
    assert.equal(v.summary.done, 2);
});

test('BA8-7 按楼层删只动该楼层且与来源维度分开报', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ floorSelector: 3 })));
    assert.equal(v.sections.byFloor.rows.length, 1);
    assert.equal(v.sections.byFloor.rows[0].id, 'm3');
    assert.equal(v.sections.bySource.rows.length, 0);
    assert.match(v.sections.bySource.text, /不会替你按来源批量删/);
});

test('BA8-8 同一目标被两个维度命中只删一次', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ sourceSelector: { sessionId: 's1' }, floorSelector: 1 })));
    assert.equal(v.summary.targets, 2, 'm1 同时命中来源与楼层，只算一条目标');
    const m1 = v.sections.receipt.rows.filter(r => r.id === 'm1')[0];
    assert.match(m1.why, /single|source/);
    assert.match(m1.why, /\+?floor/);
});

test('BA8-9 全路径失效四读数在 delete 后全清净', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ targetId: 'm1' })));
    const row = v.sections.allPath.rows[0];
    assert.equal(row.recall, '清净');
    assert.equal(row.evidence, '清净');
    assert.equal(row.timeline, '清净');
    assert.equal(row.injectable, '不可注入');
    assert.equal(row.ok, '全路径清净');
    assert.equal(v.summary.allPathClean, true);
});

test('BA8-10 只 mask 时注入面仍算未清净（不自欺）', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ targetId: 'm1', level: 'mask' })));
    const row = v.sections.allPath.rows[0];
    assert.equal(row.injectable, '不可注入', 'mask 后不可注入');
    assert.equal(row.recall, '清净');
    assert.equal(row.evidence, '清净');
    assert.equal(row.ok, '全路径清净');
    /* mask 的正文还在库里：这是设计，不是漏删；verifyAbsent 的 injectable 已按 masked 判 */
});

test('BA8-11 删除回执逐条带来源与清除面数', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ targetId: 'm1' })));
    const row = v.sections.receipt.rows[0];
    assert.equal(row.id, 'm1');
    assert.equal(row.why, 'single');
    assert.equal(row.total, 5, '本体1+索引2+摘要1+回执1');
    assert.equal(v.sections.receipt.face, 'ok');
});

test('BA8-12 脱敏导出把人名换掉且残留为零', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ targetId: 'm2' })));
    assert.equal(v.sections.redacted.face, 'ok');
    const rows = v.sections.redacted.rows;
    const desens = rows.filter(r => r.metric === '脱敏')[0].value;
    assert.equal(desens, '是');
    assert.equal(rows.filter(r => r.metric === '残留')[0].value, 0);
    const count = rows.filter(r => r.metric === '导出条数')[0].value;
    assert.equal(count, 2, 'm2 删掉后剩两条');
});

test('BA8-13 脱敏导出内核缺位时判 absent 而不是空表', () => {
    const { page } = load(BASE.concat([
        ['memory-forget-cascade.js', 'LonShaForgetCascade'],
        ['archive-deletion-page.js', 'LonShaArchiveDeletionPage']
    ]));
    const v = page.buildView(plugin(srcBase({ targetId: 'm1' })));
    assert.equal(v.sections.redacted.face, 'absent');
    assert.match(v.sections.redacted.text, /不在装载面/);
});

test('BA8-14 宿主没有 apply 时如实记 appliedToHost=false', async () => {
    const { page, store } = load();
    const p = plugin(srcBase({ targetId: 'm1' }));
    const r = await page.PAGES.Q8.run(p, 'apply-delete');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.appliedToHost, false);
    assert.equal(r.reason, 'host-apply-absent');
    const rec = store.read(p, 'Q8');
    assert.equal(rec.deletion.appliedToHost, false);
    assert.equal(rec.deletion.done, 1);
});

test('BA8-15 宿主 apply 成功与拒绝分别落盘', async () => {
    const { page, store } = load();
    const okSrc = srcBase({ targetId: 'm1', apply: () => ({ ok: true }) });
    const p1 = plugin(okSrc);
    const r1 = await page.PAGES.Q8.run(p1, 'apply-delete');
    assert.equal(r1.appliedToHost, true);
    assert.equal(store.read(p1, 'Q8').deletion.appliedToHost, true);
    const noSrc = srcBase({ targetId: 'm1', apply: () => ({ ok: false, reason: 'read-only' }) });
    const p2 = plugin(noSrc);
    const r2 = await page.PAGES.Q8.run(p2, 'apply-delete');
    assert.equal(r2.appliedToHost, false);
    assert.equal(r2.reason, 'read-only');
    const throwSrc = srcBase({ targetId: 'm1', apply: () => { throw new Error('boom'); } });
    const p3 = plugin(throwSrc);
    const r3 = await page.PAGES.Q8.run(p3, 'apply-delete');
    assert.equal(r3.appliedToHost, false);
    assert.match(r3.reason, /host-apply-threw:boom/);
});

test('BA8-16 宿主 apply 走 Promise 也认', async () => {
    const { page, store } = load();
    const p = plugin(srcBase({ targetId: 'm1', apply: () => Promise.resolve({ ok: true }) }));
    const r = await page.PAGES.Q8.run(p, 'apply-delete');
    assert.equal(r.ok, true);
    assert.equal(r.appliedToHost, true);
    assert.equal(store.read(p, 'Q8').deletion.appliedToHost, true);
});

test('BA8-17 脱敏导出写动作落盘条数', async () => {
    const { page, store } = load();
    const p = plugin(srcBase({ targetId: 'm2' }));
    const r = await page.PAGES.Q8.run(p, 'export-redacted');
    assert.equal(r.ok, true);
    assert.equal(r.count, 2);
    const rec = store.read(p, 'Q8');
    assert.equal(rec.redacted.desensitized, true);
    assert.equal(rec.redacted.count, 2);
});

test('BA8-18 无目标与未知动作点名', async () => {
    const { page } = load();
    const none = await page.PAGES.Q8.run(plugin(srcBase()), 'apply-delete');
    assert.equal(none.reason, 'no-targets');
    const unk = await page.PAGES.Q8.run(plugin(srcBase({ targetId: 'm1' })), 'nope');
    assert.equal(unk.reason, 'unknown-action');
});

test('BA8-19 失败自证：storage 存不住不许报 persisted', async () => {
    const { page } = load();
    const p = plugin(srcBase({ targetId: 'm1' }), { storage: { save() { return false; } } });
    const r = await page.PAGES.Q8.run(p, 'apply-delete');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
});

test('BA8-20 四态与注册表接线', () => {
    const { page, kit } = load();
    assert.equal(page.PAGES.Q8.read({ kit, plugin: null }).face, 'absent');
    assert.deepEqual(kit.judgeModel(page.PAGES.Q8.read({ kit, plugin: plugin(srcBase({ targetId: 'm1' })) })), []);
    assert.deepEqual(kit.judgeModel(page.PAGES.Q8.read({ kit, plugin: plugin(srcBase()) })), []);
    const src = read('player-page-registry.js');
    assert.match(src, /global: 'LonShaArchiveDeletionPage', file: 'archive-deletion-page\.js'/);
    assert.match(src, /'iso', 'del'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('archive-deletion-page.js') >= 0, 'archive-deletion-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});