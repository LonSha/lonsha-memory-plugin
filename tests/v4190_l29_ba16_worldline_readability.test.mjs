// tests/v4190_l29_ba16_worldline_readability.test.mjs - L29-BA16 世界线可读性（六件成对）
// 1) 相邻导出；2) 连通分量；3) 孤立节点；4) 悬空边；5) 分量高亮；6) 窄屏折叠。
// 纪律：结构只在页面上算（不新增纯内核）；边必须对账；不给宽度不猜版面。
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
function loadNoA11y() {
    const win = makeWin([
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore'],
        ['memory-visual-panel.js', 'LonShaMemoryVisualPanel'],
        ['worldline-readability-page.js', 'LonShaWorldlineReadabilityPage']
    ]);
    return { win, kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore, page: win.LonShaWorldlineReadabilityPage };
}
function load(withKernel = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withKernel) {
        files.push(['memory-visual-panel.js', 'LonShaMemoryVisualPanel']);
        files.push(['player-ui-a11y.js', 'LonShaPlayerUiA11y']);
    }
    files.push(['worldline-readability-page.js', 'LonShaWorldlineReadabilityPage']);
    const win = makeWin(files);
    return {
        win, P: win.LonShaMemoryVisualPanel, A: win.LonShaPlayerUiA11y,
        kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore,
        page: win.LonShaWorldlineReadabilityPage
    };
}
const RECORDS = [
    { id: 'm1', title: '阿绣借钱', messageId: 'msg-1' },
    { id: 'm2', title: '还钱', messageId: 'msg-2' },
    { id: 'm3', title: '雨天', messageId: null },
    { id: 'm4', title: '孤零零', messageId: 'msg-4' },
    { id: 'm5', title: '另一摊' }
];
const RELATIONS = [
    { from: 'm1', to: 'm2', kind: 'causal' },
    { from: 'm2', to: 'm3', kind: 'related' },
    { from: 'm1', to: 'missing-9', kind: 'related' },
    { from: 'm5', to: '', kind: 'related' }
];
function plugin(over) {
    const src = Object.assign({ data: { records: RECORDS, relations: RELATIONS }, width: 1200 }, over && over.src ? over.src : {});
    const p = {};
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    if (over && over.panel) src.panel = over.panel;
    if (over && over.storage) p.storage = over.storage;
    p.engine = { worldline: src };
    return p;
}
function ids(list) { return list.map((r) => r.id).sort(); }

test('BA16-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q16.plan, 'L29-BA16');
    assert.equal(page.PAGES.Q16.engine.global, 'LonShaWorldlineReadabilityPage');
    assert.equal(page.PAGES.Q16.engine.file, 'worldline-readability-page.js');
});
test('BA16-2 无源判 absent，缺图内核判 absent，空图判 empty 而不是失败', () => {
    const { page } = load();
    assert.equal(page.buildView(null).reason, 'source-absent');
    assert.match(page.buildView(null).text, /不冒充「图很清晰」/);
    const off = load(false);
    const v = off.page.buildView(plugin());
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'kernel-absent');
    const empty = page.buildView(plugin({ src: { data: { records: [], relations: [] } } }));
    assert.equal(empty.face, 'ok');
    assert.equal(empty.sections.adjacency.face, 'empty');
    assert.match(empty.sections.adjacency.text, /空图不是「导出失败」/);
    assert.equal(empty.sections.components.face, 'empty');
});
test('BA16-3 相邻表：每个节点的出/入/度与邻居都对得上', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const rows = v.sections.adjacency.rows;
    assert.equal(rows.length, 5);
    const m1 = rows.find((r) => r.id === 'm1');
    assert.equal(m1.out, 1);
    assert.equal(m1.inbound, 0);
    assert.equal(m1.degree, 1);
    assert.match(m1.neighbors, /m2/);
    const m2 = rows.find((r) => r.id === 'm2');
    assert.equal(m2.out, 1);
    assert.equal(m2.inbound, 1);
    assert.equal(m2.degree, 2);
    assert.match(m2.neighbors, /m1/);
    assert.match(m2.neighbors, /m3/);
    assert.equal(v.sections.adjacency.nodes, 5);
    assert.match(v.sections.adjacency.digest, /m1>m2/);
});
test('BA16-4 相邻表无向且不重复：反向关系不虚增度', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        src: {
            data: {
                records: [{ id: 'a' }, { id: 'b' }],
                relations: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }]
            }
        }
    }));
    const a = v.sections.adjacency.rows.find((r) => r.id === 'a');
    const b = v.sections.adjacency.rows.find((r) => r.id === 'b');
    assert.equal(a.out, 1);
    assert.equal(a.inbound, 1);
    assert.equal(a.degree, 2);
    assert.equal(b.degree, 2);
    assert.equal(v.summary.components, 1);
});
test('BA16-5 连通分量：三分量，最大 3，单点 2', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.components;
    assert.equal(v.summary.components, 3);
    assert.equal(v.summary.largest, 3);
    assert.equal(v.summary.singles, 2);
    assert.equal(s.rows.length, 3);
    assert.match(s.rows[0].sample, /m1/);
    assert.equal(s.rows[0].size, 3);
});
test('BA16-6 分量必须覆盖全部节点（合计等于节点数）', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    assert.equal(v.sections.components.sum, 5);
    assert.equal(v.sections.components.face, 'ok');
    assert.match(v.sections.components.text, /分成 3 个连通分量/);
});
test('BA16-7 孤立节点：内核点名与本页按边数复核一致', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.isolated;
    assert.equal(s.face, 'ok');
    assert.equal(s.count, 2);
    assert.equal(s.mismatch, 0);
    assert.deepEqual(ids(s.rows), ['m4', 'm5']);
    assert.equal(s.rows.find((r) => r.id === 'm4').messageId, 'msg-4');
    assert.equal(s.rows.find((r) => r.id === 'm5').messageId, '(无)');
    assert.match(s.text, /孤立节点 2 个/);
});
test('BA16-8 孤立判定不一致必须列红（坏内核注入）', () => {
    const { page, P } = load();
    const bad = {
        buildGraph(raw) {
            const g = P.buildGraph(raw);
            g.isolated = g.isolated.concat(['m1']);
            return g;
        }
    };
    const v = page.buildView(plugin({ panel: bad }));
    assert.equal(v.sections.isolated.face, 'error');
    assert.ok(v.sections.isolated.mismatch >= 1);
    assert.ok(v.summary.blockers.indexOf('isolated-mismatch') >= 0);
    assert.match(v.sections.isolated.text, /孤立判定对不上/);
});
test('BA16-9 内核点名了不存在的节点也要列红', () => {
    const { page, P } = load();
    const bad = {
        buildGraph(raw) {
            const g = P.buildGraph(raw);
            g.isolated = ['ghost-1'];
            return g;
        }
    };
    const v = page.buildView(plugin({ panel: bad }));
    assert.equal(v.sections.isolated.face, 'error');
    assert.match(v.sections.isolated.text, /对不上/);
    assert.ok(v.sections.isolated.rows.some((r) => /不存在的节点/.test(r.state)));
});
test('BA16-10 悬空边原样列出，不静默丢', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.dangling;
    assert.equal(s.face, 'ok');
    assert.equal(s.count, 1);
    assert.equal(s.rows[0].from, 'm1');
    assert.equal(s.rows[0].to, 'missing-9');
    assert.match(s.rows[0].why, /不在记忆里/);
    assert.match(s.text, /指向已删除或不存在的记忆/);
});
test('BA16-11 边对账：关系 = 有效边 + 悬空 + 缺端点', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const s = v.sections.dangling;
    assert.equal(s.crossChecked, true);
    assert.equal(s.rels, 4);
    assert.equal(s.accounted, 4);
    assert.equal(v.summary.edges, 2);
    assert.match(s.text, /不静默丢/);
    assert.match(s.text, /对账：关系 4 = 有效 2 \+ 悬空 1 \+ 缺端点 1/);
});
test('BA16-12 内核静默丢边必须列红（坏内核注入）', () => {
    const { page, P } = load();
    const bad = {
        buildGraph(raw) {
            const g = P.buildGraph(raw);
            g.dangling = [];
            return g;
        }
    };
    const v = page.buildView(plugin({ panel: bad }));
    assert.equal(v.sections.dangling.face, 'error');
    assert.ok(v.summary.blockers.indexOf('edge-accounting') >= 0);
    assert.match(v.sections.dangling.text, /有边被静默丢了/);
});
test('BA16-13 分量高亮：给 focus 就按跳数分层走遍全分量', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { focus: 'm2' } }));
    const s = v.sections.highlight;
    assert.equal(s.face, 'ok');
    assert.equal(s.index, 1);
    assert.equal(s.size, 3);
    assert.equal(s.levels, 2);
    assert.equal(s.rows[0].step, '起点');
    assert.match(s.rows[0].ids, /m2/);
    assert.match(s.text, /走遍全分量/);
});
test('BA16-14 没给 focus 判 absent（不猜想看哪条线）', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    assert.equal(v.sections.highlight.face, 'absent');
    assert.match(v.sections.highlight.text, /不猜你想高亮哪条线/);
    assert.equal(v.summary.focusSize, 0);
});
test('BA16-15 focus 不在图里判 error（不说成「没有邻居」）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { focus: 'nope-1' } }));
    assert.equal(v.sections.highlight.face, 'error');
    assert.match(v.sections.highlight.text, /不在图里/);
    assert.ok(v.summary.blockers.indexOf('highlight-unreachable') >= 0);
});
test('BA16-16 窄屏折叠走 a11y 内核：cards 模式保留全部行', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { width: 360 } }));
    const s = v.sections.fold;
    assert.equal(s.tier, 'narrow');
    assert.equal(s.mode, 'cards');
    assert.equal(s.preserved, 5);
    assert.equal(s.rows.length, 5);
    assert.equal(s.minTapPx, 44);
    assert.match(s.text, /全部保留/);
    assert.match(s.rows[0].head, / · /);
});
test('BA16-17 宽屏与中屏按内核档位走表格', () => {
    const { page } = load();
    const wide = page.buildView(plugin({ src: { width: 1200 } }));
    assert.equal(wide.sections.fold.tier, 'wide');
    assert.equal(wide.sections.fold.mode, 'table');
    const mid = page.buildView(plugin({ src: { width: 800 } }));
    assert.equal(mid.sections.fold.tier, 'medium');
    assert.equal(mid.sections.fold.mode, 'table');
    assert.equal(mid.sections.fold.preserved, 5);
});
test('BA16-18 没宽度判 absent；缺 a11y 内核只记 partial 并说明自算', () => {
    const { page } = load();
    const none = page.buildView(plugin({ src: { width: null } }));
    assert.equal(none.sections.fold.face, 'absent');
    assert.match(none.sections.fold.text, /不猜桌面还是窄屏/);
    const off = loadNoA11y();
    const partial = off.page.buildView(plugin({ src: { width: 360 } }));
    assert.equal(partial.sections.fold.face, 'partial');
    assert.match(partial.sections.fold.text, /按本页阈值自算/);
    assert.equal(partial.sections.fold.mode, 'cards');
});
test('BA16-19 落盘结构读数与相邻表摘要，可从本页回读', async () => {
    const { page, store } = load();
    const p = plugin({ src: { focus: 'm2' } });
    const r = await page.PAGES.Q16.run(p, 'save-report');
    assert.equal(r.ok, true);
    assert.equal(r.nodes, 5);
    assert.equal(r.edges, 2);
    assert.equal(r.components, 3);
    assert.equal(r.dangling, 1);
    const rec = store.read(p, 'Q16');
    assert.equal(rec.report.nodes, 5);
    assert.equal(rec.report.components, 3);
    assert.equal(rec.report.focus, 'm2');
    assert.equal(rec.report.tier, 'wide');
    assert.deepEqual(rec.report.blockers, []);
    const a = await page.PAGES.Q16.run(p, 'save-adjacency');
    assert.equal(a.ok, true);
    assert.equal(a.nodes, 5);
    assert.equal(a.lonely, 2);
    const rec2 = store.read(p, 'Q16');
    assert.equal(rec2.adjacency.nodes, 5);
    assert.match(rec2.adjacency.digest, /m1>m2/);
});
test('BA16-20 失败自证、未知动作与注册表接线', async () => {
    const { page, kit } = load();
    const bad = plugin({ storage: { save() { return false; } } });
    const r = await page.PAGES.Q16.run(bad, 'save-report');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal((await page.PAGES.Q16.run(plugin(), 'nope')).reason, 'unknown-action');
    assert.equal(page.PAGES.Q16.read({ kit, plugin: null }).face, 'absent');
    const model = page.PAGES.Q16.read({ kit, plugin: plugin({ src: { focus: 'm2' } }) });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    assert.match(read('player-page-registry.js'), /global: 'LonShaWorldlineReadabilityPage', file: 'worldline-readability-page\.js'/);
    assert.match(read('player-page-registry.js'), /'qs', 'wl'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('worldline-readability-page.js') >= 0, 'worldline-readability-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});