// tests/v4192_l29_ba18_legacy_entry_closeout.test.mjs - L29-BA18 旧入口收口（六件成对）
// 1) 桩与实现；2) 重复条目；3) 语义统一；4) 合并重复；5) 冲突提醒；6) 旧调用迁移。
// 纪律：桩只在退路里，必须如实标出；删除只走一套口径；不得把「判不了」写成「没有」。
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
function load(withBank = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withBank) files.push(['memory-organs.js', 'LonShaMemoryOrgans']);
    files.push(['legacy-entry-closeout-page.js', 'LonShaLegacyEntryCloseoutPage']);
    const win = makeWin(files);
    return { win, M: win.LonShaMemoryOrgans, kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore, page: win.LonShaLegacyEntryCloseoutPage };
}
const CHAR = '夏木';
function bankWithDup(M) {
    const b = new M.CharacterMemoryBank();
    b.addCore(CHAR, '初遇在车站', 1);
    b.addRecent(CHAR, '雨天借伞', 2);
    /* 人为造一份同 id 副本：真实里「置顶/降级后又重进池子」会这样出现。 */
    const c = b._c(CHAR);
    const twin = JSON.parse(JSON.stringify(c.recent[0]));
    c.core.push(twin);
    return b;
}
function plugin(over) {
    const src = Object.assign({ char: CHAR }, over && over.src ? over.src : {});
    const p = {};
    p.storage = (over && over.storage) || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = { legacy: src };
    return p;
}

test('BA18-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q18.plan, 'L29-BA18');
    assert.equal(page.PAGES.Q18.engine.global, 'LonShaLegacyEntryCloseoutPage');
    assert.equal(page.PAGES.Q18.engine.file, 'legacy-entry-closeout-page.js');
});
test('BA18-2 无源/无库/无角色各自判 absent', () => {
    const { page } = load();
    assert.equal(page.buildView(null).reason, 'source-absent');
    assert.match(page.buildView(null).text, /不冒充「旧入口已收口」/);
    const off = load(false);
    assert.equal(off.page.buildView(plugin()).reason, 'bank-absent');
    const { M } = load();
    assert.equal(page.buildView(plugin({ src: { bank: bankWithDup(M), char: '  ' } })).reason, 'char-absent');
});
test('BA18-3 真实现如实标为真实现（不把真实现说成桩）', () => {
    const { page, M } = load();
    const v = page.buildView(plugin({ src: { bank: bankWithDup(M) } }));
    assert.equal(v.sections.stub.face, 'ok');
    assert.equal(v.sections.stub.kind, 'real');
    assert.match(v.sections.stub.text, /真实现/);
    assert.equal(v.sections.stub.rows.find((r) => r.method === 'deleteMemory').present, '有');
});
test('BA18-4 organs 缺席退路的常量桩必须标出（不当成删除失败）', () => {
    const { page } = load();
    const stubBank = {
        _absent: true,
        of() { return { core: [], recent: [] }; },
        deleteMemory() { return false; },
        restoreMemory() { return false; },
        listTombstones() { return []; },
        purgeTombstone() { return false; }
    };
    const v = page.buildView(plugin({ src: { bank: stubBank } }));
    assert.equal(v.sections.stub.face, 'partial');
    assert.equal(v.sections.stub.kind, 'fallback-stub');
    assert.match(v.sections.stub.text, /常量桩/);
    assert.match(v.sections.stub.text, /不再把桩读成「没有这条」/);
});
test('BA18-5 根本没有删除入口时判 error（不是「没有这条」）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { bank: { of() { return { core: [], recent: [] }; } } } }));
    assert.equal(v.sections.stub.face, 'error');
    assert.equal(v.sections.stub.kind, 'absent');
    assert.match(v.sections.stub.text, /根本没有删除入口/);
    assert.ok(v.summary.blockers.indexOf('stub-absent-entry') >= 0);
});
test('BA18-6 重复条目：同 id 在 core/recent 各一份必须列出来', () => {
    const { page, M } = load();
    const v = page.buildView(plugin({ src: { bank: bankWithDup(M) } }));
    const s = v.sections.duplicate;
    assert.equal(s.face, 'ok');
    assert.equal(s.list.length, 1);
    assert.equal(s.list[0].core, 1);
    assert.equal(s.list[0].recent, 1);
    assert.equal(s.list[0].total, 2);
    assert.match(s.text, /删全部副本 \+ 恢复一份/);
    assert.equal(v.summary.dups, 1);
});
test('BA18-7 没有重复副本时说没有（不是合并失败）', () => {
    const { page, M } = load();
    const b = new M.CharacterMemoryBank();
    b.addCore(CHAR, '初遇在车站', 1);
    const v = page.buildView(plugin({ src: { bank: b } }));
    assert.equal(v.sections.duplicate.face, 'ok');
    assert.equal(v.sections.duplicate.list.length, 0);
    assert.match(v.sections.duplicate.text, /没有重复副本/);
    assert.equal(v.sections.merge.face, 'absent');
});
test('BA18-8 空池判 empty 并说清空池不是合并失败', () => {
    const { page, M } = load();
    const b = new M.CharacterMemoryBank();
    const v = page.buildView(plugin({ src: { bank: b } }));
    assert.equal(v.sections.duplicate.face, 'empty');
    assert.match(v.sections.duplicate.text, /空池不是「合并失败」/);
});
test('BA18-9 语义统一：四条入口语义划清且都在', () => {
    const { page, M } = load();
    const v = page.buildView(plugin({ src: { bank: bankWithDup(M) } }));
    const s = v.sections.semantics;
    assert.equal(s.face, 'ok');
    assert.equal(s.rows.length, 4);
    assert.deepEqual(s.missing, []);
    assert.match(s.text, /删除只走 deleteMemory 一套口径/);
    assert.match(s.rows.find((r) => r.entry === 'forgetRow（memory-center）').semantics, /memory-delete-absent/);
});
test('BA18-10 缺入口时语义段列红并点名', () => {
    const { page } = load();
    const partialBank = {
        of() { return { core: [], recent: [] }; },
        deleteMemory() { return false; },
        restoreMemory() { return true; },
        listTombstones() { return []; }
    };
    const v = page.buildView(plugin({ src: { bank: partialBank } }));
    assert.equal(v.sections.semantics.face, 'error');
    assert.ok(v.sections.semantics.missing.indexOf('purgeTombstone') >= 0);
    assert.match(v.sections.semantics.text, /缺实现/);
});
test('BA18-11 合并重复：删净副本再恢复一份，事后恰好一份', () => {
    const { page, M } = load();
    const b = bankWithDup(M);
    const v = page.buildView(plugin({ src: { bank: b } }));
    const plan = v.sections.merge;
    assert.equal(plan.face, 'ok');
    assert.equal(plan.planned, true);
    assert.equal(plan.performed, false, '渲染不许有副作用：只出计划');
    assert.equal(plan.before, 2);
    const s = page.applyMerge(b, CHAR);
    assert.equal(s.face, 'ok');
    assert.equal(s.performed, true);
    assert.equal(s.before, 2);
    assert.equal(s.after, 1);
    assert.equal(s.verdict, 'hit');
    const pools = b.of(CHAR);
    const id = s.id;
    const left = pools.core.concat(pools.recent).filter((x) => x.id === id).length;
    assert.equal(left, 1, '合并后该 id 恰好一份');
    assert.match(s.text, /现在恰好 1 份/);
});
test('BA18-12 指定的 id 没有重复副本时拒绝，不拿别的顶替', () => {
    const { page, M } = load();
    const v = page.buildView(plugin({ src: { bank: bankWithDup(M), merge: 'not-dup-id' } }));
    assert.equal(v.sections.merge.face, 'error');
    assert.equal(v.sections.merge.performed, false);
    assert.match(v.sections.merge.text, /不拿别的条目顶替/);
});
test('BA18-13 没有重复时合并不动手（absent 而不是「合并成功」）', () => {
    const { page, M } = load();
    const b = new M.CharacterMemoryBank();
    b.addCore(CHAR, '初遇在车站', 1);
    const v = page.buildView(plugin({ src: { bank: b } }));
    assert.equal(v.sections.merge.face, 'absent');
    assert.equal(v.sections.merge.performed, false);
});
test('BA18-14 冲突提醒：重复副本只作提醒，不虚报致命冲突', () => {
    const { page, M } = load();
    const b = bankWithDup(M);
    const v = page.buildView(plugin({ src: { bank: b } }));
    const s = v.sections.conflict;
    assert.equal(s.face, 'ok');
    assert.equal(s.fatal, 0);
    assert.ok(s.rows.some((r) => r.kind === '重复副本'));
    assert.match(s.text, /没有必须拦下的冲突/);
});
test('BA18-15 事后残留必须升级为致命冲突', () => {
    const { page, M } = load();
    const b = new M.CharacterMemoryBank();
    b.addCore(CHAR, '初遇在车站', 1);
    b._lastUniqueHit = { op: 'delete', id: 'x1', verdict: 'postcondition-failed', remain: 1 };
    const v = page.buildView(plugin({ src: { bank: b } }));
    assert.equal(v.sections.conflict.face, 'error');
    assert.equal(v.sections.conflict.fatal, 1);
    assert.match(v.sections.conflict.text, /事后残留/);
    assert.ok(v.summary.blockers.indexOf('conflict') >= 0);
});
test('BA18-16 旧调用全迁移时判通过', () => {
    const { page, M } = load();
    const v = page.buildView(plugin({
        src: {
            bank: bankWithDup(M),
            calls: [
                { name: 'memory-center.forgetRow', pattern: 'typeof slot.deleteMemory === function', checked: true, optional: false },
                { name: 'memory-center.forgetRow(undo)', pattern: 'typeof slot.restoreMemory === function', checked: true, optional: false }
            ]
        }
    }));
    const s = v.sections.migrate;
    assert.equal(s.face, 'ok');
    assert.equal(s.pending, 0);
    assert.match(s.text, /全部先查方法面再调/);
});
test('BA18-17 仍有可选链直接调用时列红并点名后果', () => {
    const { page, M } = load();
    const v = page.buildView(plugin({
        src: {
            bank: bankWithDup(M),
            calls: [{ name: 'old-forget', pattern: 'slot.deleteMemory?.()', checked: false, optional: true }]
        }
    }));
    const s = v.sections.migrate;
    assert.equal(s.face, 'error');
    assert.equal(s.pending, 1);
    assert.match(s.text, /报成「这条已经没有了」/);
    assert.ok(v.summary.blockers.indexOf('legacy-calls-pending') >= 0);
});
test('BA18-18 没给旧调用清单判 absent（不冒充迁完）', () => {
    const { page, M } = load();
    const v = page.buildView(plugin({ src: { bank: bankWithDup(M) } }));
    assert.equal(v.sections.migrate.face, 'absent');
    assert.match(v.sections.migrate.text, /不冒充「旧调用都迁完了」/);
});
test('BA18-19 落盘收口读数与合并结果，可从本页回读', async () => {
    const { page, M, store } = load();
    const p = plugin({
        src: {
            bank: bankWithDup(M),
            calls: [{ name: 'memory-center.forgetRow', pattern: 'typeof slot.deleteMemory', checked: true }]
        }
    });
    const r = await page.PAGES.Q18.run(p, 'save-report');
    assert.equal(r.ok, true);
    assert.equal(r.dups, 1);
    assert.equal(r.conflicts, 1);
    assert.equal(r.pending, 0);
    const rec = store.read(p, 'Q18');
    assert.equal(rec.report.impl, 'real');
    assert.equal(rec.report.mergePlanned, true);
    assert.ok(rec.report.mergeId);
    assert.deepEqual(rec.report.blockers, []);
    const m = await page.PAGES.Q18.run(p, 'save-merge');
    assert.equal(m.ok, true);
    assert.equal(m.after, 1);
    const rec2 = store.read(p, 'Q18');
    assert.equal(rec2.merge.after, 1);
    assert.equal(rec2.merge.verdict, 'hit');
});
test('BA18-21 退路器官有同名方法也不许冒充能力：_absent 必须先于方法面被认出来', () => {
    const { page } = load();
    const center = makeWin([['memory-center.js', 'LonShaMemoryCenter']]).LonShaMemoryCenter;
    const ref = 'char-mem:' + encodeURIComponent(CHAR) + ':m1';
    /* 退路器官的真实形状（index.js OrganFallback）：方法**都在**，但每个都返回常量，
     *   且构造函数写死 `_absent = true`。只查方法面的实现会把它读成 not-found。 */
    const fallbackSlot = {
        _absent: true,
        deleteMemory() { return false; },
        restoreMemory() { return false; }
    };
    const del = center.forgetRow({ charMem: fallbackSlot }, ref, { confirm: true });
    assert.equal(del.ok, false);
    assert.equal(del.reason, 'memory-delete-absent');
    assert.notEqual(del.reason, 'not-found');
    const res = center.forgetRow({ charMem: fallbackSlot }, ref, { undo: true });
    assert.equal(res.reason, 'memory-restore-absent');
    assert.notEqual(res.reason, 'not-found');
    /* 负控制①：真器官（没有 _absent 标记）删得掉就必须报 forgotten —— 不许把这条判据
     *   写成「凡调用皆 absent」。 */
    const realSlot = { deleteMemory() { return true; }, restoreMemory() { return true; } };
    const okDel = center.forgetRow({ charMem: realSlot }, ref, { confirm: true });
    assert.equal(okDel.ok, true);
    assert.equal(okDel.reason, 'forgotten');
    /* 负控制②：真器官说「这条不存在」时仍要报 not-found（那是另一件事）。 */
    const missSlot = { deleteMemory() { return false; } };
    assert.equal(center.forgetRow({ charMem: missSlot }, ref, { confirm: true }).reason, 'not-found');
    assert.ok(page);
});
test('BA18-20 旧入口收口自证：forgetRow 不再把「没实现」读成「没有」', async () => {
    const { page, kit } = load();
    const center = makeWin([['memory-center.js', 'LonShaMemoryCenter']]).LonShaMemoryCenter;
    const ref = 'char-mem:' + encodeURIComponent(CHAR) + ':m1';
    const noDelete = center.forgetRow({ charMem: { restoreMemory() { return true; } } }, ref, { confirm: true });
    assert.equal(noDelete.ok, false);
    assert.equal(noDelete.reason, 'memory-delete-absent');
    assert.notEqual(noDelete.reason, 'not-found');
    const noRestore = center.forgetRow({ charMem: { deleteMemory() { return true; } } }, ref, { undo: true });
    assert.equal(noRestore.reason, 'memory-restore-absent');
    assert.doesNotMatch(read('memory-center.js'), /slot\.deleteMemory\?\./);
    assert.doesNotMatch(read('memory-center.js'), /slot\.restoreMemory\?\./);
    const bad = plugin({ storage: { save() { return false; } } });
    const { M } = load();
    bad.engine.legacy.bank = bankWithDup(M);
    const r = await page.PAGES.Q18.run(bad, 'save-report');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal((await page.PAGES.Q18.run(plugin({ src: { bank: bankWithDup(M) } }), 'nope')).reason, 'unknown-action');
    assert.equal(page.PAGES.Q18.read({ kit, plugin: null }).face, 'absent');
    assert.match(read('player-page-registry.js'), /global: 'LonShaLegacyEntryCloseoutPage', file: 'legacy-entry-closeout-page\.js'/);
    /* 原先钉的是 `'cor', 'legacy']` —— 那是把「数组最后两项」当成了「这两项登记过」：
     *   后续包（EA 系列）在它们后面继续追加键，这条就永久红了。改成钉**登记事实**本身：
     *   两键相邻登记 + 各自的 SOURCES 条目 + 全局名指向真文件。 */
    const regSrc = read('player-page-registry.js');
    assert.match(regSrc, /'cor',\s*'legacy'/);
    assert.match(regSrc, /legacy: \{\s*global: 'LonShaLegacyEntryCloseoutPage', file: 'legacy-entry-closeout-page\.js'/);
    assert.match(regSrc, /cor: \{\s*global: 'LonShaCorrectionEntryPage', file: 'correction-entry-page\.js'/);
    const man = JSON.parse(read('manifest.json'));
    /* 原先钉的是「它是 extra_js 的最后一项」—— 后续包（EA 系列）继续往这份清单尾部追加，
     *   这条就永久红了。改成钉「它在清单里」：登记是事实，「位置」不是契约。 */
    assert.ok(man.extra_js.indexOf('legacy-entry-closeout-page.js') >= 0, 'legacy 页没进 manifest.extra_js');
    assert.ok(man.extra_js.indexOf('correction-entry-page.js') >= 0, 'correction 页没进 manifest.extra_js');
});