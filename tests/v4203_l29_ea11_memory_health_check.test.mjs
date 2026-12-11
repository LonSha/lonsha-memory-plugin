// tests/v4203_l29_ea11_memory_health_check.test.mjs - L29-EA11 记忆体检（六件成对）
// 1) 总评；2) 损坏；3) 悬空与重复；4) 分项体检；5) 处置与历史；6) 导出。
// 纪律：不重算内核读数；损坏优先于增长；零读数不戴健康帽子；坏的是数据不是代码。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
const ABS_SECRET = ABS_HOME + '/secret.md';
const ABS_SECRET_NS = ABS_HOME + '/secret';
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
    if (o.board !== false) files.push(['memory-health-board.js', 'LonShaMemoryHealthBoard']);
    if (o.checkup !== false) files.push(['memory-checkup.js', 'LonShaMemoryCheckup']);
    files.push(['memory-health-check-page.js', 'LonShaMemoryHealthCheckPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        board: win.LonShaMemoryHealthBoard,
        checkup: win.LonShaMemoryCheckup,
        page: win.LonShaMemoryHealthCheckPage
    };
}
function healthyRecords() {
    return [
        { id: 'a', content: '阿雪在雨夜拾到一封信' },
        { id: 'b', content: '钥匙在左边口袋' }
    ];
}
function source(over) {
    return Object.assign({
        records: healthyRecords(),
        relations: [{ from: 'a', to: 'b', kind: 'cites' }],
        baseline: { count: 2, at: 1700000000000 },
        readings: { conflicts: 0, stale: 0, zeroConsumption: 0, duplicates: 0 }
    }, over || {});
}
function brokenRecords() {
    return [
        { id: 'a', content: '阿雪在雨夜拾到一封信' },
        { id: '', content: '没有 id 的一条' },
        { id: 'c', content: '' },
        { id: 'a', content: '重复 id 的一条' }
    ];
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { health: o.src || source() });
    if (o.state) p._playerFacesState = o.state;
    return p;
}
function historyState(checkup) {
    return { v: 1, pages: { Q29: { checkup: checkup } } };
}
test('EA11-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea11$/);
    assert.equal(page.PAGES.Q29.id, 'Q29');
    assert.equal(page.PAGES.Q29.plan, 'L29-EA11');
    assert.equal(page.PAGES.Q29.title, '记忆体检');
    assert.equal(page.PAGES.Q29.engine.global, 'LonShaMemoryHealthCheckPage');
    assert.equal(page.PAGES.Q29.engine.part, 'buildView');
    assert.equal(page.PAGES.Q29.engine.file, 'memory-health-check-page.js');
});
test('EA11-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q29.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['总评', '损坏', '悬空与重复', '分项体检', '处置与历史', '导出'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-checkup', 'save-export']);
    assert.equal(model.kpis[0].value, 'A');
    assert.equal(model.kpis[1].value, 2);
});
test('EA11-3 干净库总评 healthy 记 A', () => {
    const { page } = load();
    const g = page.buildView(plugin()).sections.grade;
    assert.equal(g.verdict, 'healthy');
    assert.equal(g.gradeLetter, 'A');
    assert.equal(g.rows[0].value, 'ok');
    assert.equal(g.rows[2].value, '0 / 0');
    assert.equal(g.broken, 0);
    assert.equal(g.dangling, 0);
    assert.match(g.text, /总评 healthy（A）/);
});
test('EA11-4 有损坏时总评降到 critical，且不把增长放在损坏前面', () => {
    const { page } = load();
    const src = source({ records: brokenRecords() });
    const g = page.buildView(plugin({ src })).sections.grade;
    assert.equal(g.state, 'broken');
    assert.equal(g.verdict, 'critical');
    assert.equal(g.gradeLetter, 'D');
    assert.equal(g.broken, 3);
    assert.match(g.text, /不把「长得快」放在「坏了」前面/);
});
test('EA11-5 分项读数全缺时不采信内核的 healthy 帽子', () => {
    const { page } = load();
    const src = source({ readings: {} });
    const view = page.buildView(plugin({ src }));
    assert.equal(view.sections.items.known, 0);
    assert.equal(view.sections.grade.verdict, 'unknown');
    assert.equal(view.sections.grade.gradeLetter, 'B');
    assert.match(view.sections.grade.text, /不采信这顶帽子/);
    assert.match(view.sections.items.text, /不判健康/);
});
test('EA11-6 分项体检四项逐格列出，缺格不按 0 算', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.items;
    assert.equal(s.face, 'ok');
    assert.deepEqual(s.rows.map((r) => r.label), ['冲突', '过期', '零消费', '重复']);
    assert.deepEqual(s.rows.map((r) => r.value), ['0', '0', '0', '0']);
    assert.deepEqual(s.rows.map((r) => r.level), ['正常', '正常', '正常', '正常']);
    assert.match(s.text, /4 \/ 4 项有读数/);
    const missing = page.buildView(plugin({ src: source({ readings: { conflicts: 2 } }) })).sections.items;
    assert.equal(missing.rows[1].value, '无读数');
    assert.match(missing.rows[1].note, /不按 0 算/);
    assert.equal(missing.rows[0].value, '2');
    assert.equal(missing.rows[0].level, '注意');
});
test('EA11-7 损坏清单逐条列缺 id、正文空、id 撞车', () => {
    const { page } = load();
    const s = page.buildView(plugin({ src: source({ records: brokenRecords() }) })).sections.corruption;
    assert.equal(s.verdict, 'broken');
    assert.equal(s.broken, 3);
    assert.equal(s.rows[0].id, '(无 id)');
    assert.equal(s.rows[0].at, '1');
    assert.equal(s.rows[0].why, '记忆没有 id');
    assert.equal(s.rows[1].id, 'c');
    assert.equal(s.rows[1].why, '记忆正文是空的');
    assert.equal(s.rows[2].id, 'a');
    assert.equal(s.rows[2].why, '同一个 id 出现了两次');
    assert.match(s.text, /每一条都要人去修/);
});
test('EA11-8 悬空引用逐条列端点', () => {
    const { page } = load();
    const src = source({ relations: [{ from: 'a', to: 'zz', kind: 'cites' }] });
    const view = page.buildView(plugin({ src }));
    const s = view.sections.dangling;
    assert.equal(s.dangling, 1);
    assert.equal(s.rows[0].from, 'a');
    assert.equal(s.rows[0].to, 'zz');
    assert.equal(s.rows[0].note, 'cites');
    assert.equal(view.sections.grade.state, 'broken');
    assert.match(s.text, /指向已经不在的记忆/);
});
test('EA11-9 重复 id 计数取宿主读数，页面不重算', () => {
    const { page } = load();
    const s = page.buildView(plugin({ src: source({ readings: { duplicates: 7 } }) })).sections.dangling;
    assert.equal(s.duplicates, 7);
    assert.equal(s.verdict, 'has-dangling');
    const dupRow = s.rows[s.rows.length - 1];
    assert.equal(dupRow.from, '重复 id');
    assert.equal(dupRow.to, '7');
    assert.match(dupRow.note, /本页不重算/);
});
test('EA11-10 处置清单只列非零项并带页码入口', () => {
    const { page } = load();
    const src = source({ readings: { conflicts: 2, stale: 3, zeroConsumption: 0, duplicates: 1 } });
    const s = page.buildView(plugin({ src })).sections.action;
    assert.equal(s.verdict, 'actionable');
    assert.equal(s.todos, 3);
    const items = s.rows.map((r) => r.item);
    assert.ok(items.indexOf('冲突') !== -1);
    assert.ok(items.indexOf('过期') !== -1);
    assert.ok(items.indexOf('重复 id') !== -1);
    assert.ok(items.indexOf('零消费') === -1);
    const conflictRow = s.rows.filter((r) => r.item === '冲突')[0];
    assert.match(conflictRow.action, /冲突调解/);
    assert.match(conflictRow.action, /（Q26）/);
    const staleRow = s.rows.filter((r) => r.item === '过期')[0];
    assert.match(staleRow.action, /记忆编年史/);
    assert.match(staleRow.action, /（Q24）/);
});
test('EA11-11 全零待办时 nothing-to-do，并声明这是读到的 0', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.action;
    assert.equal(s.verdict, 'nothing-to-do');
    assert.equal(s.todos, 0);
    assert.match(s.text, /这是读到的 0，不是没读/);
});
test('EA11-12 没有历史时明确说没有可比对象', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.action;
    assert.equal(s.history, false);
    assert.equal(s.delta, null);
    const last = s.rows[s.rows.length - 2];
    assert.equal(last.item, '上次体检');
    assert.equal(last.count, '无');
    assert.match(s.rows[s.rows.length - 1].action, /没有可比的历史/);
});
test('EA11-13 有历史时给出条数与损坏的变化量', () => {
    const { page } = load();
    const state = historyState({ at: 1700000000000, grade: 'warning', total: 5, broken: 2, dangling: 1 });
    const s = page.buildView(plugin({ state })).sections.action;
    assert.equal(s.history, true);
    assert.equal(s.delta, -3);
    const last = s.rows[s.rows.length - 2];
    assert.equal(last.item, '上次体检');
    assert.match(last.action, /评级 warning，条数 5/);
    const cmp = s.rows[s.rows.length - 1];
    assert.equal(cmp.count, '-3');
    assert.match(cmp.action, /损坏 -2 条/);
});
test('EA11-14 导出含五段摘要、坏条、悬空与记忆原文', () => {
    const { page } = load();
    const src = source({ records: brokenRecords(), relations: [{ from: 'a', to: 'zz', kind: 'cites' }] });
    const ex = page.buildView(plugin({ src })).sections.export;
    assert.equal(ex.verdict, 'exported');
    assert.match(ex.text, /体检：/);
    assert.match(ex.text, /损坏：/);
    assert.match(ex.text, /悬空：/);
    assert.match(ex.text, /分项：/);
    assert.match(ex.text, /处置：/);
    assert.match(ex.text, /坏条 \(无 id\)（1）：记忆没有 id/);
    assert.match(ex.text, /记忆 0：a｜阿雪在雨夜拾到一封信/);
});
test('EA11-15 导出泄漏内部路径时判 export-leaks-path', () => {
    const { page } = load();
    const src = source({ records: [{ id: 'a', content: ABS_SECRET }], baseline: { count: 1 } });
    const view = page.buildView(plugin({ src }));
    assert.equal(view.sections.export.verdict, 'export-leaks-path');
    assert.deepEqual(view.sections.export.blockers, ['export-leaks-path']);
    assert.equal(view.face, 'error');
});
test('EA11-16 save-checkup 落盘本次评级与四格读数', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q29.run(p, 'save-checkup');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.grade, 'healthy');
    const saved = store.read(p, 'Q29');
    assert.equal(saved.checkup.grade, 'healthy');
    assert.equal(saved.checkup.state, 'ok');
    assert.equal(saved.checkup.total, 2);
    assert.equal(saved.checkup.broken, 0);
    assert.equal(saved.checkup.dangling, 0);
    assert.equal(saved.checkup.todos, 0);
    assert.equal(typeof saved.checkup.at, 'number');
});
test('EA11-17 看板抛错（增长比 <= 1）时列红并拒绝落盘', () => {
    const { page } = load();
    const p = plugin({ src: source({ growthRatio: 1 }) });
    const view = page.buildView(p);
    assert.equal(view.sections.grade.face, 'absent');
    assert.deepEqual(view.sections.grade.blockers, ['board-failed']);
    assert.match(view.sections.grade.text, /看板抛错/);
    assert.ok(view.summary.blockers.indexOf('board-failed') !== -1);
    assert.equal(view.face, 'error');
    return page.PAGES.Q29.run(p, 'save-checkup').then((r) => {
        assert.equal(r.ok, false);
        assert.equal(r.reason, 'blocked');
        assert.deepEqual(r.blockers, ['board-failed']);
    });
});
test('EA11-18 save-export 落盘字节数，未知动作拒绝', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q29.run(p, 'save-export');
    assert.equal(r.ok, true);
    assert.ok(r.bytes > 0);
    const saved = store.read(p, 'Q29');
    assert.equal(saved.export.bytes, r.bytes);
    assert.equal(saved.export.grade, 'healthy');
    const bad = await page.PAGES.Q29.run(plugin(), 'save-whatever');
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'unknown-action');
});
test('EA11-19 三类缺席各不相同形', async () => {
    const noStore = load({ store: false });
    const rs = await noStore.page.PAGES.Q29.run(plugin(), 'save-checkup');
    assert.equal(rs.reason, 'store-absent');
    const full = load();
    const rp = await full.page.PAGES.Q29.run(null, 'save-checkup');
    assert.equal(rp.reason, 'plugin-absent');
    const rsrc = await full.page.PAGES.Q29.run(plugin({ noSource: true }), 'save-checkup');
    assert.equal(rsrc.reason, 'source-absent');
});
test('EA11-20 看板缺席整页缺席、体检桥缺席只退分项、渲染只读、接线齐备', async () => {
    const noBoard = load({ board: false });
    const vb = noBoard.page.buildView(plugin());
    assert.equal(vb.face, 'absent');
    assert.equal(vb.reason, 'kernel-absent');
    assert.match(vb.text, /损坏与悬空不可测/);
    const rk = await noBoard.page.PAGES.Q29.run(plugin(), 'save-checkup');
    assert.equal(rk.reason, 'view-not-ok');
    assert.deepEqual(rk.blockers, ['kernel-absent']);
    const noCheckup = load({ checkup: false });
    const vc = noCheckup.page.buildView(plugin());
    assert.equal(vc.sections.items.face, 'absent');
    assert.match(vc.sections.items.text, /不用 0 冒充/);
    assert.equal(vc.sections.grade.verdict, 'unknown');
    assert.equal(vc.face, 'ok');
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.indexOf('memory-health-check-page.js') !== -1);
    const registry = read('player-page-registry.js');
    assert.match(registry, /hc: \{\s*\n\s*global: 'LonShaMemoryHealthCheckPage', file: 'memory-health-check-page\.js'/);
    assert.match(registry, /'bs', 'hc'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
    let saves = 0;
    const p = plugin({ storage: { save() { saves += 1; return true; } } });
    const model = load().page.PAGES.Q29.read({ kit: load().kit, plugin: p });
    assert.equal(model.face, 'ok');
    assert.equal(saves, 0);
    assert.equal((p._playerFacesState.pages || {}).Q29, undefined);
});