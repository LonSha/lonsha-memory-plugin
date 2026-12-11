// tests/v4209_l29_ea17_memory_share.test.mjs - L29-EA17 记忆分享（六件成对）
// 1) 选段；2) 禁入名单；3) 校验和与篡改；4) 脱敏查漏；5) 增量；6) 模拟导入；7) 导出。
// 纪律：选段要说清「没选就是没带」；篡改必须当场自证判假；脱敏要查漏不认标记；空增量要明说没改动。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
const ABS_X = ABS_HOME + '/x';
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
        ['player-page-kit.js', 'LonShaPlayerPageKit']
    ];
    if (o.store !== false) files.push(['player-faces-store.js', 'LonShaPlayerFacesStore']);
    if (o.proof !== false) files.push(['privacy-forgetting-proof.js', 'LonShaForgettingProof']);
    files.push(['memory-share-page.js', 'LonShaMemorySharePage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        proof: win.LonShaForgettingProof,
        page: win.LonShaMemorySharePage
    };
}
function mem(id, text, people, at, modality) {
    return { id, text, persons: people.slice(), owner: people[0], at, modality: modality || 'text', floor: 1, sessionId: 's1' };
}
/* 四条：a1/a2 是阿明，a3 是阿青，a4 是老周（远端那条，用来做选择器与时段差）。 */
function baseMemories() {
    return [
        mem('a1', '阿明记得那场雨', ['阿明'], '2026-11-02T00:00:00Z'),
        mem('a2', '阿明说过要寄信', ['阿明'], '2026-11-05T00:00:00Z'),
        mem('a3', '阿青在港口等船', ['阿青'], '2026-11-09T00:00:00Z'),
        mem('a4', '老周把账本收好', ['老周'], '2026-12-01T00:00:00Z')
    ];
}
/* 回执只记「谁」，与内核 forget 写下的形状一致。 */
function receiptOf(people) {
    return { kind: 'forget', scope: 'person', deleted: 1, digest: 'd-1-abc', people: people.slice(), at: '2026-11-20' };
}
function srcOf(over) {
    return Object.assign({
        store: { memories: baseMemories(), receipts: [] },
        selector: {}, lastSync: null, target: null
    }, over || {});
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { share: o.src || srcOf() });
    return p;
}
test('EA17-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.match(page.VERSION, /l29ea17$/);
    assert.equal(page.PAGES.Q35.id, 'Q35');
    assert.equal(page.PAGES.Q35.plan, 'L29-EA17');
    assert.equal(page.PAGES.Q35.title, '记忆分享');
    assert.equal(page.PAGES.Q35.engine.global, 'LonShaMemorySharePage');
    assert.equal(page.PAGES.Q35.engine.part, 'buildView');
    assert.equal(page.PAGES.Q35.engine.file, 'memory-share-page.js');
    assert.equal(typeof page.PAGES.Q35.run, 'function');
});
test('EA17-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q35.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.deepEqual(model.sections.map((s) => s.title),
        ['选段', '禁入名单', '校验和与篡改', '脱敏查漏', '增量', '模拟导入']);
    assert.deepEqual(model.actions.map((a) => a.id), ['save-share', 'save-export']);
    assert.equal(model.sections.every((s) => s.kind === 'table'), true);
    assert.match(model.notes[0], /六项齐备/);
});
test('EA17-3 选段说清选进几条、没选几条', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ selector: { person: '阿明' } }) }));
    const sel = view.sections.select;
    assert.equal(sel.verdict, 'packed');
    assert.equal(sel.picked, 2);
    assert.equal(sel.total, 4);
    assert.equal(sel.skipped, 2);
    assert.deepEqual(sel.rows.map((r) => r.field), ['person', 'modality', 'from', 'to', '选中条数', '库里总条数']);
    assert.equal(sel.rows[0].value, '阿明');
    assert.equal(sel.rows[1].value, '(不限)');
    assert.match(sel.text, /库里 4 条，选进包里 2 条，另有 2 条不在选择器范围内（没选就是没带，不是漏了）/);
    assert.match(sel.text, /person=阿明，modality=不限/);
    assert.equal(view.summary.picked, 2);
});
test('EA17-4 没有回执时禁入名单是空态而不是零人', () => {
    const { page } = load();
    const denied = page.buildView(plugin()).sections.denied;
    assert.equal(denied.face, 'ok');
    assert.equal(denied.verdict, 'no-denied');
    assert.equal(denied.denied, 0);
    assert.equal(denied.excluded, 0);
    assert.equal(denied.rows.length, 0);
    assert.match(denied.text, /没有禁入名单：这份档里没有执行过遗忘权的回执/);
});
test('EA17-5 禁入名单拦下的条目逐条点名', () => {
    const { page } = load();
    const src = srcOf({ store: { memories: baseMemories(), receipts: [receiptOf(['老周'])] } });
    const view = page.buildView(plugin({ src }));
    const denied = view.sections.denied;
    assert.equal(denied.face, 'warn');
    assert.equal(denied.verdict, 'denied-excluded');
    assert.equal(denied.denied, 1);
    assert.deepEqual(denied.deniedPeople, ['老周']);
    assert.equal(denied.excluded, 1);
    assert.equal(denied.rows[0].id, 'a4');
    assert.equal(denied.rows[0].people, '老周');
    assert.match(denied.rows[0].why, /denied-person/);
    assert.match(denied.text, /已执行遗忘权的事实不随包回流，这是对的那一边/);
    assert.equal(view.sections.select.picked, 3);
    assert.equal(view.summary.excluded, 1);
    assert.ok(view.summary.warnings.includes('denied-excluded'));
    assert.equal(view.face, 'ok');
});
test('EA17-6 校验和合格且当场把改过的包判假', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const sum = view.sections.checksum;
    assert.equal(sum.verdict, 'pack-verified');
    assert.equal(sum.blockers.length, 0);
    assert.match(sum.checksum, /^k-4-/);
    assert.equal(sum.rows[0].value, 'lonsha-memory-migration');
    assert.equal(sum.rows[1].value, '1');
    assert.equal(sum.rows[2].value, '4');
    assert.equal(sum.rows[4].value, '合格');
    assert.equal(sum.rows[5].value, '判假（合格）');
    assert.match(sum.text, /改一条之后立刻判假/);
});
test('EA17-7 验真核验不出篡改时这条不算过', () => {
    const l = load();
    /* 让验真永远判真：篡改自证必须因此失败，页面要红出来。 */
    l.win.LonShaForgettingProof.verifyPack = () => ({ ok: true, entries: [] });
    const view = l.page.buildView(plugin());
    const sum = view.sections.checksum;
    assert.equal(sum.verdict, 'pack-invalid');
    assert.ok(sum.blockers.includes('tamper-undetected'));
    assert.equal(sum.rows[5].value, '没判假（不合格）');
    assert.match(sum.text, /改过一条之后仍然判真，这条不算过/);
    assert.equal(view.face, 'error');
});
test('EA17-8 脱敏导出里一个原人名都搜不到', () => {
    const { page } = load();
    const mask = page.buildView(plugin()).sections.mask;
    assert.equal(mask.verdict, 'masked-clean');
    assert.equal(mask.masked, 4);
    assert.equal(mask.names, 3);
    assert.deepEqual(mask.leaks, []);
    assert.equal(mask.rows[1].value, '已脱敏');
    assert.equal(mask.rows[3].value, '一个都没有');
    assert.match(mask.text, /一个原人名都搜不到/);
});
test('EA17-9 脱敏之后还能搜到人名就红出来', () => {
    const { page } = load();
    const memories = [
        mem('x1', '那天下了雨', ['阿明'], '2026-11-02T00:00:00Z'),
        /* 只写在 people 里、正文里也提到：内核脱敏只换 persons/owner，正文里的阿青会留下。 */
        { id: 'x2', text: '阿青那天也在', people: ['阿青'], at: '2026-11-03T00:00:00Z' }
    ];
    const view = page.buildView(plugin({ src: srcOf({ store: { memories, receipts: [] } }) }));
    const mask = view.sections.mask;
    assert.equal(mask.verdict, 'mask-leaks-name');
    assert.deepEqual(mask.leaks, ['阿青']);
    assert.ok(mask.blockers.includes('mask-leaks-name'));
    assert.match(mask.text, /标了「已脱敏」不算数，搜得到就是没脱干净/);
    assert.equal(view.face, 'error');
});
test('EA17-10 增量把新增与改过分开数', () => {
    const { page, proof } = load();
    const base = baseMemories();
    const lastSync = { checksum: 'k-4-old', entries: { a1: 'a1|deadbeef', a2: proof.packKey(base[1]) } };
    const view = page.buildView(plugin({ src: srcOf({ lastSync }) }));
    const delta = view.sections.delta;
    assert.equal(delta.verdict, 'delta-ready');
    assert.equal(delta.added, 2);
    assert.equal(delta.changed, 1);
    assert.equal(delta.unchanged, 1);
    assert.equal(delta.empty, false);
    assert.equal(delta.rows[0].value, '2');
    assert.equal(delta.rows[1].value, '1');
    assert.match(delta.text, /新增 2 条 \/ 改过 1 条/);
    assert.equal(view.summary.deltaAdded, 2);
    assert.equal(view.summary.deltaChanged, 1);
});
test('EA17-11 空增量明说没有改动，不拿整包冒充', () => {
    const { page, proof } = load();
    const base = baseMemories();
    const entries = {};
    base.forEach((m) => { entries[m.id] = proof.packKey(m); });
    const view = page.buildView(plugin({ src: srcOf({ lastSync: { checksum: 'k-4-full', entries } }) }));
    const delta = view.sections.delta;
    assert.equal(delta.verdict, 'delta-empty');
    assert.equal(delta.empty, true);
    assert.equal(delta.added, 0);
    assert.equal(delta.changed, 0);
    assert.equal(delta.unchanged, 4);
    assert.equal(delta.rows[3].value, '是（没有改动）');
    assert.match(delta.text, /自上次同步（k-4-full）以来没有任何改动，这次是空增量/);
    assert.ok(view.summary.warnings.includes('delta-empty'));
    assert.equal(view.face, 'ok');
});
test('EA17-12 模拟导入新增几条、跳过几条都算给对方看', () => {
    const { page } = load();
    const target = { memories: [mem('a1', '阿明记得那场雨', ['阿明'], '2026-11-02T00:00:00Z')], receipts: [] };
    const view = page.buildView(plugin({ src: srcOf({ target }) }));
    const imp = view.sections.import;
    assert.equal(imp.verdict, 'import-simulated');
    assert.equal(imp.added, 3);
    assert.equal(imp.skipped, 1);
    assert.equal(imp.blocked, 0);
    assert.equal(imp.total, 4);
    assert.match(imp.text, /跳过 1 条（同 id 同正文，导两次库内存量不翻倍）/);
    assert.match(imp.text, /没有拒收/);
    assert.equal(view.summary.importAdded, 3);
    assert.equal(view.summary.importSkipped, 1);
});
test('EA17-13 对方已执行遗忘权时逐条拒收', () => {
    const { page } = load();
    const target = { memories: [], receipts: [receiptOf(['阿青'])] };
    const view = page.buildView(plugin({ src: srcOf({ target }) }));
    const imp = view.sections.import;
    assert.equal(imp.verdict, 'import-simulated');
    assert.equal(imp.added, 3);
    assert.equal(imp.blocked, 1);
    assert.equal(imp.rows[0].id, 'a3');
    assert.equal(imp.rows[0].people, '阿青');
    assert.match(imp.text, /拒收 1 条（对方已经为这些人执行过遗忘权）/);
    assert.equal(view.summary.importBlocked, 1);
});
test('EA17-14 没给对方的库就不预演，不给数也不编数', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const imp = view.sections.import;
    assert.equal(imp.face, 'absent');
    assert.equal(imp.verdict, 'target-absent');
    assert.equal(imp.added, 0);
    assert.equal(imp.skipped, 0);
    assert.equal(imp.rows.length, 0);
    assert.match(imp.text, /模拟导入不做 —— 不给数也不编数/);
    assert.equal(view.face, 'ok');
    assert.equal(view.summary.importAdded, 0);
});
test('EA17-15 导出含包内条目与拦下条目', () => {
    const { page } = load();
    const src = srcOf({ store: { memories: baseMemories(), receipts: [receiptOf(['老周'])] } });
    const view = page.buildView(plugin({ src }));
    const exp = view.sections.export;
    assert.equal(exp.verdict, 'exported');
    assert.match(exp.text, /选段：库里 4 条，选进包里 3 条/);
    assert.match(exp.text, /包内 a1（阿明）：阿明记得那场雨/);
    assert.match(exp.text, /拦下 a4：老周/);
    assert.ok(exp.rows.length > 8);
    assert.equal(exp.rows[0].line, '1');
    assert.equal(view.sections.select.picked, 3);
});
test('EA17-16 导出查漏：路径类字符串一出就报 leak', () => {
    const { page } = load();
    const parts = {
        select: { text: '存在' + ABS_X + ' 里' }, denied: { text: '' }, checksum: { text: '' },
        mask: { text: '' }, delta: { text: '' }, import: { text: '' }
    };
    const exp = page.exportSection(parts, { pack: { entries: [] }, excluded: [] });
    assert.equal(exp.verdict, 'export-leaks-path');
    assert.ok(exp.blockers.includes('export-leaks-path'));
    const clean = page.exportSection({
        select: { text: '干净' }, denied: { text: '' }, checksum: { text: '' },
        mask: { text: '' }, delta: { text: '' }, import: { text: '' }
    }, { pack: { entries: [] }, excluded: [] });
    assert.equal(clean.verdict, 'exported');
});
test('EA17-17 落盘本次分享读数', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q35.run(p, 'save-share');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.picked, 4);
    const saved = store.read(p, 'Q35');
    assert.equal(saved.share.picked, 4);
    assert.equal(saved.share.total, 4);
    assert.equal(saved.share.denied, 0);
    assert.equal(saved.share.excluded, 0);
    assert.match(saved.share.checksum, /^k-4-/);
    assert.equal(saved.share.leaks, 0);
    assert.equal(typeof saved.share.at, 'number');
});
test('EA17-18 落盘导出、未知动作与阻断面各自可读', async () => {
    const { page, store } = load();
    const p = plugin();
    const e = await page.PAGES.Q35.run(p, 'save-export');
    assert.equal(e.ok, true);
    assert.ok(e.bytes > 0);
    assert.ok(store.read(p, 'Q35').export.bytes > 0);
    const unknown = await page.PAGES.Q35.run(p, 'nope');
    assert.equal(unknown.reason, 'unknown-action');
    const leaky = srcOf({
        store: {
            memories: [
                mem('x1', '那天下了雨', ['阿明'], '2026-11-02T00:00:00Z'),
                { id: 'x2', text: '阿青那天也在', people: ['阿青'], at: '2026-11-03T00:00:00Z' }
            ], receipts: []
        }
    });
    const blocked = await page.PAGES.Q35.run(plugin({ src: leaky }), 'save-share');
    assert.equal(blocked.reason, 'blocked');
    assert.ok(blocked.blockers.includes('mask-leaks-name'));
});
test('EA17-19 源、内核、库、包四种缺席各不同形', async () => {
    const { page } = load();
    const noSource = page.buildView(plugin({ noSource: true }));
    assert.equal(noSource.reason, 'source-absent');
    assert.match(noSource.text, /不假装「包已经干净」/);
    const noKernel = load({ proof: false }).page.buildView(plugin());
    assert.equal(noKernel.reason, 'kernel-absent');
    assert.match(noKernel.text, /这一页不做/);
    const noStore = page.buildView(plugin({ src: srcOf({ store: { memories: null, receipts: [] } }) }));
    assert.equal(noStore.reason, 'store-absent');
    assert.match(noStore.text, /空库与「没加载」不能同形/);
    const l = load();
    l.win.LonShaForgettingProof.exportPack = () => null;
    const noPack = l.page.buildView(plugin());
    assert.equal(noPack.reason, 'pack-absent');
    assert.match(noPack.text, /导出内核没回包/);
    const runNoStore = await load({ store: false }).page.PAGES.Q35.run(plugin(), 'save-share');
    assert.equal(runNoStore.reason, 'store-absent');
    const runNoPlugin = await page.PAGES.Q35.run(null, 'save-share');
    assert.equal(runNoPlugin.reason, 'plugin-absent');
});
test('EA17-20 渲染只读且三处接线在位', () => {
    const { page, kit } = load();
    const src = srcOf({ target: { memories: [], receipts: [] } });
    const before = JSON.stringify(src);
    const model = page.PAGES.Q35.read({ kit, plugin: plugin({ src }) });
    assert.equal(model.face, 'ok');
    assert.equal(model.sections[0].rows[0].field, 'person');
    assert.equal(model.sections[5].title, '模拟导入');
    assert.equal(JSON.stringify(src), before);
    const registry = read('player-page-registry.js');
    assert.match(registry, /sh: \{/);
    assert.match(registry, /LonShaMemorySharePage/);
    assert.match(registry, /memory-share-page\.js/);
    assert.ok(registry.includes("'cp', 'qw', 'sh'"));
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.includes('memory-share-page.js'));
});
