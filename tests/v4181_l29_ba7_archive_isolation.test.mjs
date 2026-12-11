// tests/v4181_l29_ba7_archive_isolation.test.mjs - L29-BA7 档案隔离（六件成对）
// 1) per-chat 账号：同会话不同代际分开列，身份键来自 cache-identity；
// 2) 边界声明：声明列出前缀，未声明的会话点名；
// 3) 跨聊天检测：键落在他人的前缀里必须点名；
// 4) 遗留迁移：无 chatId 的记录单列，迁移动作要 currentChatId；
// 5) 隔离摘要：五数齐；
// 6) 越界告警：逐条成行且含原因。
// 另测 absent / 失败自证 / 四态 / 注册表接线。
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
    ['cache-identity.js', 'LonShaCacheIdentity'],
    ['archive-isolation-page.js', 'LonShaArchiveIsolationPage']
]);
function load(files) {
    const win = makeWin(files || FULL);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        page: win.LonShaArchiveIsolationPage,
        I: win.LonShaCacheIdentity
    };
}
function plugin(src, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chatA');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.engine = { archiveIsolation: src };
    return p;
}
function srcBase(over) {
    return Object.assign({
        currentChatId: 'chatA',
        declared: { chatA: ['a_'], chatB: ['b_'] },
        records: [
            { id: 'r1', key: 'a_1', chatId: 'chatA', epoch: 1 },
            { id: 'r2', key: 'a_2', chatId: 'chatA', epoch: 1 },
            { id: 'r3', key: 'b_1', chatId: 'chatB', epoch: 1 }
        ]
    }, over || {});
}

test('BA7-1 页面挂载与隔离面', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q7.plan, 'L29-BA7');
    assert.equal(page.PAGES.Q7.engine.global, 'LonShaArchiveIsolationPage');
});

test('BA7-2 无隔离源判 absent 而非 empty', () => {
    const { page } = load();
    const v = page.buildView(null);
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'source-absent');
    assert.match(v.text, /不是「没有档案」/);
});

test('BA7-3 会话账号同会话不同代际分开列，身份键可比较', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({
        records: [
            { id: 'r1', key: 'a_1', chatId: 'chatA', epoch: 1 },
            { id: 'r2', key: 'a_2', chatId: 'chatA', epoch: 2 }
        ]
    })));
    const rows = v.sections.accounts.rows;
    assert.equal(rows.length, 2, '同 chatId 不同 epoch 是两本账');
    assert.deepEqual(rows.map(r => r.epoch), [1, 2]);
    rows.forEach(r => assert.match(r.identityKey, /^chatA\|e/));
    assert.notEqual(rows[0].identityKey, rows[1].identityKey);
});

test('BA7-4 缺 cache-identity 时账号表仍成行但判据点名内核缺位', () => {
    const { page } = load(BASE.concat([['archive-isolation-page.js', 'LonShaArchiveIsolationPage']]));
    const v = page.buildView(plugin(srcBase()));
    assert.equal(v.sections.accounts.rows.length, 2);
    assert.equal(v.sections.accounts.rows[0].complete, '内核缺位');
});

test('BA7-5 边界声明逐会话列前缀，未声明会话点名', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({
        declared: { chatA: ['a_'] },
        records: [{ id: 'r1', key: 'a_1', chatId: 'chatA' }, { id: 'r2', key: 'c_1', chatId: 'chatC' }]
    })));
    assert.equal(v.sections.boundary.face, 'partial');
    assert.deepEqual(v.sections.boundary.missingChats, ['chatC']);
    assert.match(v.sections.boundary.text, /chatC/);
    const rows = v.sections.boundary.rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].prefixes, 'a_');
});

test('BA7-6 边界声明缺口时整页不替会话划界', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ declared: {} })));
    assert.equal(v.sections.boundary.face, 'empty');
    assert.match(v.sections.boundary.text, /不会替会话划界/);
    assert.equal(v.summary.undeclared, 3, '没有声明时每条都判不了归属');
    assert.equal(v.summary.inBound, 0);
});

test('BA7-7 跨聊天检测点名键实属哪个会话', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({
        records: [{ id: 'x', key: 'b_9', chatId: 'chatA' }]
    })));
    assert.equal(v.sections.crossChat.face, 'error');
    const row = v.sections.crossChat.rows[0];
    assert.equal(row.key, 'b_9');
    assert.equal(row.chatId, 'chatA');
    assert.equal(row.owner, 'chatB');
    assert.equal(v.summary.crossChat, 1);
    assert.equal(v.summary.isolated, false);
});

test('BA7-8 键无前缀可认领时判 undeclared 而不是跨聊天', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({
        records: [{ id: 'x', key: 'zzz_1', chatId: 'chatA' }]
    })));
    assert.equal(v.summary.crossChat, 0);
    assert.equal(v.summary.undeclared, 1);
    assert.equal(v.sections.undeclared.rows[0].reason, 'key-unattributable');
});

test('BA7-9 遗留记录单列且不默认归当前会话', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({
        records: [{ id: 'old', key: 'a_7' }]
    })));
    assert.equal(v.sections.legacy.face, 'partial');
    assert.equal(v.summary.legacy, 1);
    assert.equal(v.summary.inBound, 0);
    assert.match(v.sections.legacy.text, /不能默认归到当前会话/);
});

test('BA7-10 隔离摘要五数齐且全绿时 isolated 为真', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase()));
    const s = v.summary;
    assert.equal(s.records, 3);
    assert.equal(s.inBound, 3);
    assert.equal(s.crossChat, 0);
    assert.equal(s.undeclared, 0);
    assert.equal(s.legacy, 0);
    assert.equal(s.isolated, true);
    assert.equal(v.sections.isolation.face, 'ok');
    const metrics = v.sections.isolation.rows.map(r => r.metric);
    assert.deepEqual(metrics, ['记录', '已归位', '跨聊天', '判不了', '遗留']);
});

test('BA7-11 空记录时 isolation 判 empty 而不是「全部隔离」', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ records: [] })));
    assert.equal(v.sections.isolation.face, 'empty');
    assert.equal(v.summary.isolated, false);
    assert.match(v.sections.isolation.text, /与「全部隔离」不同/);
});

test('BA7-12 越界告警逐条成行且含原因', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({
        records: [
            { id: 'x', key: 'b_9', chatId: 'chatA' },
            { id: 'y', key: 'zzz_1', chatId: 'chatA' },
            { id: 'z', key: 'a_1' }
        ]
    })));
    assert.equal(v.sections.alert.face, 'warn');
    assert.equal(v.sections.alert.rows.length, 3);
    const text = v.sections.alert.rows.map(r => r.line).join('\n');
    assert.match(text, /越界/);
    assert.match(text, /判不了/);
    assert.match(text, /遗留/);
});

test('BA7-13 当前会话未知时额外点名', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ currentChatId: '' })));
    const text = v.sections.alert.rows.map(r => r.line).join('\n');
    assert.match(text, /当前会话未知/);
    assert.equal(v.summary.currentChatId, '');
});

test('BA7-14 遗留迁移写动作要求会话与遗留记录', async () => {
    const { page, store } = load();
    const p = plugin(srcBase({ records: [{ id: 'old', key: 'a_7' }] }));
    const noChat = await page.PAGES.Q7.run(plugin(srcBase({ currentChatId: '', records: [{ id: 'old', key: 'a_7' }] }), {}), 'migrate-legacy');
    assert.equal(noChat.reason, 'no-current-chat');
    const none = await page.PAGES.Q7.run(plugin(srcBase()), 'migrate-legacy');
    assert.equal(none.reason, 'no-legacy-records');
    const ok = await page.PAGES.Q7.run(p, 'migrate-legacy');
    assert.equal(ok.ok, true);
    assert.equal(ok.persisted, true);
    const rec = store.read(p, 'Q7');
    assert.equal(rec.migrate.chatId, 'chatA');
    assert.equal(rec.migrate.count, 1);
    assert.deepEqual(rec.migrate.ids, ['old']);
});

test('BA7-15 边界落盘动作要求已有声明并写入条数', async () => {
    const { page, store } = load();
    const p = plugin(srcBase());
    const r = await page.PAGES.Q7.run(p, 'declare-boundary');
    assert.equal(r.ok, true);
    const rec = store.read(p, 'Q7');
    assert.deepEqual(rec.boundary.chats.sort(), ['chatA', 'chatB']);
    assert.equal(rec.boundary.crossChat, 0);
    const none = await page.PAGES.Q7.run(plugin(srcBase({ declared: {} })), 'declare-boundary');
    assert.equal(none.reason, 'no-declared-boundary');
});

test('BA7-16 失败自证：storage 存不住不许报 persisted', async () => {
    const { page } = load();
    const p = plugin(srcBase({ records: [{ id: 'old', key: 'a_7' }] }), { storage: { save() { return false; } } });
    const r = await page.PAGES.Q7.run(p, 'migrate-legacy');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
});

test('BA7-17 未知动作与四态经 kit 判定一致', async () => {
    const { page, kit } = load();
    const r = await page.PAGES.Q7.run(plugin(srcBase()), 'nope');
    assert.equal(r.reason, 'unknown-action');
    assert.equal(page.PAGES.Q7.read({ kit, plugin: null }).face, 'absent');
    assert.deepEqual(kit.judgeModel(page.PAGES.Q7.read({ kit, plugin: plugin(srcBase()) })), []);
    assert.deepEqual(kit.judgeModel(page.PAGES.Q7.read({ kit, plugin: plugin(srcBase({ records: [] })) })), []);
});

test('BA7-18 注册表接线：SOURCES.iso 与 list() 含 Q7', () => {
    const src = read('player-page-registry.js');
    assert.match(src, /global: 'LonShaArchiveIsolationPage', file: 'archive-isolation-page\.js'/);
    assert.match(src, /'em', 'iso'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.includes('archive-isolation-page.js'));
    assert.ok(man.extra_js.indexOf('archive-isolation-page.js') >= 0, 'archive-isolation-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});