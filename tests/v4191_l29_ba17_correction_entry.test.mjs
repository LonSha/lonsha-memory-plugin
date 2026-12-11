// tests/v4191_l29_ba17_correction_entry.test.mjs - L29-BA17 纠正入口（六件成对）
// 1) 原地编辑；2) 修改回执；3) 影响面；4) 单步撤销；5) 下一轮重新注入；6) 审计记录。
// 纪律：只在宿主交来的库副本上算；回执/修订号/链长必须对账；撤销只退一步；审计要能自证。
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
function load(withKernel = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withKernel) files.push(['memory-correction-loop.js', 'LonShaCorrectionLoop']);
    files.push(['correction-entry-page.js', 'LonShaCorrectionEntryPage']);
    const win = makeWin(files);
    return { win, L: win.LonShaCorrectionLoop, kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore, page: win.LonShaCorrectionEntryPage };
}
function freshStore() {
    return {
        memories: [{ id: 'm1', text: '他在车站答应要回来', owner: '陈舟', at: '2026-11-01', type: 'promise' }],
        revisions: {},
        receipts: [{ kind: 'recall', ids: ['m1'], round: 7 }]
    };
}
function plugin(over) {
    const base = {
        store: freshStore(),
        id: 'm1',
        edit: { id: 'm1', patch: { text: '他在海边答应要回来' }, at: '2026-11-18' },
        nextTurn: { inject: '（记忆）他在海边答应要回来', query: '海边' }
    };
    const src = Object.assign(base, over && over.src ? over.src : {});
    const p = {};
    p.storage = (over && over.storage) || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = { correction: src };
    return p;
}
const NEW_TEXT = '他在海边答应要回来';
const OLD_TEXT = '他在车站答应要回来';

test('BA17-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q17.plan, 'L29-BA17');
    assert.equal(page.PAGES.Q17.engine.global, 'LonShaCorrectionEntryPage');
    assert.equal(page.PAGES.Q17.engine.file, 'correction-entry-page.js');
});
test('BA17-2 无源/缺内核/缺库快照各自判 absent，不互相冒充', () => {
    const { page } = load();
    assert.equal(page.buildView(null).reason, 'source-absent');
    const off = load(false);
    assert.equal(off.page.buildView(plugin()).reason, 'kernel-absent');
    assert.equal(page.buildView(plugin({ src: { store: null } })).reason, 'store-absent');
    assert.match(page.buildView(plugin({ src: { store: null } })).text, /0 条与「没加载」不能同形/);
});
test('BA17-3 原地编辑：生成第 1 版修订，只改给的字段', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.edit;
    assert.equal(s.face, 'ok');
    assert.equal(s.version, 1);
    assert.equal(s.changed, 1);
    const row = s.rows.find((r) => r.field === 'text');
    assert.equal(row.before, OLD_TEXT);
    assert.equal(row.after, NEW_TEXT);
    assert.equal(row.state, '改了');
    assert.equal(s.rows.filter((r) => r.state === '改了').length, 1);
    assert.equal(s.rows.find((r) => r.field === 'owner').state, '未动');
    assert.match(s.text, /第 1 版修订/);
});
test('BA17-4 同一补丁重复提交必须幂等，不重复落修订', () => {
    const { page, L } = load();
    const once = L.applyCorrection(freshStore(), 'm1', { text: NEW_TEXT }, { at: '2026-11-18' });
    const again = L.applyCorrection(once.store, 'm1', { text: NEW_TEXT }, { at: '2026-11-18' });
    const s = page.editSection(L, once.store, { id: 'm1', patch: { text: NEW_TEXT }, at: '2026-11-18' });
    assert.equal(again.status, 'same');
    assert.equal(s.face, 'ok');
    assert.equal(s.idem, true);
    assert.equal(s.applied, false);
    assert.equal(L.history(once.store, 'm1').length, 1);
    assert.match(s.text, /幂等/);
});
test('BA17-5 条目不存在/补丁为空都拒绝并说明（不是「没生效」）', () => {
    const { page } = load();
    const none = page.buildView(plugin({ src: { id: 'm9', edit: { id: 'm9', patch: { text: 'x' } } } }));
    assert.equal(none.sections.edit.face, 'error');
    assert.match(none.sections.edit.text, /不在记忆库里/);
    const empty = page.buildView(plugin({ src: { edit: { id: 'm1' } } }));
    assert.equal(empty.sections.edit.face, 'error');
    assert.match(empty.sections.edit.text, /空的「纠正」不算纠正/);
});
test('BA17-6 已作废的条目再改必须被内核拒绝并原样报出', () => {
    const { page } = load();
    const store = freshStore();
    store.memories[0].voided = true;
    const v = page.buildView(plugin({ src: { store } }));
    assert.equal(v.sections.edit.face, 'error');
    assert.match(v.sections.edit.text, /already-voided/);
    assert.equal(v.sections.edit.applied, false);
});
test('BA17-7 回执：版本号、链长、回执三者必须一致', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.receipt;
    assert.equal(s.face, 'ok');
    assert.equal(s.count, 1);
    assert.equal(s.histLen, 1);
    assert.equal(s.rows[0].kind, 'correction');
    assert.equal(s.rows[0].version, 1);
    assert.match(s.text, /回执已留痕/);
});
test('BA17-8 改了却没回执必须列红（坏宿主注入）', () => {
    const { page, L } = load();
    const once = L.applyCorrection(freshStore(), 'm1', { text: NEW_TEXT }, { at: '2026-11-18' });
    const stripped = Object.assign({}, once.store, { receipts: [] });
    const s = page.receiptSection(L, stripped, { applied: true, id: 'm1', version: 1 });
    assert.equal(s.face, 'error');
    assert.equal(s.ok, false);
    assert.match(s.text, /改了却没有回执/);
});
test('BA17-9 影响面：此前召回次数与最近轮次照实报', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.impact;
    assert.equal(s.face, 'ok');
    assert.equal(s.recalledTimes, 1);
    assert.equal(s.revs, 0);
    assert.equal(s.rows.find((r) => r.metric === '最近一次').value, '第 7 轮');
    assert.match(s.text, /被召回过 1 次/);
    assert.match(s.text, /不会变/);
});
test('BA17-10 没被召回过时说清楚「改也不影响历史输出」', () => {
    const { page } = load();
    const store = freshStore();
    store.receipts = [];
    const v = page.buildView(plugin({ src: { store } }));
    assert.equal(v.sections.impact.recalledTimes, 0);
    assert.match(v.sections.impact.text, /还没被召回过/);
    assert.equal(v.sections.impact.rows.find((r) => r.metric === '历史输出').value, '没受影响');
});
test('BA17-11 撤销计划：只给最近一版，默认不动手', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.undo;
    assert.equal(s.face, 'ok');
    assert.equal(s.canUndo, true);
    assert.equal(s.performed, false);
    assert.equal(s.latest, 1);
    assert.match(s.text, /只支持退一步/);
});
test('BA17-12 单步撤销：字段逐项回到修订前，且标记已回滚', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { undo: {} } }));
    const s = v.sections.undo;
    assert.equal(s.face, 'ok');
    assert.equal(s.performed, true);
    assert.equal(s.restored, 1);
    assert.equal(s.memory.text, OLD_TEXT);
    assert.equal(s.rows.find((r) => r.field === 'text').state, '一致');
    assert.match(s.text, /已撤回第 1 版/);
});
test('BA17-13 跳到更早版本必须拒绝（历史不能被这样改写）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { undo: { version: 0 } } }));
    const s = v.sections.undo;
    assert.equal(s.face, 'error');
    assert.equal(s.performed, false);
    assert.match(s.text, /只支持撤回最近一步/);
    assert.ok(v.summary.blockers.indexOf('undo') >= 0);
});
test('BA17-14 没有修订时撤销判 absent（不假装退成功了）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { edit: null } }));
    assert.equal(v.sections.edit.face, 'absent');
    assert.equal(v.sections.undo.face, 'absent');
    assert.match(v.sections.undo.text, /没有可撤回的一步/);
});
test('BA17-15 下一轮注入：含改后说法、按新内容能检索到', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.reinject;
    assert.equal(s.face, 'ok');
    assert.equal(s.stale, false);
    assert.equal(s.rows.find((r) => r.check === '含改后的说法').value, '有');
    assert.equal(s.rows.find((r) => r.check === '按新内容检索').state, '通过');
    assert.match(s.text, /旧说法检索不到/);
});
test('BA17-16 注入里还带旧说法必须列红（纠正没进注入）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { nextTurn: { inject: '（记忆）' + OLD_TEXT } } }));
    const s = v.sections.reinject;
    assert.equal(s.face, 'error');
    assert.equal(s.stale, true);
    assert.match(s.text, /旧说法仍可能出现/);
    assert.ok(v.summary.blockers.indexOf('reinject') >= 0);
});
test('BA17-17 没给下一轮内容判 absent（不冒充会重新注入）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { nextTurn: null } }));
    assert.equal(v.sections.reinject.face, 'absent');
    assert.match(v.sections.reinject.text, /不冒充「会重新注入」/);
});
test('BA17-18 审计链：可校验、可重放、翻转校验和必须被拒', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.audit;
    assert.equal(s.face, 'ok');
    assert.equal(s.count, 1);
    assert.match(s.checksum, /^[0-9a-f]{8}$/);
    assert.equal(s.verifyOk, true);
    assert.equal(s.replayOk, true);
    assert.equal(s.tamperRejected, true);
    assert.match(s.text, /翻转校验和的副本被拒收/);
});
test('BA17-19 落盘纠正读数与撤销结果，可从本页回读', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q17.run(p, 'save-report');
    assert.equal(r.ok, true);
    assert.equal(r.revision, 1);
    assert.equal(r.changed, 1);
    assert.equal(r.history, 1);
    const rec = store.read(p, 'Q17');
    assert.equal(rec.report.revision, 1);
    assert.equal(rec.report.recalledTimes, 1);
    assert.equal(rec.report.canUndo, true);
    assert.deepEqual(rec.report.blockers, []);
    const u = await page.PAGES.Q17.run(p, 'apply-undo');
    assert.equal(u.ok, true);
    assert.equal(u.latest, 1);
    assert.equal(u.restored, 1);
    const rec2 = store.read(p, 'Q17');
    assert.equal(rec2.undo.memory.text, OLD_TEXT);
    assert.equal(rec2.undo.latest, 1);
});
test('BA17-20 失败自证、未知动作与注册表接线', async () => {
    const { page, kit } = load();
    const bad = plugin({ storage: { save() { return false; } } });
    const r = await page.PAGES.Q17.run(bad, 'save-report');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal((await page.PAGES.Q17.run(plugin(), 'nope')).reason, 'unknown-action');
    assert.equal(page.PAGES.Q17.read({ kit, plugin: null }).face, 'absent');
    const model = page.PAGES.Q17.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    assert.match(read('player-page-registry.js'), /global: 'LonShaCorrectionEntryPage', file: 'correction-entry-page\.js'/);
    assert.match(read('player-page-registry.js'), /'wl', 'cor'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('correction-entry-page.js') >= 0, 'correction-entry-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});