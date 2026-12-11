// tests/v4194_l29_ea2_replay_bookmarks.test.mjs - L29-EA2 回放书签（六件成对）
// 1) 命名；2) 列表；3) 删除；4) 恢复；5) 分享；6) 版本兼容。
// 纪律：渲染不落盘；恢复要拿指纹自证；版本不猜；重名不清洗。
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
function load(opts) {
    const o = opts || {};
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (o.projection !== false) files.push(['pov-projection.js', 'LonShaPovProjection']);
    files.push(['knowledge-relay-chain.js', 'LonShaKnowledgeRelayChain']);
    files.push(['temporal-validity-workflow.js', 'LonShaTemporalValidity']);
    if (o.replay !== false) files.push(['character-memory-replay.js', 'LonShaCharacterMemoryReplay']);
    if (o.portability !== false) files.push(['memory-portability.js', 'LonShaMemoryPortability']);
    files.push(['replay-bookmarks-page.js', 'LonShaReplayBookmarksPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        replay: win.LonShaCharacterMemoryReplay,
        sum: win.LonShaMemoryPortability,
        page: win.LonShaReplayBookmarksPage
    };
}
const povRow = () => ({
    id: 'pov-90', owner: 'Alice', content: 'Alice found a sealed letter.',
    floor: 90, experienceRef: 'experience-90'
});
const beliefRow = () => ({
    traceId: 'trace-1', character: 'Alice', fact: 'The letter was forged.',
    action: 'misbelieve', floor: 90, experienceRef: 'experience-90'
});
const correctRow = () => ({
    traceId: 'trace-2', character: 'Alice', fact: 'The letter was forged.',
    action: 'correct', floor: 120, experienceRef: 'experience-90'
});
const books0 = () => ({
    input: { povs: [povRow()], traces: [beliefRow(), correctRow()] }
});
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = { bookmarks: Object.assign({ books: [] }, books0(), o.src || {}) };
    return p;
}
const mkBook = (over) => Object.assign({
    id: 'bk-9', name: '第120层的错认', viewer: 'Alice', at: 120,
    budgets: [420, 1800], schema: 2, fingerprint: 'fnv1a:abc', createdAt: 10
}, over || {});

test('EA2-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea2$/);
    assert.equal(page.PAGES.Q20.plan, 'L29-EA2');
    assert.equal(page.PAGES.Q20.title, '回放书签');
    assert.equal(page.PAGES.Q20.engine.global, 'LonShaReplayBookmarksPage');
    assert.equal(page.PAGES.Q20.engine.file, 'replay-bookmarks-page.js');
});

test('EA2-2 六段齐备且带三个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q20.read({ kit, plugin: plugin({ src: { books: [mkBook()] } }) });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['命名', '列表', '删除', '恢复', '分享', '版本兼容'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-book', 'save-delete', 'save-share']);
});

test('EA2-3 命名只出读数，渲染不落盘', () => {
    const { page } = load();
    const p = plugin({ src: { draft: { name: '第120层的错认', viewer: 'Alice', at: 120, budgets: [420, 1800] } } });
    const v = page.buildView(p);
    assert.equal(v.sections.naming.verdict, 'ok');
    assert.equal(v.sections.naming.at, 120);
    assert.equal(v.sections.naming.rows[3].value, '可存（尚未落盘）');
    assert.equal(p._playerFacesState, undefined, '渲染写了玩家页状态');
    assert.equal(v.face, 'empty');
});

test('EA2-4 重名不静默改名，直接拒收', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        src: { books: [mkBook()], draft: { name: '第120层的错认', viewer: 'Alice', at: 120 } }
    }));
    assert.equal(v.sections.naming.verdict, 'name-taken');
    assert.ok(v.summary.blockers.indexOf('name-taken') !== -1);
    assert.match(v.sections.naming.text, /不静默改名/);
});

test('EA2-5 空名 / 超长 / 缺楼层各自点名', () => {
    const { page } = load();
    assert.equal(page.buildView(plugin({ src: { draft: { name: '   ', viewer: 'Alice', at: 1 } } })).sections.naming.verdict, 'name-required');
    assert.equal(page.buildView(plugin({ src: { draft: { name: 'x'.repeat(25), viewer: 'Alice', at: 1 } } })).sections.naming.verdict, 'name-too-long');
    assert.equal(page.buildView(plugin({ src: { draft: { name: '短名', viewer: 'Alice' } } })).sections.naming.verdict, 'floor-required');
    const none = page.buildView(plugin());
    assert.equal(none.sections.naming.face, 'absent');
    assert.equal(none.sections.naming.verdict, 'absent');
});

test('EA2-6 列表按创建时间倒序并标指纹有无', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        src: {
            books: [
                mkBook({ name: '早的', createdAt: 5 }),
                mkBook({ id: 'bk-10', name: '晚的', createdAt: 99, fingerprint: '' })
            ]
        }
    }));
    const rows = v.sections.list.rows;
    assert.equal(rows[0].name, '晚的');
    assert.equal(rows[0].fp, '无');
    assert.equal(rows[1].fp, '有');
    assert.equal(v.summary.count, 2);
});

test('EA2-7 空表判 empty，不是 ok', () => {
    const { page, kit } = load();
    const v = page.buildView(plugin());
    assert.equal(v.face, 'empty');
    assert.equal(v.reason, 'no-bookmark');
    assert.match(v.text, /空表/);
    const m = page.PAGES.Q20.read({ kit, plugin: plugin() });
    assert.equal(m.face, 'empty');
});

test('EA2-8 重名书签列红，不当成两本好书签', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { books: [mkBook(), mkBook({ id: 'bk-11' })] } }));
    assert.deepEqual(v.sections.list.dupes, ['第120层的错认']);
    assert.ok(v.summary.blockers.indexOf('duplicate-name') !== -1);
    assert.equal(v.face, 'error');
});

test('EA2-9 删除：命中给计划，未命中说没有（两者不同）', () => {
    const { page } = load();
    const hit = page.buildView(plugin({ src: { books: [mkBook()], remove: '第120层的错认' } })).sections.remove;
    assert.equal(hit.verdict, 'planned');
    assert.equal(hit.face, 'ok');
    const miss = page.buildView(plugin({ src: { books: [mkBook()], remove: '不存在' } })).sections.remove;
    assert.equal(miss.verdict, 'not-found');
    assert.equal(miss.face, 'absent');
    assert.notEqual(miss.verdict, 'planned');
    const none = page.buildView(plugin({ src: { books: [mkBook()] } })).sections.remove;
    assert.equal(none.verdict, 'no-target');
});

test('EA2-10 删除歧义（同名两本）必须拒绝执行', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { books: [mkBook(), mkBook({ id: 'bk-12' })], remove: '第120层的错认' } }));
    assert.equal(v.sections.remove.verdict, 'ambiguous');
    assert.equal(v.sections.remove.face, 'error');
});

test('EA2-11 落盘新书签带指纹并入库', async () => {
    const { page, store } = load();
    const p = plugin({ src: { draft: { name: '第120层的错认', viewer: 'Alice', at: 120, budgets: [420, 1800] } } });
    const r = await page.PAGES.Q20.run(p, 'save-book');
    assert.equal(r.ok, true);
    assert.equal(r.at, 120);
    assert.match(r.fingerprint, /^fnv1a:/);
    const rec = store.read(p, 'Q20');
    assert.equal(rec.books.length, 1);
    assert.equal(rec.books[0].schema, 2);
    assert.equal(rec.books[0].fingerprint, r.fingerprint);
});

test('EA2-12 落盘同名第二次拒收（不覆盖已有的一本）', async () => {
    const { page, store } = load();
    const p = plugin({ src: { draft: { name: '第120层的错认', viewer: 'Alice', at: 120 } } });
    assert.equal((await page.PAGES.Q20.run(p, 'save-book')).ok, true);
    const p2 = plugin({ src: { books: store.read(p, 'Q20').books, draft: { name: '第120层的错认', viewer: 'Alice', at: 120 } } });
    const dup = await page.PAGES.Q20.run(p2, 'save-book');
    assert.equal(dup.ok, false);
    assert.equal(dup.reason, 'name-taken');
});

test('EA2-13 恢复自证：同配置重跑指纹一致 -> restored', async () => {
    const { page, store } = load();
    const p = plugin({ src: { draft: { name: '第120层的错认', viewer: 'Alice', at: 120 } } });
    await page.PAGES.Q20.run(p, 'save-book');
    const p2 = plugin({ src: { books: store.read(p, 'Q20').books, restore: '第120层的错认' } });
    const v = page.buildView(p2);
    assert.equal(v.sections.restore.verdict, 'restored');
    assert.equal(v.sections.restore.face, 'ok');
    assert.match(v.sections.restore.text, /逐字一致/);
    assert.equal(v.face, 'ok');
});

test('EA2-14 恢复时底层记忆变了 -> source-drifted，不假装成功', async () => {
    const { page, store } = load();
    const p = plugin({ src: { draft: { name: '第120层的错认', viewer: 'Alice', at: 120 } } });
    await page.PAGES.Q20.run(p, 'save-book');
    const drifted = {
        input: {
            povs: [povRow()],
            traces: [beliefRow(), correctRow(), {
                traceId: 'trace-3', character: 'Alice', fact: 'The letter was a decoy.',
                action: 'correct', floor: 120, experienceRef: 'experience-90'
            }]
        }
    };
    const v = page.buildView(plugin({ src: { books: store.read(p, 'Q20').books, restore: '第120层的错认', input: drifted.input } }));
    assert.equal(v.sections.restore.verdict, 'source-drifted');
    assert.ok(v.summary.blockers.indexOf('source-drifted') !== -1);
    assert.match(v.sections.restore.text, /不是「还原成功」/);
});

test('EA2-15 旧书签没有指纹 -> no-fingerprint，仍可列出', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        src: { books: [mkBook({ schema: 1, fingerprint: '' })], restore: '第120层的错认' }
    }));
    assert.equal(v.sections.restore.verdict, 'no-fingerprint');
    assert.equal(v.sections.list.count, 1);
    assert.equal(v.sections.compat.rows[0].verdict, 'legacy-readable');
    assert.equal(v.summary.legacy, 1);
});

test('EA2-16 更高版本的书签拒收，不猜字段', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        src: { books: [mkBook({ schema: 99 })], restore: '第120层的错认' }
    }));
    assert.equal(v.sections.restore.verdict, 'version-unsupported');
    assert.equal(v.sections.compat.rows[0].verdict, 'version-unsupported');
    assert.equal(v.summary.unsupported, 1);
});

test('EA2-17 分享自证：自校验、键序无关、翻改必拒', () => {
    const { page } = load();
    const p = plugin({ src: { books: [mkBook()], share: '第120层的错认' } });
    const a = page.buildView(p).sections.share;
    assert.equal(a.verdict, 'shareable');
    assert.equal(a.selfOk, true);
    assert.equal(a.orderOk, true);
    assert.equal(a.tamperRejected, true);
    assert.match(a.checksum, /^fnv1a:/);
    assert.equal(a.payload.book.name, '第120层的错认');
    const b = page.buildView(plugin({ src: { books: [mkBook({ createdAt: 999 })], share: '第120层的错认' } })).sections.share;
    assert.equal(b.checksum, a.checksum, '创建时间不该进校验和');
});

test('EA2-18 分享未命中 / 歧义分别如实说', () => {
    const { page } = load();
    const miss = page.buildView(plugin({ src: { books: [mkBook()], share: '没有这本' } })).sections.share;
    assert.equal(miss.verdict, 'not-found');
    assert.equal(miss.face, 'absent');
    const amb = page.buildView(plugin({ src: { books: [mkBook(), mkBook({ id: 'bk-13' })], share: '第120层的错认' } })).sections.share;
    assert.equal(amb.verdict, 'ambiguous');
    assert.equal(amb.face, 'error');
});

test('EA2-19 内核/校验和/源/表四种缺席各说各的', () => {
    const a = load({ replay: false });
    assert.equal(a.page.buildView(plugin({ src: { books: [mkBook()] } })).reason, 'kernel-absent');
    const b = load({ portability: false });
    const bv = b.page.buildView(plugin({ src: { books: [mkBook()] } }));
    assert.equal(bv.reason, 'checksum-absent');
    assert.match(bv.text, /LonShaMemoryPortability/);
    const c = load();
    const noSrc = plugin();
    delete noSrc.engine.bookmarks;
    assert.equal(c.page.buildView(noSrc).reason, 'source-absent');
    const noBooks = plugin();
    delete noBooks.engine.bookmarks.books;
    assert.equal(c.page.buildView(noBooks).reason, 'books-absent');
});

test('EA2-20 落盘删除、动作面与三处接线', async () => {
    const { page, store } = load();
    const p = plugin({ src: { books: [mkBook(), mkBook({ id: 'bk-14', name: '另一本' })], remove: '另一本' } });
    const r = await page.PAGES.Q20.run(p, 'save-delete');
    assert.equal(r.ok, true);
    assert.equal(r.count, 1);
    assert.equal(store.read(p, 'Q20').books.length, 1);
    assert.equal(store.read(p, 'Q20').books[0].name, '第120层的错认');
    assert.equal((await page.PAGES.Q20.run(plugin(), 'nope')).reason, 'unknown-action');
    assert.equal((await page.PAGES.Q20.run(plugin(), 'save-delete')).reason, 'no-target');
    const noBooks = plugin();
    delete noBooks.engine.bookmarks.books;
    assert.equal((await page.PAGES.Q20.run(noBooks, 'save-book')).reason, 'view-not-ok');
    assert.equal((await page.PAGES.Q20.run(null, 'save-book')).reason, 'plugin-absent');
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('replay-bookmarks-page.js') >= 0, 'replay-bookmarks-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
    assert.match(read('player-page-registry.js'), /global: 'LonShaReplayBookmarksPage', file: 'replay-bookmarks-page\.js'/);
    assert.match(read('player-page-registry.js'), /'rp', 'bk'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
});